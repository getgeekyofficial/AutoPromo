const express = require('express');
const router = express.Router();
const { supabaseAdmin } = require('@autopromo/shared/db');
const { TIERS } = require('@autopromo/shared/constants');
const stripeService = require('../services/stripe');

/**
 * POST /api/billing/checkout — Create a Stripe checkout session.
 * Body: { client_id, tier }
 */
router.post('/checkout', async (req, res, next) => {
  try {
    const { client_id, tier, success_url, cancel_url } = req.body;

    if (!client_id || !tier) {
      return res.status(400).json({ error: 'client_id and tier are required' });
    }

    if (!TIERS[tier]) {
      return res.status(400).json({ error: `Invalid tier: ${tier}` });
    }

    // Get client
    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('id', client_id)
      .single();

    if (!client) return res.status(404).json({ error: 'Client not found' });

    // Create or get Stripe customer
    let customerId = client.stripe_customer_id;
    if (!customerId) {
      const customer = await stripeService.createCustomer({
        name: client.name,
        email: client.email,
        clientId: client.id,
      });
      customerId = customer.id;
    }

    // Create checkout session
    const session = await stripeService.createCheckoutSession({
      customerId,
      tier,
      clientId: client.id,
      successUrl: success_url,
      cancelUrl: cancel_url,
    });

    res.json({ checkoutUrl: session.url, sessionId: session.id });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/billing/portal — Get Stripe billing portal URL.
 * Body: { client_id }
 */
router.post('/portal', async (req, res, next) => {
  try {
    const { client_id, return_url } = req.body;

    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('stripe_customer_id')
      .eq('id', client_id)
      .single();

    if (!client?.stripe_customer_id) {
      return res.status(400).json({ error: 'Client has no Stripe customer ID' });
    }

    const session = await stripeService.createPortalSession(client.stripe_customer_id, return_url);
    res.json({ portalUrl: session.url });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/billing/upgrade — Upgrade a client's subscription.
 * Body: { client_id, new_tier }
 */
router.post('/upgrade', async (req, res, next) => {
  try {
    const { client_id, new_tier } = req.body;

    if (!TIERS[new_tier]) {
      return res.status(400).json({ error: `Invalid tier: ${new_tier}` });
    }

    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('*')
      .eq('id', client_id)
      .single();

    if (!client) return res.status(404).json({ error: 'Client not found' });
    if (!client.stripe_subscription_id) {
      return res.status(400).json({ error: 'Client has no active subscription' });
    }

    const subscription = await stripeService.updateSubscription({
      subscriptionId: client.stripe_subscription_id,
      newTier: new_tier,
      clientId: client_id,
    });

    // Log upsell revenue
    if (TIERS[new_tier].price > (client.mrr || 0)) {
      await supabaseAdmin.from('revenue').insert({
        client_id,
        type: 'upsell',
        amount_usd: TIERS[new_tier].price - (client.mrr || 0),
        service_tier: new_tier,
      });
    }

    res.json({
      message: `Subscription upgraded to ${new_tier}`,
      subscription: { id: subscription.id, status: subscription.status },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/billing/cancel — Cancel a client's subscription.
 * Body: { client_id }
 */
router.post('/cancel', async (req, res, next) => {
  try {
    const { client_id } = req.body;

    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('stripe_subscription_id')
      .eq('id', client_id)
      .single();

    if (!client?.stripe_subscription_id) {
      return res.status(400).json({ error: 'Client has no active subscription' });
    }

    await stripeService.cancelSubscription(client.stripe_subscription_id);

    await supabaseAdmin
      .from('clients')
      .update({ status: 'churned', mrr: 0 })
      .eq('id', client_id);

    res.json({ message: 'Subscription cancelled' });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/billing/revenue — Get revenue summary.
 */
router.get('/revenue', async (req, res, next) => {
  try {
    const { period } = req.query; // 'month' | 'year' | 'all'

    let query = supabaseAdmin.from('revenue').select('*').order('date', { ascending: false });

    if (period === 'month') {
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      startOfMonth.setHours(0, 0, 0, 0);
      query = query.gte('date', startOfMonth.toISOString().split('T')[0]);
    } else if (period === 'year') {
      const startOfYear = new Date();
      startOfYear.setMonth(0, 1);
      startOfYear.setHours(0, 0, 0, 0);
      query = query.gte('date', startOfYear.toISOString().split('T')[0]);
    }

    const { data, error } = await query;
    if (error) throw error;

    const total = (data || []).reduce((sum, r) => sum + parseFloat(r.amount_usd || 0), 0);

    // Get MRR
    const { data: activeClients } = await supabaseAdmin
      .from('clients')
      .select('mrr')
      .eq('status', 'active');

    const mrr = (activeClients || []).reduce((sum, c) => sum + parseFloat(c.mrr || 0), 0);

    // Get costs
    let costsQuery = supabaseAdmin.from('costs').select('*');
    if (period === 'month') {
      const startOfMonth = new Date();
      startOfMonth.setDate(1);
      costsQuery = costsQuery.gte('date', startOfMonth.toISOString().split('T')[0]);
    }

    const { data: costsData } = await costsQuery;
    const totalCosts = (costsData || []).reduce((sum, c) => sum + parseFloat(c.amount_usd || 0), 0);

    res.json({
      revenue: data,
      summary: {
        total_revenue: total,
        mrr,
        arr: mrr * 12,
        total_costs: totalCosts,
        profit: total - totalCosts,
        margin: total > 0 ? ((total - totalCosts) / total * 100).toFixed(1) : 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
