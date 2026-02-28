const express = require('express');
const router = express.Router();
const { supabaseAdmin } = require('@autopromo/shared/db');
const { TIERS, CONTENT_TYPE_MAP, QUALITY_THRESHOLDS } = require('@autopromo/shared/constants');
const claudeService = require('../services/claude');
const bufferService = require('../services/buffer');
const replicateService = require('../services/replicate');

/**
 * GET /api/content — List content items with filters.
 */
router.get('/', async (req, res, next) => {
  try {
    const { client_id, status, platform, type, limit } = req.query;
    let query = supabaseAdmin
      .from('content_items')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(parseInt(limit) || 50);

    if (client_id) query = query.eq('client_id', client_id);
    if (status) query = query.eq('status', status);
    if (platform) query = query.eq('platform', platform);
    if (type) query = query.eq('type', type);

    const { data, error } = await query;
    if (error) throw error;
    res.json({ content: data });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/content/:id — Get single content item.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('content_items')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (error || !data) return res.status(404).json({ error: 'Content not found' });
    res.json({ content: data });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/content/generate — Generate content for a client.
 * Body: { client_id, content_type, platform, topic, count }
 */
router.post('/generate', async (req, res, next) => {
  try {
    const { client_id, content_type, platform, topic, count } = req.body;

    if (!client_id) return res.status(400).json({ error: 'client_id is required' });

    // Get client and brand profile
    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('id', client_id)
      .single();

    if (!client) return res.status(404).json({ error: 'Client not found' });

    const { data: brandProfile } = await supabaseAdmin
      .from('brand_profiles')
      .select('*')
      .eq('client_id', client_id)
      .single();

    if (!brandProfile) return res.status(400).json({ error: 'Client has no brand profile. Run onboarding first.' });

    // Check tier limits
    const tierLimits = TIERS[client.tier]?.limits || {};
    const limitKey = CONTENT_TYPE_MAP[content_type || 'post'];

    if (limitKey && tierLimits[limitKey] === 0) {
      return res.status(403).json({
        error: `${content_type} content is not available on the ${client.tier} tier`,
      });
    }

    // Check monthly usage
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const { count: monthlyCount } = await supabaseAdmin
      .from('content_items')
      .select('*', { count: 'exact', head: true })
      .eq('client_id', client_id)
      .eq('type', content_type || 'post')
      .gte('created_at', startOfMonth.toISOString());

    if (limitKey && tierLimits[limitKey] && monthlyCount >= tierLimits[limitKey]) {
      return res.status(403).json({
        error: `Monthly ${content_type} limit reached (${tierLimits[limitKey]}) for ${client.tier} tier`,
      });
    }

    // Generate content via Claude
    const generated = await claudeService.generateContent({
      brandProfile,
      contentType: content_type || 'post',
      platform: platform || brandProfile.posting_platforms?.[0] || 'linkedin',
      topic: topic || 'general industry content',
      count: count || 1,
      monthlyGoal: 'increase engagement and thought leadership',
    });

    // Process generated items through quality gate
    const items = Array.isArray(generated) ? generated : [generated];
    const savedItems = [];

    for (const item of items) {
      // Quality review
      const review = await claudeService.reviewContent({
        brandProfile,
        platform: item.platform || platform || 'linkedin',
        contentBody: item.body,
      });

      let status;
      let attempts = 1;
      let finalItem = item;
      let finalReview = review;

      if (review.overall_score >= QUALITY_THRESHOLDS.AUTO_APPROVE) {
        status = 'pending_approval';
      } else if (review.overall_score >= QUALITY_THRESHOLDS.ESCALATE_MIN) {
        status = 'escalated';
      } else {
        // Regenerate up to 3 times
        while (finalReview.overall_score < QUALITY_THRESHOLDS.ESCALATE_MIN && attempts < QUALITY_THRESHOLDS.MAX_REGEN_ATTEMPTS) {
          attempts++;
          const regen = await claudeService.generateContent({
            brandProfile,
            contentType: content_type || 'post',
            platform: item.platform || platform || 'linkedin',
            topic: topic || 'general industry content',
            count: 1,
          });

          const regenItem = Array.isArray(regen) ? regen[0] : regen;
          finalReview = await claudeService.reviewContent({
            brandProfile,
            platform: regenItem.platform || platform || 'linkedin',
            contentBody: regenItem.body,
          });

          if (finalReview.overall_score >= QUALITY_THRESHOLDS.ESCALATE_MIN) {
            finalItem = regenItem;
            break;
          }
        }

        status = finalReview.overall_score >= QUALITY_THRESHOLDS.AUTO_APPROVE
          ? 'pending_approval'
          : 'escalated';
      }

      // Save to database
      const { data: saved, error } = await supabaseAdmin
        .from('content_items')
        .insert({
          client_id,
          type: content_type || 'post',
          platform: finalItem.platform || platform || 'linkedin',
          body: finalItem.body,
          hook: finalItem.hook,
          hashtags: finalItem.hashtags || [],
          cta: finalItem.cta,
          image_prompt: finalItem.image_prompt,
          status,
          quality_score: finalReview.overall_score,
          quality_reason: (finalReview.issues || []).join('; ') || finalReview.recommendation,
          generation_attempts: attempts,
        })
        .select()
        .single();

      if (error) throw error;
      savedItems.push(saved);
    }

    res.status(201).json({
      message: `Generated ${savedItems.length} content item(s)`,
      content: savedItems,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/content/:id/approve — Approve a content item.
 */
router.post('/:id/approve', async (req, res, next) => {
  try {
    const { data: item, error } = await supabaseAdmin
      .from('content_items')
      .update({ status: 'approved' })
      .eq('id', req.params.id)
      .in('status', ['pending_approval', 'escalated'])
      .select()
      .single();

    if (error || !item) return res.status(404).json({ error: 'Content not found or not in approvable state' });

    // Schedule via Buffer
    try {
      const scheduledTime = item.scheduled_for || getNextScheduleTime(item.platform);
      await bufferService.schedulePost({
        profileId: process.env[`BUFFER_PROFILE_${item.platform.toUpperCase()}`] || '',
        text: formatPostForPlatform(item),
        scheduledAt: scheduledTime,
        imageUrl: item.image_url,
        contentItemId: item.id,
        clientId: item.client_id,
      });
    } catch (bufErr) {
      console.error('Buffer scheduling failed:', bufErr.message);
      // Still mark as approved even if scheduling fails
    }

    res.json({ content: item, message: 'Content approved and scheduling initiated' });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/content/:id/reject — Reject a content item.
 */
router.post('/:id/reject', async (req, res, next) => {
  try {
    const { feedback } = req.body;

    const { data, error } = await supabaseAdmin
      .from('content_items')
      .update({
        status: 'rejected',
        client_feedback: feedback || 'Rejected by client',
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error || !data) return res.status(404).json({ error: 'Content not found' });
    res.json({ content: data });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/content/:id/request-edit — Request edits on content.
 */
router.post('/:id/request-edit', async (req, res, next) => {
  try {
    const { feedback } = req.body;
    if (!feedback) return res.status(400).json({ error: 'feedback is required' });

    const { data: item } = await supabaseAdmin
      .from('content_items')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (!item) return res.status(404).json({ error: 'Content not found' });

    // Get brand profile for revision
    const { data: brandProfile } = await supabaseAdmin
      .from('brand_profiles')
      .select('*')
      .eq('client_id', item.client_id)
      .single();

    // Revise via Claude
    const revised = await claudeService.reviseContent({
      brandProfile: brandProfile || {},
      originalContent: item.body,
      feedback,
    });

    // Update the item
    const { data: updated, error } = await supabaseAdmin
      .from('content_items')
      .update({
        body: revised.body || revised.post?.body || item.body,
        hook: revised.hook || item.hook,
        hashtags: revised.hashtags || item.hashtags,
        cta: revised.cta || item.cta,
        status: 'pending_approval',
        client_feedback: feedback,
        quality_score: revised.quality_score || item.quality_score,
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;
    res.json({ content: updated, message: 'Content revised based on feedback' });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/content/:id/generate-image — Generate image for content item.
 */
router.post('/:id/generate-image', async (req, res, next) => {
  try {
    const { data: item } = await supabaseAdmin
      .from('content_items')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (!item) return res.status(404).json({ error: 'Content not found' });
    if (!item.image_prompt) return res.status(400).json({ error: 'No image_prompt on this content item' });

    const result = await replicateService.generateImage({
      prompt: item.image_prompt,
      clientId: item.client_id,
      contentItemId: item.id,
    });

    res.json({ imageUrl: result.imageUrl, costUsd: result.costUsd });
  } catch (err) {
    next(err);
  }
});

/**
 * Format post body with hashtags for platform.
 */
function formatPostForPlatform(item) {
  let text = item.body || '';
  if (item.hashtags && item.hashtags.length > 0) {
    text += '\n\n' + item.hashtags.join(' ');
  }
  return text;
}

/**
 * Get next available schedule time (simple implementation).
 */
function getNextScheduleTime(platform) {
  const now = new Date();
  now.setDate(now.getDate() + 1);
  const optimalHour = platform === 'linkedin' ? 10 : platform === 'instagram' ? 19 : 12;
  now.setHours(optimalHour, 0, 0, 0);
  return now.toISOString();
}

module.exports = router;
