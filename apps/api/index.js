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
  origin: [
    process.env.NEXT_PUBLIC_API_URL,
    process.env.NEXT_PUBLIC_PORTAL_URL,
    'http://localhost:3001',
    'http://localhost:3002',
  ].filter(Boolean),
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

// Error handler
app.use(errorHandler);

// --- Cron Jobs ---

/**
 * 08:30 UTC Daily — Content Generation Pipeline
 * For each active client: generate content, quality-check, and queue for approval.
 */
cron.schedule('30 8 * * *', async () => {
  console.log('[CRON] Starting daily content generation pipeline...');
  try {
    const { data: clients } = await supabaseAdmin
      .from('clients')
      .select('*, brand_profiles(*)')
      .eq('status', 'active')
      .not('onboarded_at', 'is', null);

    if (!clients || clients.length === 0) {
      console.log('[CRON] No active onboarded clients found.');
      return;
    }

    for (const client of clients) {
      try {
        const brandProfile = client.brand_profiles?.[0];
        if (!brandProfile) {
          console.log(`[CRON] Client ${client.name} has no brand profile, skipping.`);
          continue;
        }

        const tierLimits = TIERS[client.tier]?.limits || {};
        const platforms = brandProfile.posting_platforms || ['linkedin'];

        // Check how many items needed for next 7 days
        const sevenDaysOut = new Date();
        sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

        const { count: existingCount } = await supabaseAdmin
          .from('content_items')
          .select('*', { count: 'exact', head: true })
          .eq('client_id', client.id)
          .in('status', ['pending_approval', 'approved', 'auto_approved', 'scheduled'])
          .gte('created_at', new Date().toISOString());

        const dailyTarget = Math.ceil((tierLimits.social_posts || 30) / 30);
        const weeklyTarget = dailyTarget * 7;
        const needed = Math.max(0, weeklyTarget - (existingCount || 0));

        if (needed === 0) {
          console.log(`[CRON] Client ${client.name}: calendar full for next 7 days.`);
          continue;
        }

        // Get trend insights
        let trendInsight = '';
        try {
          const trends = await researchService.getTrendInsights(
            brandProfile.industry,
            brandProfile.audience
          );
          trendInsight = JSON.stringify(trends.quick_win_ideas || []);
        } catch (err) {
          console.error(`[CRON] Trend research failed for ${client.name}:`, err.message);
        }

        // Generate content for each platform
        let generatedCount = 0;
        for (const platform of platforms) {
          if (generatedCount >= needed) break;

          const countForPlatform = Math.min(
            Math.ceil(needed / platforms.length),
            needed - generatedCount
          );

          try {
            const generated = await claudeService.generateContent({
              brandProfile,
              contentType: 'post',
              platform,
              count: countForPlatform,
              trendInsight,
              monthlyGoal: 'increase engagement and thought leadership',
            });

            const items = Array.isArray(generated) ? generated : [generated];

            for (const item of items) {
              // Quality gate
              const review = await claudeService.reviewContent({
                brandProfile,
                platform,
                contentBody: item.body,
              });

              let status;
              let finalItem = item;
              let attempts = 1;

              if (review.overall_score >= QUALITY_THRESHOLDS.AUTO_APPROVE) {
                status = 'pending_approval';
              } else if (review.overall_score >= QUALITY_THRESHOLDS.ESCALATE_MIN) {
                status = 'escalated';
              } else {
                // Regenerate
                let currentReview = review;
                while (currentReview.overall_score < QUALITY_THRESHOLDS.ESCALATE_MIN && attempts < QUALITY_THRESHOLDS.MAX_REGEN_ATTEMPTS) {
                  attempts++;
                  try {
                    const regen = await claudeService.generateContent({
                      brandProfile,
                      contentType: 'post',
                      platform,
                      count: 1,
                    });
                    const regenItem = Array.isArray(regen) ? regen[0] : regen;
                    currentReview = await claudeService.reviewContent({
                      brandProfile,
                      platform,
                      contentBody: regenItem.body,
                    });
                    if (currentReview.overall_score >= QUALITY_THRESHOLDS.ESCALATE_MIN) {
                      finalItem = regenItem;
                    }
                  } catch (regenErr) {
                    console.error(`[CRON] Regeneration failed:`, regenErr.message);
                    break;
                  }
                }
                status = currentReview.overall_score >= QUALITY_THRESHOLDS.AUTO_APPROVE
                  ? 'pending_approval'
                  : 'escalated';
              }

              // Use the latest review (currentReview if regenerated, otherwise original review)
              const finalReview = (typeof currentReview !== 'undefined') ? currentReview : review;
              await supabaseAdmin.from('content_items').insert({
                client_id: client.id,
                type: 'post',
                platform,
                body: finalItem.body,
                hook: finalItem.hook,
                hashtags: finalItem.hashtags || [],
                cta: finalItem.cta,
                image_prompt: finalItem.image_prompt,
                status,
                quality_score: finalReview.overall_score,
                quality_reason: (finalReview.issues || []).join('; '),
                generation_attempts: attempts,
              });

              generatedCount++;
            }
          } catch (genErr) {
            console.error(`[CRON] Content gen failed for ${client.name} on ${platform}:`, genErr.message);
          }
        }

        // Notify client
        if (generatedCount > 0) {
          try {
            await emailService.sendApprovalNotification({
              clientEmail: client.email,
              clientName: client.name,
              contentCount: generatedCount,
              portalUrl: process.env.NEXT_PUBLIC_PORTAL_URL || 'https://portal.autopromo.ai',
            });
          } catch (emailErr) {
            console.error(`[CRON] Email notification failed for ${client.name}:`, emailErr.message);
          }
        }

        console.log(`[CRON] Client ${client.name}: generated ${generatedCount} content items.`);
      } catch (clientErr) {
        console.error(`[CRON] Pipeline failed for client ${client.name}:`, clientErr.message);
      }
    }

    console.log('[CRON] Daily content generation pipeline complete.');
  } catch (err) {
    console.error('[CRON] Content generation pipeline error:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * 23:00 UTC Daily — Metrics pull, approval timeout, upsell checks.
 */
cron.schedule('0 23 * * *', async () => {
  console.log('[CRON] Starting nightly maintenance...');
  try {
    const { data: clients } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('status', 'active');

    for (const client of (clients || [])) {
      // 1. Pull daily metrics from Buffer
      try {
        await bufferService.pullDailyMetrics(client.id);
      } catch (err) {
        console.error(`[CRON] Metrics pull failed for ${client.name}:`, err.message);
      }

      // 2. Auto-approve content pending > 48 hours
      try {
        const cutoff = new Date(Date.now() - APPROVAL_TIMEOUT_HOURS * 60 * 60 * 1000).toISOString();

        const { data: expiredItems } = await supabaseAdmin
          .from('content_items')
          .select('*')
          .eq('client_id', client.id)
          .eq('status', 'pending_approval')
          .lt('created_at', cutoff);

        if (expiredItems && expiredItems.length > 0) {
          const ids = expiredItems.map((i) => i.id);
          await supabaseAdmin
            .from('content_items')
            .update({ status: 'auto_approved' })
            .in('id', ids);

          // Schedule via Buffer
          for (const item of expiredItems) {
            try {
              await bufferService.schedulePost({
                profileId: process.env[`BUFFER_PROFILE_${item.platform.toUpperCase()}`] || '',
                text: item.body + (item.hashtags?.length ? '\n\n' + item.hashtags.join(' ') : ''),
                scheduledAt: item.scheduled_for || new Date(Date.now() + 86400000).toISOString(),
                imageUrl: item.image_url,
                contentItemId: item.id,
                clientId: client.id,
              });
            } catch (bufErr) {
              console.error(`[CRON] Buffer scheduling failed for item ${item.id}:`, bufErr.message);
            }
          }

          // Notify client
          try {
            await emailService.sendAutoApprovalNotification({
              clientEmail: client.email,
              clientName: client.name,
              contentCount: expiredItems.length,
            });
          } catch (emailErr) {
            console.error(`[CRON] Auto-approval email failed:`, emailErr.message);
          }

          console.log(`[CRON] Auto-approved ${expiredItems.length} items for ${client.name}`);
        }
      } catch (err) {
        console.error(`[CRON] Auto-approval check failed for ${client.name}:`, err.message);
      }
    }

    console.log('[CRON] Nightly maintenance complete.');
  } catch (err) {
    console.error('[CRON] Nightly maintenance error:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * Weekly (Sunday 10:00 UTC) — Upsell checks.
 */
cron.schedule('0 10 * * 0', async () => {
  console.log('[CRON] Starting weekly upsell checks...');
  try {
    const { data: clients } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('status', 'active');

    for (const client of (clients || [])) {
      try {
        // Check 1: Client on Starter for 3+ months
        if (client.tier === 'starter' && client.onboarded_at) {
          const onboardedDate = new Date(client.onboarded_at);
          const threeMonthsAgo = new Date();
          threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);

          if (onboardedDate < threeMonthsAgo) {
            const upsellEmail = await claudeService.generateUpsellEmail({
              clientName: client.name,
              currentTier: 'Starter',
              triggerReason: 'Long-term Starter client ready for next level',
              recentWin: 'consistent content generation over 3 months',
              targetTier: 'Growth',
              price: '$497/month',
            });

            await emailService.sendUpsellEmail({
              clientEmail: client.email,
              subject: upsellEmail.subject,
              body: upsellEmail.body,
            });
            console.log(`[CRON] Sent Starter upsell email to ${client.name}`);
          }
        }

        // Check 2: Content volume at 90% of tier limit
        const tierLimits = TIERS[client.tier]?.limits || {};
        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);

        const { count: monthlyPosts } = await supabaseAdmin
          .from('content_items')
          .select('*', { count: 'exact', head: true })
          .eq('client_id', client.id)
          .eq('type', 'post')
          .gte('created_at', startOfMonth.toISOString());

        if (tierLimits.social_posts && monthlyPosts >= tierLimits.social_posts * 0.9) {
          console.log(`[CRON] ${client.name} at 90%+ of post limit (${monthlyPosts}/${tierLimits.social_posts})`);
          // Flag in dashboard via status update or notification
        }

        // Check 3: Engagement growth (compare last 2 months)
        const twoMonthsAgo = new Date();
        twoMonthsAgo.setMonth(twoMonthsAgo.getMonth() - 2);
        const oneMonthAgo = new Date();
        oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);

        const { data: oldMetrics } = await supabaseAdmin
          .from('metrics')
          .select('likes, comments, shares')
          .eq('client_id', client.id)
          .gte('date', twoMonthsAgo.toISOString().split('T')[0])
          .lt('date', oneMonthAgo.toISOString().split('T')[0]);

        const { data: recentMetrics } = await supabaseAdmin
          .from('metrics')
          .select('likes, comments, shares')
          .eq('client_id', client.id)
          .gte('date', oneMonthAgo.toISOString().split('T')[0]);

        const oldEngagement = (oldMetrics || []).reduce((s, m) => s + (m.likes || 0) + (m.comments || 0) + (m.shares || 0), 0);
        const newEngagement = (recentMetrics || []).reduce((s, m) => s + (m.likes || 0) + (m.comments || 0) + (m.shares || 0), 0);

        if (oldEngagement > 0 && newEngagement > oldEngagement * 1.5) {
          const nextTier = client.tier === 'starter' ? 'growth' : client.tier === 'growth' ? 'scale' : null;
          if (nextTier) {
            const upsellEmail = await claudeService.generateUpsellEmail({
              clientName: client.name,
              currentTier: client.tier,
              triggerReason: 'Engagement up 50%+ over last 2 months',
              recentWin: `${Math.round((newEngagement / oldEngagement - 1) * 100)}% engagement increase`,
              targetTier: TIERS[nextTier].name,
              price: `$${TIERS[nextTier].price}/month`,
            });

            await emailService.sendUpsellEmail({
              clientEmail: client.email,
              subject: upsellEmail.subject,
              body: upsellEmail.body,
            });
            console.log(`[CRON] Sent engagement upsell email to ${client.name}`);
          }
        }
      } catch (clientErr) {
        console.error(`[CRON] Upsell check failed for ${client.name}:`, clientErr.message);
      }
    }

    console.log('[CRON] Weekly upsell checks complete.');
  } catch (err) {
    console.error('[CRON] Upsell checks error:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * Last day of month at 20:00 UTC — Monthly report generation.
 */
cron.schedule('0 20 28-31 * *', async () => {
  // Only run on the actual last day of the month
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (tomorrow.getDate() !== 1) return; // Not the last day

  console.log('[CRON] Starting monthly report generation...');
  try {
    const months = ['January','February','March','April','May','June',
                    'July','August','September','October','November','December'];
    const period = `${months[now.getMonth()]} ${now.getFullYear()}`;

    const { data: clients } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('status', 'active');

    for (const client of (clients || [])) {
      try {
        await reportsService.generateMonthlyReport({
          clientId: client.id,
          period,
        });
        console.log(`[CRON] Generated report for ${client.name}: ${period}`);
      } catch (reportErr) {
        console.error(`[CRON] Report failed for ${client.name}:`, reportErr.message);
      }
    }

    console.log('[CRON] Monthly report generation complete.');
  } catch (err) {
    console.error('[CRON] Monthly report error:', err.message);
  }
}, { timezone: 'UTC' });

/**
 * Daily at 09:00 UTC — Lead outreach sequence automation.
 */
cron.schedule('0 9 * * *', async () => {
  console.log('[CRON] Starting lead outreach sequence...');
  try {
    // Get leads that are in outreach pipeline
    const { data: leads } = await supabaseAdmin
      .from('leads')
      .select('*')
      .in('stage', ['new', 'outreach_sent'])
      .lt('outreach_sequence_step', OUTREACH_SEQUENCE.length);

    for (const lead of (leads || [])) {
      if (!lead.email) continue;

      const step = lead.outreach_sequence_step || 0;
      const sequenceItem = OUTREACH_SEQUENCE[step];

      // Check if enough days have passed since last outreach
      if (lead.last_outreach_at) {
        const daysSinceLast = (Date.now() - new Date(lead.last_outreach_at).getTime()) / (1000 * 60 * 60 * 24);
        const requiredDays = step > 0
          ? OUTREACH_SEQUENCE[step].day - OUTREACH_SEQUENCE[step - 1].day
          : 0;

        if (daysSinceLast < requiredDays) continue;
      }

      try {
        const emailData = await claudeService.generateOutreachEmail({
          promptKey: sequenceItem.template,
          vars: {
            contact_name: lead.contact_name,
            company_name: lead.company,
            industry: lead.industry || 'their industry',
            recent_news: 'their recent market presence',
            pain_point: 'scaling content creation',
            case_study: '340% engagement increase in 90 days',
            calendly_url: process.env.CALENDLY_BOOKING_URL || '#',
            spots_remaining: '3',
          },
        });

        await emailService.sendOutreachEmail({
          to: lead.email,
          subject: emailData.subject,
          body: emailData.body + (emailData.ps_line ? `\n\nP.S. ${emailData.ps_line}` : ''),
        });

        await supabaseAdmin
          .from('leads')
          .update({
            outreach_sequence_step: step + 1,
            last_outreach_at: new Date().toISOString(),
            stage: step === 0 ? 'outreach_sent' : lead.stage,
          })
          .eq('id', lead.id);

        console.log(`[CRON] Sent ${sequenceItem.template} to ${lead.contact_name} at ${lead.company}`);
      } catch (emailErr) {
        console.error(`[CRON] Outreach failed for ${lead.contact_name}:`, emailErr.message);
      }
    }

    console.log('[CRON] Lead outreach sequence complete.');
  } catch (err) {
    console.error('[CRON] Lead outreach error:', err.message);
  }
}, { timezone: 'UTC' });

// --- Start Server ---
app.listen(PORT, () => {
  console.log(`AutoPromo API running on port ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

module.exports = app;
