const express = require('express');
const router = express.Router();
const { supabaseAdmin } = require('@autopromo/shared/db');
const reportsService = require('../services/reports');
const emailService = require('../services/email');

/**
 * GET /api/reports — List reports with optional filters.
 */
router.get('/', async (req, res, next) => {
  try {
    const { client_id, period } = req.query;
    let query = supabaseAdmin
      .from('reports')
      .select('*, clients(name, company)')
      .order('created_at', { ascending: false });

    if (client_id) query = query.eq('client_id', client_id);
    if (period) query = query.eq('period', period);

    const { data, error } = await query;
    if (error) throw error;
    res.json({ reports: data });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/reports/:id — Get single report.
 */
router.get('/:id', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('reports')
      .select('*, clients(name, company, email)')
      .eq('id', req.params.id)
      .single();

    if (error || !data) return res.status(404).json({ error: 'Report not found' });
    res.json({ report: data });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/reports/generate — Generate a monthly report for a client.
 * Body: { client_id, period }
 */
router.post('/generate', async (req, res, next) => {
  try {
    const { client_id, period } = req.body;

    if (!client_id || !period) {
      return res.status(400).json({ error: 'client_id and period are required' });
    }

    const result = await reportsService.generateMonthlyReport({ clientId: client_id, period });

    res.status(201).json({
      message: 'Report generated successfully',
      report: result,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/reports/:id/send — Re-send a report email.
 */
router.post('/:id/send', async (req, res, next) => {
  try {
    const { data: report } = await supabaseAdmin
      .from('reports')
      .select('*, clients(name, email)')
      .eq('id', req.params.id)
      .single();

    if (!report) return res.status(404).json({ error: 'Report not found' });

    await emailService.sendReportEmail({
      clientEmail: report.clients.email,
      clientName: report.clients.name,
      period: report.period,
      pdfUrl: report.pdf_url,
    });

    await supabaseAdmin
      .from('reports')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', req.params.id);

    res.json({ message: 'Report email sent' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
