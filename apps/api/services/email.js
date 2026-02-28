const nodemailer = require('nodemailer');
const { RETRY_CONFIG } = require('@autopromo/shared/constants');

const MAILCHIMP_API_KEY = process.env.MAILCHIMP_API_KEY;
const MAILCHIMP_DC = MAILCHIMP_API_KEY ? MAILCHIMP_API_KEY.split('-').pop() : '';

// SMTP transporter for direct email sending
const smtpTransporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: parseInt(process.env.SMTP_PORT || '587') === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

/**
 * Send a single email via SMTP.
 */
async function sendEmail({ to, subject, html, text, from }) {
  let lastError;
  for (let attempt = 0; attempt < RETRY_CONFIG.maxAttempts; attempt++) {
    try {
      const result = await smtpTransporter.sendMail({
        from: from || `AutoPromo <${process.env.SMTP_USER}>`,
        to,
        subject,
        html,
        text: text || html.replace(/<[^>]*>/g, ''),
      });
      console.log(`Email sent to ${to}: ${result.messageId}`);
      return result;
    } catch (err) {
      lastError = err;
      console.error(`SMTP attempt ${attempt + 1} failed:`, err.message);
      if (attempt < RETRY_CONFIG.maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, RETRY_CONFIG.delays[attempt]));
      }
    }
  }
  throw lastError;
}

/**
 * Send content approval notification to client.
 */
async function sendApprovalNotification({ clientEmail, clientName, contentCount, portalUrl }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Hi ${clientName},</h2>
      <p>Your content for the week is ready for review!</p>
      <p><strong>${contentCount} new piece${contentCount > 1 ? 's' : ''}</strong> of content ${contentCount > 1 ? 'are' : 'is'} waiting for your approval.</p>
      <div style="text-align: center; margin: 30px 0;">
        <a href="${portalUrl}/calendar"
           style="background: #2563eb; color: white; padding: 12px 30px; border-radius: 6px; text-decoration: none; font-weight: bold;">
          Review Content
        </a>
      </div>
      <p style="color: #666; font-size: 14px;">
        Content not reviewed within 48 hours will be auto-approved and scheduled.
      </p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
      <p style="color: #999; font-size: 12px;">AutoPromo Engine — AI-Powered Content</p>
    </div>
  `;

  return sendEmail({
    to: clientEmail,
    subject: `${contentCount} content piece${contentCount > 1 ? 's' : ''} ready for your review`,
    html,
  });
}

/**
 * Send auto-approval notification.
 */
async function sendAutoApprovalNotification({ clientEmail, clientName, contentCount }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Hi ${clientName},</h2>
      <p>Just a heads up — <strong>${contentCount} content piece${contentCount > 1 ? 's' : ''}</strong>
         ${contentCount > 1 ? 'were' : 'was'} auto-approved and scheduled after the 48-hour review window.</p>
      <p>You can still view and manage your scheduled content in the portal.</p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
      <p style="color: #999; font-size: 12px;">AutoPromo Engine — AI-Powered Content</p>
    </div>
  `;

  return sendEmail({
    to: clientEmail,
    subject: 'Your content has been auto-approved and scheduled',
    html,
  });
}

/**
 * Send monthly report email.
 */
async function sendReportEmail({ clientEmail, clientName, period, pdfUrl }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2 style="color: #1a1a1a;">Hi ${clientName},</h2>
      <p>Your <strong>${period}</strong> performance report is ready.</p>
      <div style="text-align: center; margin: 30px 0;">
        <a href="${pdfUrl}"
           style="background: #2563eb; color: white; padding: 12px 30px; border-radius: 6px; text-decoration: none; font-weight: bold;">
          View Report
        </a>
      </div>
      <p>Key highlights are included in the report. We'll continue optimizing your content strategy based on these results.</p>
      <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
      <p style="color: #999; font-size: 12px;">AutoPromo Engine — AI-Powered Content</p>
    </div>
  `;

  return sendEmail({
    to: clientEmail,
    subject: `Your ${period} Content Performance Report`,
    html,
  });
}

/**
 * Send outreach email (for lead sequences).
 */
async function sendOutreachEmail({ to, subject, body, from }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      ${body.split('\n').map((p) => `<p>${p}</p>`).join('')}
    </div>
  `;

  return sendEmail({ to, subject, html, from });
}

/**
 * Send upsell email to client.
 */
async function sendUpsellEmail({ clientEmail, subject, body }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      ${body.split('\n').map((p) => `<p>${p}</p>`).join('')}
    </div>
  `;

  return sendEmail({ to: clientEmail, subject, html });
}

// --- Mailchimp integration ---

/**
 * Make a Mailchimp API request.
 */
async function mailchimpRequest(path, options = {}) {
  const url = `https://${MAILCHIMP_DC}.api.mailchimp.com/3.0${path}`;

  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      Authorization: `apikey ${MAILCHIMP_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    throw new Error(`Mailchimp API ${response.status}: ${await response.text()}`);
  }

  return response.json();
}

/**
 * Add a subscriber to a Mailchimp list.
 */
async function addSubscriber({ listId, email, firstName, lastName, tags }) {
  return mailchimpRequest(`/lists/${listId}/members`, {
    method: 'POST',
    body: {
      email_address: email,
      status: 'subscribed',
      merge_fields: {
        FNAME: firstName || '',
        LNAME: lastName || '',
      },
      tags: tags || [],
    },
  });
}

/**
 * Get all Mailchimp lists.
 */
async function getLists() {
  return mailchimpRequest('/lists');
}

module.exports = {
  sendEmail,
  sendApprovalNotification,
  sendAutoApprovalNotification,
  sendReportEmail,
  sendOutreachEmail,
  sendUpsellEmail,
  addSubscriber,
  getLists,
};
