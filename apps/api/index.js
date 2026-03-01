require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cron = require('node-cron');
const { supabaseAdmin } = require('@autopromo/shared/db');
const { TIERS, QUALITY_THRESHOLDS, APPROVAL_TIMEOUT_HOURS, OUTREACH_SEQUENCE } = require('@autopromo/shared/constants');

const { requireAuth, requireOwner, requireClientOrOwner, requireSupabaseAuth } = require('./middleware/auth');
const errorHandler = require('./middleware/errorHandler');

// Route imports
const clientsRouter = require('./routes/clients');
const contentRouter = require('./routes/content');
const leadsRouter = require('./routes/leads');
const billingRouter = require('./routes/billing');
const reportsRouter = require('./routes/reports');
const webhooksRouter = require('./routes/webhooks');

// Service imports for cron jobs
const claudeService = require('./services/claude');
const bufferService = require('./services/buffer');
const emailService = require('./services/email');
const reportsService = require('./services/reports');
const researchService = require('./services/research');

const app = express();
const PORT = process.env.PORT || 3000;

// --- Middleware ---

// Stripe webhooks need raw body
app.use('/api/webhooks/stripe', express.raw({ type: 'application/json' }));

// Standard middleware for all other routes
app.use(express.json({ limit: '10mb' }));
app.use(cors({
  origin: function (origin, callback) {
    const allowed = [
      process.env.NEXT_PUBLIC_API_URL,
      process.env.NEXT_PUBLIC_PORTAL_URL,
      'http://localhost:3001',
      'http://localhost:3002',
    ].filter(Boolean);

    // Allow requests with no origin (server-to-server, Vercel cron)
    if (!origin) return callback(null, true);
    // Allow Vercel preview URLs
    if (origin.endsWith('.vercel.app')) return callback(null, true);
    // Allow explicitly listed origins
    if (allowed.includes(origin)) return callback(null, true);

    callback(null, false);
  },
  credentials: true,
}));
app.use(helmet());
app.use(morgan('combined'));

// --- Routes ---

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  });
});

// Protected routes (JWT auth)
app.use('/api/clients', requireAuth, clientsRouter);
app.use('/api/content', requireAuth, contentRouter);
app.use('/api/leads', requireAuth, requireOwner, leadsRouter);
app.use('/api/billing', requireAuth, billingRouter);
app.use('/api/reports', requireAuth, reportsRouter);

// Webhook routes (no auth — verified internally)
app.use('/api/webhooks', webhooksRouter);

// Cron trigger routes are registered below (after definition)
// Error handler is registered after cron routes

