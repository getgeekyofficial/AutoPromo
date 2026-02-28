const puppeteer = require('puppeteer');
const { supabaseAdmin } = require('@autopromo/shared/db');
const storageService = require('./storage');
const claudeService = require('./claude');
const emailService = require('./email');

/**
 * Generate a monthly performance report for a client.
 * @param {Object} params
 * @param {string} params.clientId - Client UUID
 * @param {string} params.period - e.g. "January 2026"
 * @returns {Object} { reportId, pdfUrl, narrative }
 */
async function generateMonthlyReport({ clientId, period }) {
  if (!supabaseAdmin) throw new Error('supabaseAdmin required for reports');

  // 1. Get client info
  const { data: client } = await supabaseAdmin
    .from('clients')
    .select('*')
    .eq('id', clientId)
    .single();

  if (!client) throw new Error(`Client not found: ${clientId}`);

  // 2. Get brand profile
  const { data: brandProfile } = await supabaseAdmin
    .from('brand_profiles')
    .select('*')
    .eq('client_id', clientId)
    .single();

  // 3. Pull metrics for the period
  const [year, monthName] = [
    period.split(' ')[1] || new Date().getFullYear(),
    period.split(' ')[0],
  ];
  const months = ['January','February','March','April','May','June',
                  'July','August','September','October','November','December'];
  const monthIndex = months.indexOf(monthName);
  const startDate = `${year}-${String(monthIndex + 1).padStart(2, '0')}-01`;
  const endDate = monthIndex === 11
    ? `${parseInt(year) + 1}-01-01`
    : `${year}-${String(monthIndex + 2).padStart(2, '0')}-01`;

  const { data: metrics } = await supabaseAdmin
    .from('metrics')
    .select('*')
    .eq('client_id', clientId)
    .gte('date', startDate)
    .lt('date', endDate);

  // 4. Aggregate metrics
  const aggregated = {
    total_reach: 0,
    total_impressions: 0,
    total_clicks: 0,
    total_likes: 0,
    total_comments: 0,
    total_shares: 0,
    total_follower_delta: 0,
    by_platform: {},
  };

  for (const m of (metrics || [])) {
    aggregated.total_reach += m.reach || 0;
    aggregated.total_impressions += m.impressions || 0;
    aggregated.total_clicks += m.clicks || 0;
    aggregated.total_likes += m.likes || 0;
    aggregated.total_comments += m.comments || 0;
    aggregated.total_shares += m.shares || 0;
    aggregated.total_follower_delta += m.follower_delta || 0;

    if (m.platform) {
      if (!aggregated.by_platform[m.platform]) {
        aggregated.by_platform[m.platform] = { reach: 0, impressions: 0, clicks: 0, likes: 0, comments: 0, shares: 0 };
      }
      const p = aggregated.by_platform[m.platform];
      p.reach += m.reach || 0;
      p.impressions += m.impressions || 0;
      p.clicks += m.clicks || 0;
      p.likes += m.likes || 0;
      p.comments += m.comments || 0;
      p.shares += m.shares || 0;
    }
  }

  // 5. Get top performing content
  const { data: topContent } = await supabaseAdmin
    .from('content_items')
    .select('*')
    .eq('client_id', clientId)
    .in('status', ['published', 'scheduled', 'approved', 'auto_approved'])
    .gte('created_at', startDate)
    .lt('created_at', endDate)
    .order('quality_score', { ascending: false })
    .limit(5);

  const topPosts = (topContent || []).map((c) => ({
    platform: c.platform,
    hook: c.hook,
    quality_score: c.quality_score,
    type: c.type,
  }));

  // 6. Generate narrative via Claude
  const narrative = await claudeService.generateReportNarrative({
    brandProfile: brandProfile || { brand_name: client.company || client.name },
    period,
    metrics: aggregated,
    topPosts,
  });

  // 7. Generate PDF
  const pdfBuffer = await generateReportPDF({
    clientName: client.name,
    company: client.company,
    period,
    metrics: aggregated,
    topPosts,
    narrative,
  });

  // 8. Upload to R2
  const key = `reports/${clientId}/${period.replace(/\s/g, '-').toLowerCase()}.pdf`;
  const pdfUrl = await storageService.upload({
    key,
    body: pdfBuffer,
    contentType: 'application/pdf',
  });

  // 9. Save to reports table
  const { data: report } = await supabaseAdmin
    .from('reports')
    .insert({
      client_id: clientId,
      period,
      narrative,
      pdf_url: pdfUrl,
    })
    .select()
    .single();

  // 10. Email to client
  try {
    await emailService.sendReportEmail({
      clientEmail: client.email,
      clientName: client.name,
      period,
      pdfUrl,
    });

    await supabaseAdmin
      .from('reports')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', report.id);
  } catch (err) {
    console.error(`Failed to email report to ${client.email}:`, err.message);
  }

  return { reportId: report.id, pdfUrl, narrative };
}

