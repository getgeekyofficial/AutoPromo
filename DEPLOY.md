# AutoPromo Engine — Deployment Guide

## Architecture (3 Vercel Projects)

| App | Type | Root Dir | URL Example |
|-----|------|----------|-------------|
| **API** | Express (serverless) | `apps/api` | `autopromo-api.vercel.app` |
| **Dashboard** | Next.js | `apps/dashboard` | `autopromo-dashboard.vercel.app` |
| **Portal** | Next.js | `apps/portal` | `autopromo-portal.vercel.app` |

---

## Step 1: Create Supabase Project

1. Go to [supabase.com](https://supabase.com) and create a new project
2. Choose a region close to you (e.g., `us-east-1`)
3. Set a strong database password — save it somewhere safe
4. Wait for the project to finish provisioning (~2 minutes)

### Run the Database Schema

Go to **SQL Editor** in your Supabase dashboard and paste this entire block:

```sql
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
```

Click **Run** to create all tables.

### Get Your Supabase Keys

Go to **Settings > API** in Supabase and copy:
- **Project URL** → `SUPABASE_URL`
- **anon public key** → `SUPABASE_ANON_KEY`
- **service_role secret** → `SUPABASE_SERVICE_ROLE_KEY`

---

## Step 2: Deploy API to Vercel

1. Go to [vercel.com](https://vercel.com) → **Add New Project**
2. Import your GitHub repo
3. Configure:
   - **Root Directory**: `apps/api`
   - **Framework Preset**: Other
   - **Build Command**: (leave empty)
   - **Output Directory**: (leave empty)

4. Add these **Environment Variables**:

| Variable | Value |
|----------|-------|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_ANON_KEY` | Your Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase service role key |
| `ANTHROPIC_API_KEY` | Your Anthropic API key |
| `CLAUDE_MODEL` | `claude-opus-4-6` |
| `JWT_SECRET` | Generate a random 32+ char string |
| `CRON_SECRET` | Generate a random string (protects cron endpoints) |
| `OWNER_EMAIL` | Your email address |
| `NODE_ENV` | `production` |

> Optional (add later): `STRIPE_SECRET_KEY`, `BUFFER_ACCESS_TOKEN`, `REPLICATE_API_TOKEN`, etc.

5. Click **Deploy**
6. Note the URL (e.g., `autopromo-api-xxxx.vercel.app`)

---

## Step 3: Deploy Dashboard to Vercel

1. **Add New Project** → same repo
2. Configure:
   - **Root Directory**: `apps/dashboard`
   - **Framework Preset**: Next.js

3. Add Environment Variables:

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_API_URL` | Your API URL from Step 2 (e.g., `https://autopromo-api-xxxx.vercel.app`) |
| `NEXT_PUBLIC_SUPABASE_URL` | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Your Supabase anon key |

4. Click **Deploy**

---

## Step 4: Deploy Portal to Vercel

1. **Add New Project** → same repo
2. Configure:
   - **Root Directory**: `apps/portal`
   - **Framework Preset**: Next.js

3. Add Environment Variables:

| Variable | Value |
|----------|-------|
| `NEXT_PUBLIC_API_URL` | Your API URL from Step 2 |
| `NEXT_PUBLIC_PORTAL_URL` | This portal's URL (update after first deploy) |
| `NEXT_PUBLIC_SUPABASE_URL` | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Your Supabase anon key |

4. Click **Deploy**

---

## Step 5: Update Cross-References

After all 3 are deployed, go back to the **API project** environment variables and add:
- `NEXT_PUBLIC_PORTAL_URL` = your Portal URL

---

## Step 6: Seed Test Data

After all 3 are deployed and connected to Supabase, go to:
```
https://YOUR-API-URL/api/health
```
You should see `{ "status": "ok", ... }`.

Then run the seed script locally with your Supabase credentials in `.env`:
```bash
node scripts/seed-db.js
```

---

## Cron Jobs

Vercel Cron is configured in `apps/api/vercel.json` to run:
- **Content generation**: Daily at 08:30 UTC
- **Nightly maintenance**: Daily at 23:00 UTC
- **Upsell checks**: Weekly on Sundays at 10:00 UTC
- **Monthly reports**: End of month at 20:00 UTC
- **Lead outreach**: Daily at 09:00 UTC

> Note: Vercel Cron on the free plan (Hobby) supports 2 cron jobs max with daily frequency. The Pro plan ($20/mo) supports unlimited. For the free plan, keep `content-generation` and `nightly-maintenance` and trigger others manually.

---

## Verify Everything Works

1. **API Health**: `GET /api/health` → should return `{ status: "ok" }`
2. **Dashboard**: Open dashboard URL → should load the owner dashboard
3. **Portal**: Open portal URL → should load the client portal
4. **Generate Token** (for testing): Use the API's JWT_SECRET to create a test token, or use the Supabase auth flow
