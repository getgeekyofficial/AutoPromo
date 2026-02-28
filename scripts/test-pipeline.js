#!/usr/bin/env node
/**
 * test-pipeline.js — End-to-end system test
 *
 * Tests the full pipeline:
 *   Create lead → Score → Outreach → Onboard client → Generate content → Approve → Schedule
 *
 * Usage: node scripts/test-pipeline.js
 *
 * Requires a running API server and valid .env configuration.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
const jwt = require('jsonwebtoken');

// Generate an owner token for testing
const token = jwt.sign(
  { role: 'owner', email: process.env.OWNER_EMAIL || 'owner@autopromo.ai' },
  process.env.JWT_SECRET || 'test-secret',
  { expiresIn: '1h' }
);

const headers = {
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',
};

let testLeadId;
let testClientId;
let testContentId;

async function request(method, path, body) {
  const options = { method, headers };
  if (body) options.body = JSON.stringify(body);

  const res = await fetch(`${API_URL}${path}`, options);
  const data = await res.json();

  if (!res.ok) {
    throw new Error(`${method} ${path} failed (${res.status}): ${JSON.stringify(data)}`);
  }

  return data;
}

async function step(name, fn) {
  process.stdout.write(`  ${name}... `);
  try {
    await fn();
    console.log('OK');
  } catch (err) {
    console.log(`FAILED: ${err.message}`);
    throw err;
  }
}

async function runTests() {
  console.log('\n=== AutoPromo Engine — End-to-End Test Pipeline ===\n');
  console.log(`API: ${API_URL}\n`);

  // 1. Health check
  await step('Health check', async () => {
    const data = await request('GET', '/api/health');
    if (data.status !== 'ok') throw new Error('Health check failed');
  });

  // 2. Create a lead
  await step('Create lead', async () => {
    const data = await request('POST', '/api/leads', {
      company: 'Test Pipeline Corp',
      contact_name: 'Pipeline Test',
      email: `pipeline-test-${Date.now()}@example.com`,
      industry: 'Technology',
      location: 'San Francisco, CA',
      source: 'test',
    });
    testLeadId = data.lead.id;
    if (!testLeadId) throw new Error('No lead ID returned');
  });

  // 3. Score the lead
  await step('Score lead', async () => {
    const data = await request('POST', `/api/leads/${testLeadId}/score`);
    if (!data.scoring) throw new Error('No scoring data returned');
    console.log(`(score: ${data.scoring.score})`);
  });

  // 4. Get lead details
  await step('Get lead details', async () => {
    const data = await request('GET', `/api/leads/${testLeadId}`);
    if (data.lead.score === null) throw new Error('Lead was not scored');
  });

  // 5. Create a client
  await step('Create client', async () => {
    const data = await request('POST', '/api/clients', {
      name: 'Pipeline Test Client',
      email: `client-test-${Date.now()}@example.com`,
      company: 'Test Pipeline Corp',
      tier: 'growth',
    });
    testClientId = data.client.id;
    if (!testClientId) throw new Error('No client ID returned');
  });

  // 6. Onboard the client
  await step('Onboard client', async () => {
    const data = await request('POST', `/api/clients/${testClientId}/onboard`, {
      onboardingData: {
        company_name: 'Test Pipeline Corp',
        industry: 'SaaS Technology',
        target_audience: 'B2B tech decision makers',
        tone: 'professional and insightful',
        platforms: ['linkedin', 'twitter'],
        goals: 'thought leadership and lead generation',
      },
      samplePosts: [
        'We just shipped our biggest update yet. Here\'s what changed.',
        'Hot take: most startups fail at content because they focus on volume over quality.',
      ],
    });
    if (!data.brandProfile) throw new Error('No brand profile returned');
  });

  // 7. Get client with brand profile
  await step('Get client details', async () => {
    const data = await request('GET', `/api/clients/${testClientId}`);
    if (!data.brandProfile) throw new Error('Brand profile not found');
  });

  // 8. Generate content
  await step('Generate content', async () => {
    const data = await request('POST', '/api/content/generate', {
      client_id: testClientId,
      content_type: 'post',
      platform: 'linkedin',
      topic: 'AI productivity tools for engineering teams',
      count: 1,
    });
    if (!data.content || data.content.length === 0) throw new Error('No content generated');
    testContentId = data.content[0].id;
    console.log(`(quality: ${data.content[0].quality_score}/10, status: ${data.content[0].status})`);
  });

  // 9. Get content
  await step('Get content item', async () => {
    const data = await request('GET', `/api/content/${testContentId}`);
    if (!data.content) throw new Error('Content not found');
  });

  // 10. Approve content
  await step('Approve content', async () => {
    const data = await request('POST', `/api/content/${testContentId}/approve`);
    if (!data.content) throw new Error('Approval failed');
    if (data.content.status !== 'approved') throw new Error(`Unexpected status: ${data.content.status}`);
  });

  // 11. List content for client
  await step('List client content', async () => {
    const data = await request('GET', `/api/content?client_id=${testClientId}`);
    if (!data.content || data.content.length === 0) throw new Error('No content found');
  });

  // 12. Revenue summary
  await step('Get revenue summary', async () => {
    const data = await request('GET', '/api/billing/revenue?period=month');
    if (data.summary === undefined) throw new Error('No summary returned');
  });

  // 13. List reports (should be empty for new client)
  await step('List reports', async () => {
    const data = await request('GET', `/api/reports?client_id=${testClientId}`);
    if (!Array.isArray(data.reports)) throw new Error('Reports not returned as array');
  });

  // 14. Cleanup — delete lead
  await step('Delete test lead', async () => {
    await request('DELETE', `/api/leads/${testLeadId}`);
  });

  // 15. Cleanup — churn test client
  await step('Churn test client', async () => {
    await request('DELETE', `/api/clients/${testClientId}`);
  });

  console.log('\n=== All tests passed! ===\n');
}

runTests().catch((err) => {
  console.error('\n=== Test pipeline failed ===');
  console.error(err.message);
  process.exit(1);
});