/**
 * Generate a PDF report from data using Puppeteer.
 */
async function generateReportPDF({ clientName, company, period, metrics, topPosts, narrative }) {
  const platformRows = Object.entries(metrics.by_platform || {})
    .map(
      ([platform, data]) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #eee; text-transform: capitalize;">${platform}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${data.reach.toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${data.impressions.toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${data.clicks.toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${data.likes.toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${data.comments.toLocaleString()}</td>
        <td style="padding: 8px; border-bottom: 1px solid #eee;">${data.shares.toLocaleString()}</td>
      </tr>`
    )
    .join('');

  const topPostsHtml = (topPosts || [])
    .map(
      (p) => `
      <div style="padding: 10px; border-left: 3px solid #2563eb; margin: 10px 0; background: #f8fafc;">
        <strong style="text-transform: capitalize;">${p.platform}</strong> (${p.type}) — Score: ${p.quality_score}/10<br/>
        <em>"${p.hook || 'N/A'}"</em>
      </div>`
    )
    .join('');

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: 'Helvetica Neue', Arial, sans-serif; color: #1a1a1a; padding: 40px; max-width: 800px; margin: 0 auto; }
        h1 { color: #2563eb; font-size: 28px; }
        h2 { color: #1e3a5f; margin-top: 30px; font-size: 20px; border-bottom: 2px solid #2563eb; padding-bottom: 5px; }
        table { width: 100%; border-collapse: collapse; margin: 15px 0; }
        th { background: #2563eb; color: white; padding: 10px; text-align: left; }
        .metric-card { display: inline-block; width: 30%; padding: 15px; margin: 5px; background: #f0f4ff; border-radius: 8px; text-align: center; }
        .metric-value { font-size: 24px; font-weight: bold; color: #2563eb; }
        .metric-label { font-size: 12px; color: #666; text-transform: uppercase; }
        .narrative { line-height: 1.6; color: #333; }
        .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #ddd; color: #999; font-size: 11px; text-align: center; }
      </style>
    </head>
    <body>
      <h1>Content Performance Report</h1>
      <p><strong>${company || clientName}</strong> — ${period}</p>

      <h2>Overview</h2>
      <div style="text-align: center;">
        <div class="metric-card">
          <div class="metric-value">${metrics.total_reach.toLocaleString()}</div>
          <div class="metric-label">Total Reach</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${metrics.total_impressions.toLocaleString()}</div>
          <div class="metric-label">Impressions</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${metrics.total_clicks.toLocaleString()}</div>
          <div class="metric-label">Clicks</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${metrics.total_likes.toLocaleString()}</div>
          <div class="metric-label">Likes</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${metrics.total_comments.toLocaleString()}</div>
          <div class="metric-label">Comments</div>
        </div>
        <div class="metric-card">
          <div class="metric-value">${metrics.total_follower_delta >= 0 ? '+' : ''}${metrics.total_follower_delta.toLocaleString()}</div>
          <div class="metric-label">Follower Growth</div>
        </div>
      </div>

      <h2>Platform Breakdown</h2>
      <table>
        <thead>
          <tr>
            <th>Platform</th><th>Reach</th><th>Impressions</th><th>Clicks</th><th>Likes</th><th>Comments</th><th>Shares</th>
          </tr>
        </thead>
        <tbody>
          ${platformRows || '<tr><td colspan="7" style="padding: 10px; text-align: center;">No platform data yet</td></tr>'}
        </tbody>
      </table>

      <h2>Top Performing Content</h2>
      ${topPostsHtml || '<p>No content data for this period yet.</p>'}

      <h2>Analysis &amp; Recommendations</h2>
      <div class="narrative">${(narrative || 'Report narrative will be generated once metrics data is available.').split('\n').map((p) => `<p>${p}</p>`).join('')}</div>

      <div class="footer">
        Generated by AutoPromo Engine — ${new Date().toLocaleDateString()}
      </div>
    </body>
    </html>
  `;

  const browser = await puppeteer.launch({
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({
      format: 'A4',
      margin: { top: '20mm', right: '20mm', bottom: '20mm', left: '20mm' },
      printBackground: true,
    });
    return Buffer.from(pdfBuffer);
  } finally {
    await browser.close();
  }
}

module.exports = {
  generateMonthlyReport,
  generateReportPDF,
};