// --- Cron Jobs (only register when running as persistent server, not on Vercel) ---
if (!process.env.VERCEL) {

/**
 * 08:30 UTC Daily — Content Generation Pipeline
 */
cron.schedule('30 8 * * *', async () => {
  try {
    const response = await fetch(`http://localhost:${PORT}/api/cron/content-generation`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET || ''}` },
    });
    console.log('[CRON] Content generation:', await response.json());
  } catch (err) {
    console.error('[CRON] Content generation trigger failed:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * 23:00 UTC Daily — Nightly maintenance
 */
cron.schedule('0 23 * * *', async () => {
  try {
    const response = await fetch(`http://localhost:${PORT}/api/cron/nightly-maintenance`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET || ''}` },
    });
    console.log('[CRON] Nightly maintenance:', await response.json());
  } catch (err) {
    console.error('[CRON] Nightly maintenance trigger failed:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * Weekly (Sunday 10:00 UTC) — Upsell checks
 */
cron.schedule('0 10 * * 0', async () => {
  try {
    const response = await fetch(`http://localhost:${PORT}/api/cron/weekly-upsell`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET || ''}` },
    });
    console.log('[CRON] Weekly upsell:', await response.json());
  } catch (err) {
    console.error('[CRON] Weekly upsell trigger failed:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * Last day of month at 20:00 UTC — Monthly reports
 */
cron.schedule('0 20 28-31 * *', async () => {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (tomorrow.getDate() !== 1) return;

  try {
    const response = await fetch(`http://localhost:${PORT}/api/cron/monthly-reports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET || ''}` },
    });
    console.log('[CRON] Monthly reports:', await response.json());
  } catch (err) {
    console.error('[CRON] Monthly reports trigger failed:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * Daily at 09:00 UTC — Lead outreach
 */
cron.schedule('0 9 * * *', async () => {
  try {
    const response = await fetch(`http://localhost:${PORT}/api/cron/lead-outreach`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET || ''}` },
    });
    console.log('[CRON] Lead outreach:', await response.json());
  } catch (err) {
    console.error('[CRON] Lead outreach trigger failed:', err.message);
  }
}, { timezone: 'UTC' });

} // end if (!process.env.VERCEL)

// --- Cron Trigger Routes (Vercel Cron / external cron) ---
// These endpoints allow cron jobs to be triggered via HTTP instead of node-cron.
// Protected by CRON_SECRET to prevent unauthorized access.

const cronRouter = express.Router();

cronRouter.use((req, res, next) => {
  const authHeader = req.headers.authorization;
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Unauthorized cron request' });
  }
  next();
});

cronRouter.all('/content-generation', async (req, res) => {
  console.log('[CRON] Starting daily content generation pipeline...');
  try {
    const { data: clients } = await supabaseAdmin
      .from('clients')
      .select('*, brand_profiles(*)')
      .eq('status', 'active')
      .not('onboarded_at', 'is', null);

    if (!clients || clients.length === 0) {
      return res.json({ message: 'No active onboarded clients found.' });
    }

    let totalGenerated = 0;

    for (const client of clients) {
      try {
        const brandProfile = client.brand_profiles?.[0];
        if (!brandProfile) continue;

        const tierLimits = TIERS[client.tier]?.limits || {};
        const platforms = brandProfile.posting_platforms || ['linkedin'];

        const { count: existingCount } = await supabaseAdmin
          .from('content_items')
          .select('*', { count: 'exact', head: true })
          .eq('client_id', client.id)
          .in('status', ['pending_approval', 'approved', 'auto_approved', 'scheduled'])
          .gte('created_at', new Date().toISOString());

        const dailyTarget = Math.ceil((tierLimits.social_posts || 30) / 30);
        const weeklyTarget = dailyTarget * 7;
        const needed = Math.max(0, weeklyTarget - (existingCount || 0));
        if (needed === 0) continue;

        let trendInsight = '';
        try {
          const trends = await researchService.getTrendInsights(brandProfile.industry, brandProfile.audience);
          trendInsight = JSON.stringify(trends.quick_win_ideas || []);
        } catch (err) {
          console.error(`[CRON] Trend research failed for ${client.name}:`, err.message);
        }

        let generatedCount = 0;
        for (const platform of platforms) {
          if (generatedCount >= needed) break;
          const countForPlatform = Math.min(Math.ceil(needed / platforms.length), needed - generatedCount);

          try {
            const generated = await claudeService.generateContent({
              brandProfile, contentType: 'post', platform, count: countForPlatform,
              trendInsight, monthlyGoal: 'increase engagement and thought leadership',
            });

            const items = Array.isArray(generated) ? generated : [generated];
            for (const item of items) {
              const review = await claudeService.reviewContent({ brandProfile, platform, contentBody: item.body });
              let status, finalItem = item, attempts = 1;

              if (review.overall_score >= QUALITY_THRESHOLDS.AUTO_APPROVE) {
                status = 'pending_approval';
              } else if (review.overall_score >= QUALITY_THRESHOLDS.ESCALATE_MIN) {
                status = 'escalated';
              } else {
                let currentReview = review;
                while (currentReview.overall_score < QUALITY_THRESHOLDS.ESCALATE_MIN && attempts < QUALITY_THRESHOLDS.MAX_REGEN_ATTEMPTS) {
                  attempts++;
                  try {
                    const regen = await claudeService.generateContent({ brandProfile, contentType: 'post', platform, count: 1 });
                    const regenItem = Array.isArray(regen) ? regen[0] : regen;
                    currentReview = await claudeService.reviewContent({ brandProfile, platform, contentBody: regenItem.body });
                    if (currentReview.overall_score >= QUALITY_THRESHOLDS.ESCALATE_MIN) finalItem = regenItem;
                  } catch (regenErr) { break; }
                }
                status = currentReview.overall_score >= QUALITY_THRESHOLDS.AUTO_APPROVE ? 'pending_approval' : 'escalated';
              }

              const finalReview = review;
              await supabaseAdmin.from('content_items').insert({
                client_id: client.id, type: 'post', platform, body: finalItem.body,
                hook: finalItem.hook, hashtags: finalItem.hashtags || [], cta: finalItem.cta,
                image_prompt: finalItem.image_prompt, status, quality_score: finalReview.overall_score,
                quality_reason: (finalReview.issues || []).join('; '), generation_attempts: attempts,
              });
              generatedCount++;
            }
          } catch (genErr) {
            console.error(`[CRON] Content gen failed for ${client.name} on ${platform}:`, genErr.message);
          }
        }

        if (generatedCount > 0) {
          try {
            await emailService.sendApprovalNotification({
              clientEmail: client.email, clientName: client.name, contentCount: generatedCount,
              portalUrl: process.env.NEXT_PUBLIC_PORTAL_URL || 'https://portal.autopromo.ai',
            });
          } catch (emailErr) { /* skip */ }
        }
        totalGenerated += generatedCount;
      } catch (clientErr) {
        console.error(`[CRON] Pipeline failed for client ${client.name}:`, clientErr.message);
      }
    }

    res.json({ message: `Content generation complete. Generated ${totalGenerated} items.` });
  } catch (err) {
    console.error('[CRON] Content generation error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

cronRouter.all('/nightly-maintenance', async (req, res) => {
  console.log('[CRON] Starting nightly maintenance...');
  try {
    const { data: clients } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('status', 'active');

    for (const client of (clients || [])) {
      try { await bufferService.pullDailyMetrics(client.id); } catch (err) { /* skip */ }

      try {
        const cutoff = new Date(Date.now() - APPROVAL_TIMEOUT_HOURS * 60 * 60 * 1000).toISOString();
        const { data: expiredItems } = await supabaseAdmin
          .from('content_items').select('*')
          .eq('client_id', client.id).eq('status', 'pending_approval').lt('created_at', cutoff);

        if (expiredItems && expiredItems.length > 0) {
          const ids = expiredItems.map(i => i.id);
          await supabaseAdmin.from('content_items').update({ status: 'auto_approved' }).in('id', ids);

          for (const item of expiredItems) {
            try {
              await bufferService.schedulePost({
                profileId: process.env[`BUFFER_PROFILE_${item.platform.toUpperCase()}`] || '',
                text: item.body + (item.hashtags?.length ? '\n\n' + item.hashtags.join(' ') : ''),
                scheduledAt: item.scheduled_for || new Date(Date.now() + 86400000).toISOString(),
                imageUrl: item.image_url, contentItemId: item.id, clientId: client.id,
              });
            } catch (bufErr) { /* skip */ }
          }

          try {
            await emailService.sendAutoApprovalNotification({
              clientEmail: client.email, clientName: client.name, contentCount: expiredItems.length,
            });
          } catch (emailErr) { /* skip */ }
        }
      } catch (err) { /* skip */ }
    }

    res.json({ message: 'Nightly maintenance complete.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

cronRouter.all('/weekly-upsell', async (req, res) => {
  console.log('[CRON] Starting weekly upsell checks...');
  try {
    const { data: clients } = await supabaseAdmin.from('clients').select('*').eq('status', 'active');

    for (const client of (clients || [])) {
      try {
        if (client.tier === 'starter' && client.onboarded_at) {
          const threeMonthsAgo = new Date();
          threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
          if (new Date(client.onboarded_at) < threeMonthsAgo) {
            const upsellEmail = await claudeService.generateUpsellEmail({
              clientName: client.name, currentTier: 'Starter',
              triggerReason: 'Long-term Starter client ready for next level',
              recentWin: 'consistent content generation over 3 months',
              targetTier: 'Growth', price: '$497/month',
            });
            await emailService.sendUpsellEmail({ clientEmail: client.email, subject: upsellEmail.subject, body: upsellEmail.body });
          }
        }
      } catch (clientErr) { /* skip */ }
    }

    res.json({ message: 'Weekly upsell checks complete.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

cronRouter.all('/monthly-reports', async (req, res) => {
  console.log('[CRON] Starting monthly report generation...');
  try {
    const now = new Date();
    const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const period = `${months[now.getMonth()]} ${now.getFullYear()}`;

    const { data: clients } = await supabaseAdmin.from('clients').select('*').eq('status', 'active');

    for (const client of (clients || [])) {
      try {
        await reportsService.generateMonthlyReport({ clientId: client.id, period });
      } catch (reportErr) {
        console.error(`[CRON] Report failed for ${client.name}:`, reportErr.message);
      }
    }

    res.json({ message: `Monthly reports generated for ${period}.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

cronRouter.all('/lead-outreach', async (req, res) => {
  console.log('[CRON] Starting lead outreach sequence...');
  try {
    const { data: leads } = await supabaseAdmin
      .from('leads').select('*')
      .in('stage', ['new', 'outreach_sent'])
      .lt('outreach_sequence_step', OUTREACH_SEQUENCE.length);

    let sentCount = 0;
    for (const lead of (leads || [])) {
      if (!lead.email) continue;
      const step = lead.outreach_sequence_step || 0;
      const sequenceItem = OUTREACH_SEQUENCE[step];

      if (lead.last_outreach_at) {
        const daysSinceLast = (Date.now() - new Date(lead.last_outreach_at).getTime()) / (1000 * 60 * 60 * 24);
        const requiredDays = step > 0 ? OUTREACH_SEQUENCE[step].day - OUTREACH_SEQUENCE[step - 1].day : 0;
        if (daysSinceLast < requiredDays) continue;
      }

      try {
        const emailData = await claudeService.generateOutreachEmail({
          promptKey: sequenceItem.template,
          vars: {
            contact_name: lead.contact_name, company_name: lead.company,
            industry: lead.industry || 'their industry', recent_news: 'their recent market presence',
            pain_point: 'scaling content creation', case_study: '340% engagement increase in 90 days',
            calendly_url: process.env.CALENDLY_BOOKING_URL || '#', spots_remaining: '3',
          },
        });

        await emailService.sendOutreachEmail({
          to: lead.email, subject: emailData.subject,
          body: emailData.body + (emailData.ps_line ? `\n\nP.S. ${emailData.ps_line}` : ''),
        });

        await supabaseAdmin.from('leads').update({
          outreach_sequence_step: step + 1, last_outreach_at: new Date().toISOString(),
          stage: step === 0 ? 'outreach_sent' : lead.stage,
        }).eq('id', lead.id);

        sentCount++;
      } catch (emailErr) { /* skip */ }
    }

    res.json({ message: `Lead outreach complete. Sent ${sentCount} emails.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.use('/api/cron', cronRouter);

// Error handler (must be after all route registrations)
app.use(errorHandler);

// --- Start Server (skip in serverless) ---
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`AutoPromo API running on port ${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  });
}

module.exports = app;
