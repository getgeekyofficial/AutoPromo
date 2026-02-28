const express = require('express');
const router = express.Router();
const { supabaseAdmin } = require('@autopromo/shared/db');
const { OUTREACH_SEQUENCE } = require('@autopromo/shared/constants');
const claudeService = require('../services/claude');
const researchService = require('../services/research');
const emailService = require('../services/email');

/**
 * GET /api/leads — List leads with filters.
 */
router.get('/', async (req, res, next) => {
  try {
    const { stage, source, min_score, search } = req.query;
    let query = supabaseAdmin
      .from('leads')
      .select('*')
      .order('created_at', { ascending: false });

    if (stage) query = query.eq('stage', stage);
    if (source) query = query.eq('source', source);
    if (min_score) query = query.gte('score', parseInt(min_score));
    if (search) query = query.or(`company.ilike.%${search}%,contact_name.ilike.%${search}%,email.ilike.%${search}%`);

    const { data, error } = await query;
    if (error) throw error;
    res.json({ leads: data });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/leads/:id — Get single lead.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (error || !data) return res.status(404).json({ error: 'Lead not found' });
    res.json({ lead: data });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/leads — Create a new lead (manually or from import).
 */
router.post('/', async (req, res, next) => {
  try {
    const { company, contact_name, email, linkedin_url, industry, location, source } = req.body;

    if (!company || !contact_name) {
      return res.status(400).json({ error: 'company and contact_name are required' });
    }

    const { data, error } = await supabaseAdmin
      .from('leads')
      .insert({
        company,
        contact_name,
        email,
        linkedin_url,
        industry,
        location,
        source: source || 'manual',
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json({ lead: data });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/leads/:id — Update a lead.
 */
router.put('/:id', async (req, res, next) => {
  try {
    const updates = {};
    const allowed = ['company', 'contact_name', 'email', 'linkedin_url', 'industry', 'location', 'score', 'score_reason', 'recommended_service', 'stage', 'source'];
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }

    const { data, error } = await supabaseAdmin
      .from('leads')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;
    res.json({ lead: data });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/leads/:id — Delete a lead.
 */
router.delete('/:id', async (req, res, next) => {
  try {
    const { error } = await supabaseAdmin
      .from('leads')
      .delete()
      .eq('id', req.params.id);

    if (error) throw error;
    res.json({ message: 'Lead deleted' });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/leads/:id/score — Score a lead using Claude AI.
 */
router.post('/:id/score', async (req, res, next) => {
  try {
    const { data: lead } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    // Enrich with company research
    let companyResearch = {};
    try {
      companyResearch = await researchService.researchCompany(lead.company, lead.industry);
    } catch (err) {
      console.error('Company research failed:', err.message);
    }

    // Score via Claude
    const scoring = await claudeService.scoreLead({
      ...lead,
      research: companyResearch,
    });

    // Update lead with score
    const { data: updated, error } = await supabaseAdmin
      .from('leads')
      .update({
        score: scoring.score,
        score_reason: scoring.reason,
        recommended_service: scoring.recommended_service,
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;
    res.json({ lead: updated, scoring });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/leads/:id/outreach — Send next outreach email in sequence.
 */
router.post('/:id/outreach', async (req, res, next) => {
  try {
    const { data: lead } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!lead.email) return res.status(400).json({ error: 'Lead has no email address' });

    const step = lead.outreach_sequence_step || 0;
    if (step >= OUTREACH_SEQUENCE.length) {
      return res.json({ message: 'Outreach sequence complete for this lead' });
    }

    const sequenceItem = OUTREACH_SEQUENCE[step];

    // Generate the email via Claude
    const emailData = await claudeService.generateOutreachEmail({
      promptKey: sequenceItem.template,
      vars: {
        contact_name: lead.contact_name,
        company_name: lead.company,
        industry: lead.industry || 'their industry',
        recent_news: 'their recent growth and market presence',
        pain_point: 'scaling content creation while maintaining quality',
        case_study: 'A client in a similar industry grew engagement by 340% in 90 days using our AI content engine',
        calendly_url: process.env.CALENDLY_BOOKING_URL || '#',
        spots_remaining: '3',
      },
    });

    // Send the email
    await emailService.sendOutreachEmail({
      to: lead.email,
      subject: emailData.subject,
      body: emailData.body + (emailData.ps_line ? `\n\nP.S. ${emailData.ps_line}` : ''),
    });

    // Update lead sequence step
    const newStage = step === 0 ? 'outreach_sent' : lead.stage;
    const { data: updated, error } = await supabaseAdmin
      .from('leads')
      .update({
        outreach_sequence_step: step + 1,
        last_outreach_at: new Date().toISOString(),
        stage: newStage,
      })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;

    res.json({
      lead: updated,
      email_sent: {
        template: sequenceItem.template,
        step: step + 1,
        total_steps: OUTREACH_SEQUENCE.length,
        subject: emailData.subject,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/leads/import/apollo — Import leads from Apollo.io search.
 */
router.post('/import/apollo', async (req, res, next) => {
  try {
    const { industry, location, employeeCount, titles } = req.body;

    const apolloLeads = await researchService.searchApolloLeads({
      industry,
      location,
      employeeCount,
      titles,
    });

    // Insert leads that don't already exist
    const inserted = [];
    for (const lead of apolloLeads) {
      if (!lead.email) continue;

      const { data: existing } = await supabaseAdmin
        .from('leads')
        .select('id')
        .eq('email', lead.email)
        .single();

      if (!existing) {
        const { data, error } = await supabaseAdmin
          .from('leads')
          .insert(lead)
          .select()
          .single();

        if (!error && data) inserted.push(data);
      }
    }

    res.json({
      message: `Imported ${inserted.length} new leads from Apollo`,
      leads: inserted,
      total_found: apolloLeads.length,
      duplicates_skipped: apolloLeads.length - inserted.length,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/leads/:id/mark-replied — Mark lead as replied (pauses sequence).
 */
router.post('/:id/mark-replied', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('leads')
      .update({ stage: 'replied' })
      .eq('id', req.params.id)
      .select()
      .single();

    if (error) throw error;
    res.json({ lead: data });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
