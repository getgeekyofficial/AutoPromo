const express = require('express');
const router = express.Router();
const { supabaseAdmin } = require('@autopromo/shared/db');
const { TIERS } = require('@autopromo/shared/constants');
const claudeService = require('../services/claude');
const stripeService = require('../services/stripe');
const notionService = require('../services/notion');
const emailService = require('../services/email');

/**
 * GET /api/clients — List all clients with optional filters.
 */
router.get('/', async (req, res, next) => {
  try {
    const { status, tier, search } = req.query;
    let query = supabaseAdmin.from('clients').select('*').order('created_at', { ascending: false });

    if (status) query = query.eq('status', status);
    if (tier) query = query.eq('tier', tier);
    if (search) query = query.or(`name.ilike.%${search}%,email.ilike.%${search}%,company.ilike.%${search}%`);

    const { data, error } = await query;
    if (error) throw error;
    res.json({ clients: data });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/clients/:id — Get single client with brand profile.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { data: client, error } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (error || !client) return res.status(404).json({ error: 'Client not found' });

    const { data: brandProfile } = await supabaseAdmin
      .from('brand_profiles')
      .select('*')
      .eq('client_id', client.id)
      .single();

    // Get content stats
    const { count: pendingCount } = await supabaseAdmin
      .from('content_items')
      .select('*', { count: 'exact', head: true })
      .eq('client_id', client.id)
      .eq('status', 'pending_approval');

    const { count: publishedCount } = await supabaseAdmin
      .from('content_items')
      .select('*', { count: 'exact', head: true })
      .eq('client_id', client.id)
      .eq('status', 'published');

    res.json({
      client,
      brandProfile,
      stats: {
        pending_approval: pendingCount || 0,
        published: publishedCount || 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/clients — Create a new client.
 */
router.post('/', async (req, res, next) => {
  try {
    const { name, email, company, tier } = req.body;

    if (!name || !email) {
      return res.status(400).json({ error: 'name and email are required' });
    }

    const clientTier = tier || 'starter';
    if (!TIERS[clientTier]) {
      return res.status(400).json({ error: `Invalid tier: ${clientTier}` });
    }

    const { data: client, error } = await supabaseAdmin
      .from('clients')
      .insert({
        name,
        email,
        company,
        tier: clientTier,
        mrr: TIERS[clientTier].price || 0,
      })
      .select()
      .single();

    if (error) throw error;

    // Create Stripe customer
    try {
      await stripeService.createCustomer({ name, email, clientId: client.id });
    } catch (stripeErr) {
      console.error('Stripe customer creation failed:', stripeErr.message);
    }

    res.status(201).json({ client });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/clients/:id — Update a client.
 */
router.put('/:id', async (req, res, next) => {
  try {
    const updates = {};
    const allowed = ['name', 'email', 'company', 'tier', 'status', 'mrr', 'notion_page_id', 'next_report_date'];
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    const { data, error } = await supabaseAdmin
      .from('clients')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;
    res.json({ client: data });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/clients/:id — Soft-delete (set status to churned).
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('clients')
      .update({ status: 'churned', mrr: 0 })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;

    // Cancel Stripe subscription if exists
    if (data.stripe_subscription_id) {
      try {
        await stripeService.cancelSubscription(data.stripe_subscription_id);
      } catch (stripeErr) {
        console.error('Stripe cancellation failed:', stripeErr.message);
      }
    }

    res.json({ client: data, message: 'Client churned successfully' });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/clients/:id/onboard — Trigger full onboarding sequence.
 * Expects onboarding form data + sample posts in body.
 */
router.post('/:id/onboard', async (req, res, next) => {
  try {
    const { onboardingData, samplePosts } = req.body;
    const clientId = req.params.id;

    // 1. Build brand voice profile via Claude
    const brandVoice = await claudeService.buildBrandVoice({
      onboardingData,
      samplePosts: samplePosts || [],
    });

    // 2. Save brand profile
    const { error: profileError } = await supabaseAdmin
      .from('brand_profiles')
      .upsert({
        client_id: clientId,
        brand_name: brandVoice.brand_name,
        industry: brandVoice.industry,
        tone: brandVoice.tone,
        audience: brandVoice.audience,
        content_pillars: brandVoice.content_pillars,
        never_use: brandVoice.never_use,
        always_use: brandVoice.always_use,
        competitors: brandVoice.competitors,
        cta_style: brandVoice.cta_style,
        language: brandVoice.language,
        posting_platforms: brandVoice.posting_platforms,
        monthly_volume: brandVoice.monthly_volume,
        voice_json: brandVoice,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'client_id' });

    if (profileError) throw profileError;

    // 3. Run industry research
    const research = await claudeService.researchIndustry(brandVoice);

    // 4. Update onboarded_at timestamp and set next report date
    const nextMonth = new Date();
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    nextMonth.setDate(0); // last day of next month

    await supabaseAdmin
      .from('clients')
      .update({
        onboarded_at: new Date().toISOString(),
        next_report_date: nextMonth.toISOString().split('T')[0],
      })
      .eq('id', clientId);

    res.json({
      message: 'Client onboarded successfully',
      brandProfile: brandVoice,
      industryResearch: research,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/clients/:id/brand-profile — Get brand profile.
 */
router.get('/:id/brand-profile', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('brand_profiles')
      .select('*')
      .eq('client_id', req.params.id)
      .single();

    if (error || !data) return res.status(404).json({ error: 'Brand profile not found' });
    res.json({ brandProfile: data });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/clients/:id/brand-profile — Update brand profile.
 */
router.put('/:id/brand-profile', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('brand_profiles')
      .update({ ...req.body, updated_at: new Date().toISOString() })
      .eq('client_id', req.params.id)
      .select()
      .single();

    if (error) throw error;
    res.json({ brandProfile: data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
