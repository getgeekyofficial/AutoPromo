const express = require('express');
const router = express.Router();
const { supabaseAdmin } = require('@autopromo/shared/db');
const stripeService = require('../services/stripe');

/**
 * POST /api/webhooks/stripe — Stripe webhook handler.
 * Note: This route uses raw body parser (configured in index.js).
 */
router.post('/stripe', async (req, res) => {
  const sig = req.headers['stripe-signature'];

  try {
    const event = stripeService.constructWebhookEvent(req.body, sig);
    console.log(`Stripe webhook received: ${event.type}`);

    const result = await stripeService.handleWebhookEvent(event);
    console.log('Stripe webhook result:', result);

    res.json({ received: true, result });
  } catch (err) {
    console.error('Stripe webhook error:', err.message);
    return res.status(400).json({ error: `Webhook Error: ${err.message}` });
  }
});

/**
 * POST /api/webhooks/make — Make.com webhook handler.
 * Handles various automation triggers from Make.com scenarios.
 */
router.post('/make', async (req, res, next) => {
  try {
    const { action, data } = req.body;

    switch (action) {
      case 'new_lead': {
        // Create lead from Make.com automation
        const { error } = await supabaseAdmin.from('leads').insert({
          company: data.company,
          contact_name: data.contact_name,
          email: data.email,
          linkedin_url: data.linkedin_url,
          industry: data.industry,
          location: data.location,
          source: data.source || 'make',
        });
        if (error) throw error;
        res.json({ received: true, action: 'lead_created' });
        break;
      }

      case 'onboarding_complete': {
        // Update client status after onboarding form submitted via Make
        if (data.client_id) {
          await supabaseAdmin
            .from('clients')
            .update({ onboarded_at: new Date().toISOString() })
            .eq('id', data.client_id);
        }
        res.json({ received: true, action: 'onboarding_updated' });
        break;
      }

      case 'content_published': {
        // Mark content as published (triggered from Buffer via Make)
        if (data.content_item_id) {
          await supabaseAdmin
            .from('content_items')
            .update({
              status: 'published',
              published_at: new Date().toISOString(),
            })
            .eq('id', data.content_item_id);
        }
        res.json({ received: true, action: 'content_published' });
        break;
      }

      default:
        res.json({ received: true, action: 'unknown', message: `Unknown action: ${action}` });
    }
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/webhooks/calendly — Calendly webhook handler.
 * Triggered when a prospect books a discovery call.
 */
router.post('/calendly', async (req, res, next) => {
  try {
    const { event, payload } = req.body;

    if (event === 'invitee.created') {
      const invitee = payload?.invitee || {};
      const email = invitee.email;
      const name = invitee.name;

      if (email) {
        // Check if lead exists
        const { data: existingLead } = await supabaseAdmin
          .from('leads')
          .select('id')
          .eq('email', email)
          .single();

        if (existingLead) {
          // Update lead stage to call_booked
          await supabaseAdmin
            .from('leads')
            .update({
              stage: 'call_booked',
              calendly_event_id: payload.event?.uuid,
            })
            .eq('id', existingLead.id);
        } else {
          // Create new lead from Calendly booking
          await supabaseAdmin.from('leads').insert({
            company: invitee.company || '',
            contact_name: name,
            email,
            stage: 'call_booked',
            source: 'calendly',
          });
        }
      }

      res.json({ received: true, action: 'call_booked' });
    } else if (event === 'invitee.canceled') {
      // If they cancel, revert stage
      const email = payload?.invitee?.email;
      if (email) {
        await supabaseAdmin
          .from('leads')
          .update({ stage: 'replied' })
          .eq('email', email)
          .eq('stage', 'call_booked');
      }
      res.json({ received: true, action: 'call_cancelled' });
    } else {
      res.json({ received: true, action: 'ignored' });
    }
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/webhooks/buffer — Buffer webhook handler.
 * Triggered when a post is published or fails.
 */
router.post('/buffer', async (req, res, next) => {
  try {
    const { update_id, status } = req.body;

    if (update_id) {
      const newStatus = status === 'sent' ? 'published' : status;

      const { data } = await supabaseAdmin
        .from('content_items')
        .update({
          status: newStatus === 'published' ? 'published' : 'scheduled',
          published_at: newStatus === 'published' ? new Date().toISOString() : null,
        })
        .eq('buffer_post_id', update_id)
        .select();

      res.json({ received: true, updated: data?.length || 0 });
    } else {
      res.json({ received: true, action: 'no_update_id' });
    }
  } catch (err) {
    next(err);
  }
});

module.exports = router;
