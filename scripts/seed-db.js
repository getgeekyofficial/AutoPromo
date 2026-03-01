#!/usr/bin/env node
/**
 * seed-db.js — Creates all Supabase tables and inserts seed data.
 * Usage: node scripts/seed-db.js
 *
 * Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('Error: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in .env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const TABLE_SQL = `
-- CLIENTS
CREATE TABLE IF NOT EXISTS clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  company TEXT,
  tier TEXT CHECK (tier IN ('starter','growth','scale','enterprise')),
  status TEXT DEFAULT 'active' CHECK (status IN ('active','paused','churned')),
  mrr DECIMAL(10,2),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  notion_page_id TEXT,
  calendly_event_id TEXT,
  onboarded_at TIMESTAMPTZ,
  next_report_date DATE
);

-- BRAND PROFILES
CREATE TABLE IF NOT EXISTS brand_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID UNIQUE REFERENCES clients(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  brand_name TEXT,
  industry TEXT,
  tone TEXT,
  audience TEXT,
  content_pillars TEXT[],
  never_use TEXT[],
  always_use TEXT[],
  competitors TEXT[],
  sample_posts TEXT[],
  cta_style TEXT,
  language TEXT DEFAULT 'english',
  posting_platforms TEXT[],
  monthly_volume INTEGER DEFAULT 30,
  voice_json JSONB
);

-- CONTENT ITEMS
CREATE TABLE IF NOT EXISTS content_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  client_id UUID REFERENCES clients(id) ON DELETE CASCADE,
  type TEXT,
  platform TEXT,
  body TEXT,
  hook TEXT,
  hashtags TEXT[],
  cta TEXT,
  image_prompt TEXT,
  image_url TEXT,
  video_url TEXT,
  status TEXT DEFAULT 'pending_approval' CHECK (status IN ('pending_approval','approved','rejected','edit_requested','auto_approved','scheduled','published','escalated')),
  quality_score INTEGER,
  quality_reason TEXT,
  client_feedback TEXT,
  scheduled_for TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  buffer_post_id TEXT,
  generation_attempts INTEGER DEFAULT 1
);

-- LEADS
CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  company TEXT,
  contact_name TEXT,
  email TEXT,
  linkedin_url TEXT,
  industry TEXT,
  location TEXT,
  score INTEGER,
  score_reason TEXT,
  recommended_service TEXT,
  stage TEXT DEFAULT 'new' CHECK (stage IN ('new','outreach_sent','replied','call_booked','proposal_sent','converted','lost')),
  outreach_sequence_step INTEGER DEFAULT 0,
  last_outreach_at TIMESTAMPTZ,
  calendly_event_id TEXT,
  source TEXT
);

-- REVENUE
CREATE TABLE IF NOT EXISTS revenue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE DEFAULT CURRENT_DATE,
  client_id UUID REFERENCES clients(id),
  type TEXT CHECK (type IN ('subscription','one_time','upsell')),
  amount_usd DECIMAL(10,2),
  stripe_payment_id TEXT,
  service_tier TEXT
);

-- COSTS
CREATE TABLE IF NOT EXISTS costs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE DEFAULT CURRENT_DATE,
  category TEXT,
  client_id UUID REFERENCES clients(id),
  amount_usd DECIMAL(10,4),
  units TEXT,
  unit_count INTEGER,
  notes TEXT
);

-- METRICS
CREATE TABLE IF NOT EXISTS metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE,
  client_id UUID REFERENCES clients(id),
  platform TEXT,
  content_item_id UUID REFERENCES content_items(id),
  reach INTEGER DEFAULT 0,
  impressions INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  follower_delta INTEGER DEFAULT 0
);

-- REPORTS
CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  client_id UUID REFERENCES clients(id),
  period TEXT,
  narrative TEXT,
  pdf_url TEXT,
  sent_at TIMESTAMPTZ
);
`;

async function createTables() {
  console.log('Creating tables via Supabase RPC...');

  // Execute each CREATE TABLE statement individually via rpc
  const statements = TABLE_SQL
    .split(';')
    .map(s => s.trim())
    .filter(s => s.length > 0 && s.startsWith('CREATE'));

  for (const sql of statements) {
    const { error } = await supabase.rpc('exec_sql', { query: sql + ';' }).catch(() => ({}));
    if (error) {
      // If rpc doesn't exist, try direct REST — tables may need to be created via Supabase Dashboard SQL editor
      console.warn(`Note: RPC exec_sql not available. Please run the SQL below in Supabase Dashboard SQL Editor.`);
      console.log('\n--- Copy this SQL into Supabase Dashboard > SQL Editor ---\n');
      console.log(TABLE_SQL);
      console.log('\n--- End SQL ---\n');
      break;
    }
  }
}

async function seedData() {
  console.log('Inserting seed data...');

  // Seed test client
  const { data: client, error: clientError } = await supabase
    .from('clients')
    .upsert({
      name: 'Test Client',
      email: 'test@example.com',
      company: 'Test Corp',
      tier: 'growth',
      status: 'active',
      mrr: 497.00,
      onboarded_at: new Date().toISOString(),
      next_report_date: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).toISOString().split('T')[0],
    }, { onConflict: 'email' })
    .select()
    .single();

  if (clientError) {
    console.error('Error creating test client:', clientError.message);
    console.log('Make sure tables exist. Run the SQL from above in Supabase Dashboard first.');
    return;
  }

  console.log('  Created test client:', client.id);

  // Seed brand profile
  const { error: brandError } = await supabase
    .from('brand_profiles')
    .upsert({
      client_id: client.id,
      brand_name: 'Test Corp',
      industry: 'SaaS / Technology',
      tone: 'professional yet approachable, thought-leadership focused',
      audience: 'B2B decision-makers, CTOs, and engineering managers at mid-market companies',
      content_pillars: ['engineering culture', 'developer productivity', 'tech leadership', 'product updates'],
      never_use: ['jargon-heavy language', 'clickbait', 'emojis in headlines'],
      always_use: ['data-driven insights', 'actionable takeaways', 'clear CTAs'],
      competitors: ['Competitor A', 'Competitor B'],
      sample_posts: [
        'We reduced our deployment time by 80% with these 3 CI/CD optimizations.',
        'Hot take: Your engineering team doesn\'t need more developers. They need better tooling.'
      ],
      cta_style: 'soft CTA with value proposition',
      language: 'english',
      posting_platforms: ['linkedin', 'twitter', 'instagram'],
      monthly_volume: 60,
      voice_json: {
        formality: 0.7,
        humor: 0.3,
        technical_depth: 0.8,
        storytelling: 0.6,
        data_driven: 0.9,
      },
    }, { onConflict: 'client_id' });

  if (brandError) {
    console.error('Error creating brand profile:', brandError.message);
  } else {
    console.log('  Created brand profile for test client');
  }

  // Seed test content item
  const { error: contentError } = await supabase
    .from('content_items')
    .insert({
      client_id: client.id,
      type: 'post',
      platform: 'linkedin',
      body: 'We analyzed 500+ engineering teams and found that the top performers share one trait: they invest 20% of sprint capacity in developer tooling.\n\nHere\'s what that looks like in practice:\n\n1. Automated code review workflows\n2. Self-service deployment pipelines\n3. Standardized dev environments\n\nThe ROI? 3x faster feature delivery within 6 months.\n\nWhat\'s your team\'s tooling investment ratio?',
      hook: 'We analyzed 500+ engineering teams and found one common trait.',
      hashtags: ['#EngineeringLeadership', '#DevOps', '#DeveloperProductivity', '#TechLeadership'],
      cta: 'What\'s your team\'s tooling investment ratio?',
      image_prompt: 'Clean infographic showing engineering team productivity metrics, modern SaaS style, blue and white color scheme',
      status: 'pending_approval',
      quality_score: 9,
      quality_reason: 'Strong data hook, actionable content, aligned with thought-leadership tone',
    });

  if (contentError) {
    console.error('Error creating test content:', contentError.message);
  } else {
    console.log('  Created test content item');
  }

  // Seed test lead
  const { error: leadError } = await supabase
    .from('leads')
    .insert({
      company: 'Acme Digital',
      contact_name: 'Sarah Johnson',
      email: 'sarah@acmedigital.com',
      linkedin_url: 'https://linkedin.com/in/sarahjohnson',
      industry: 'Digital Marketing',
      location: 'Austin, TX',
      score: 8,
      score_reason: 'Active social presence, growing company, content-heavy industry',
      recommended_service: 'growth',
      stage: 'new',
      source: 'apollo',
    });

  if (leadError) {
    console.error('Error creating test lead:', leadError.message);
  } else {
    console.log('  Created test lead');
  }

  console.log('\nSeed data complete!');
}

async function main() {
  console.log('AutoPromo Engine — Database Setup\n');
  await createTables();
  await seedData();
  console.log('\nDone. Your database is ready.');
}

main().catch(console.error);
