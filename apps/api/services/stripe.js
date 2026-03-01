const Stripe = require('stripe');
const { supabaseAdmin } = require('@autopromo/shared/db');
const { TIERS, RETRY_CONFIG } = require('@autopromo/shared/constants');

let _stripe = null;
function getStripe() {
  if (!_stripe) {
    if (!process.env.STRIPE_SECRET_KEY) {
      throw new Error('STRIPE_SECRET_KEY environment variable is required');
    }
    _stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  }
  return _stripe;
}

const PRICE_IDS = {
  starter: process.env.STRIPE_STARTER_PRICE_ID,
  growth: process.env.STRIPE_GROWTH_PRICE_ID,
  scale: process.env.STRIPE_SCALE_PRICE_ID,
};

/**
 * Retry wrapper for Stripe API calls.
 */
async function withRetry(fn) {
  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      console.error(`Stripe API attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * Create a Stripe customer for a client.
 */
async function createCustomer({ name, email, clientId }) {
  const customer = await withRetry(() =>
    getStripe().customers.create({
      name,
      email,
      metadata: { autopromo_client_id: clientId },
    })
  );

  if (supabaseAdmin) {
    await supabaseAdmin
      .from('clients')
      .update({ stripe_customer_id: customer.id })
      .eq('id', clientId);
  }

  return customer;
}

/**
 * Create a subscription for a client.
 */
async function createSubscription({ customerId, tier, clientId }) {
  const priceId = PRICE_IDS[tier];
  if (!priceId) {
    throw new Error(`No Stripe price ID configured for tier: ${tier}`);
  }

  const subscription = await withRetry(() =>
    getStripe().subscriptions.create({
      customer: customerId,
      items: [{ price: priceId }],
      metadata: { autopromo_client_id: clientId, tier },
    })
  );

  if (supabaseAdmin) {
    await supabaseAdmin
      .from('clients')
      .update({
        stripe_subscription_id: subscription.id,
        mrr: TIERS[tier].price,
        tier,
      })
      .eq('id', clientId);
  }

  return subscription;
}

/**
 * Cancel a subscription.
 */
async function cancelSubscription(subscriptionId) {
  return withRetry(() => getStripe().subscriptions.cancel(subscriptionId));
}

/**
 * Update a subscription to a new tier.
 */
async function updateSubscription({ subscriptionId, newTier, clientId }) {
  const priceId = PRICE_IDS[newTier];
  if (!priceId) {
    throw new Error(`No Stripe price ID configured for tier: ${newTier}`);
  }

  const subscription = await withRetry(async () => {
    const sub = await getStripe().subscriptions.retrieve(subscriptionId);
    return getStripe().subscriptions.update(subscriptionId, {
      items: [{ id: sub.items.data[0].id, price: priceId }],
      metadata: { tier: newTier },
    });
  });

  if (supabaseAdmin) {
    await supabaseAdmin
      .from('clients')
      .update({ tier: newTier, mrr: TIERS[newTier].price })
      .eq('id', clientId);
  }

  return subscription;
}

/**
 * Create a Stripe Checkout session for onboarding.
 */
async function createCheckoutSession({ customerId, tier, clientId, successUrl, cancelUrl }) {
  const priceId = PRICE_IDS[tier];
  if (!priceId) {
    throw new Error(`No Stripe price ID configured for tier: ${tier}`);
  }

  return withRetry(() =>
    getStripe().checkout.sessions.create({
      customer: customerId,
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: successUrl || `${process.env.NEXT_PUBLIC_PORTAL_URL}/dashboard?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: cancelUrl || `${process.env.NEXT_PUBLIC_PORTAL_URL}/`,
      metadata: { autopromo_client_id: clientId, tier },
    })
  );
}

/**
 * Get customer billing portal URL.
 */
async function createPortalSession(customerId, returnUrl) {
  return withRetry(() =>
    getStripe().billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl || `${process.env.NEXT_PUBLIC_PORTAL_URL}/dashboard`,
    })
  );
}

/**
 * Verify and construct a Stripe webhook event.
 */
function constructWebhookEvent(rawBody, signature) {
  return getStripe().webhooks.constructEvent(
    rawBody,
    signature,
    process.env.STRIPE_WEBHOOK_SECRET
  );
}

/**
 * Handle Stripe webhook events.
 */
async function handleWebhookEvent(event) {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      const clientId = session.metadata?.autopromo_client_id;
      const tier = session.metadata?.tier;
      if (clientId && supabaseAdmin) {
        await supabaseAdmin
          .from('clients')
          .update({
            stripe_customer_id: session.customer,
            stripe_subscription_id: session.subscription,
            tier,
            mrr: TIERS[tier]?.price || 0,
            status: 'active',
            onboarded_at: new Date().toISOString(),
          })
          .eq('id', clientId);

        // Log initial revenue
        await supabaseAdmin.from('revenue').insert({
          client_id: clientId,
          type: 'subscription',
          amount_usd: TIERS[tier]?.price || 0,
          stripe_payment_id: session.payment_intent,
          service_tier: tier,
        });
      }
      console.log(`Checkout completed for client ${clientId}, tier ${tier}`);
      return { action: 'onboarding_started', clientId, tier };
    }

    case 'invoice.payment_succeeded': {
      const invoice = event.data.object;
      const subscription = await getStripe().subscriptions.retrieve(invoice.subscription);
      const clientId = subscription.metadata?.autopromo_client_id;
      if (clientId && supabaseAdmin) {
        await supabaseAdmin.from('revenue').insert({
          client_id: clientId,
          type: 'subscription',
          amount_usd: invoice.amount_paid / 100,
          stripe_payment_id: invoice.payment_intent,
          service_tier: subscription.metadata?.tier,
        });
      }
      console.log(`Payment received for client ${clientId}: $${invoice.amount_paid / 100}`);
      return { action: 'payment_received', clientId };
    }

    case 'customer.subscription.deleted': {
      const subscription = event.data.object;
      const clientId = subscription.metadata?.autopromo_client_id;
      if (clientId && supabaseAdmin) {
        await supabaseAdmin
          .from('clients')
          .update({ status: 'churned', mrr: 0 })
          .eq('id', clientId);
      }
      console.log(`Subscription cancelled for client ${clientId}`);
      return { action: 'churned', clientId };
    }

    case 'customer.subscription.updated': {
      const subscription = event.data.object;
      const clientId = subscription.metadata?.autopromo_client_id;
      const tier = subscription.metadata?.tier;
      if (clientId && tier && supabaseAdmin) {
        await supabaseAdmin
          .from('clients')
          .update({ tier, mrr: TIERS[tier]?.price || 0 })
          .eq('id', clientId);
      }
      return { action: 'subscription_updated', clientId, tier };
    }

    default:
      console.log(`Unhandled Stripe event type: ${event.type}`);
      return { action: 'ignored', type: event.type };
  }
}

module.exports = {
  getStripe,
  createCustomer,
  createSubscription,
  cancelSubscription,
  updateSubscription,
  createCheckoutSession,
  createPortalSession,
  constructWebhookEvent,
  handleWebhookEvent,
};
