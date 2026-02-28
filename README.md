# AutoPromo Engine

AI-powered content and promotion business platform. Runs a hybrid agency + SaaS model with autonomous content generation, quality review, client approval workflows, and automated publishing.

## Architecture

```
autopromo-engine/
├── apps/
│   ├── api/          # Express backend (Railway)
│   ├── dashboard/    # Owner dashboard — Next.js (Vercel)
│   └── portal/       # Client portal — Next.js (Vercel)
├── packages/
│   ├── shared/       # Prompts, DB client, constants
│   └── video/        # Remotion video generation
├── workflows/
│   ├── make/         # Make.com scenario configs
│   └── n8n/          # n8n workflow configs
└── scripts/          # Seed, test, deploy scripts
```

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | Node.js + Express |
| Database | Supabase (PostgreSQL) |
| Frontend | Next.js 14 + Tailwind CSS |
| AI | Anthropic Claude API |
| Payments | Stripe |
| Scheduling | Buffer API |
| Voice | ElevenLabs |
| Images | Replicate (SDXL) |
| Video | Remotion |
| Storage | Cloudflare R2 |
| Email | Mailchimp + SMTP |
| CRM | Notion API |
| Leads | Apollo.io + Serper |
| Automation | Make.com + n8n |
| Hosting | Railway (API) + Vercel (frontends) |

## Pricing Tiers

| Tier | Price | Social Posts | Blogs | Emails | Videos | Ads | PR |
|------|-------|-------------|-------|--------|--------|-----|-----|
| Starter | $97/mo | 30 | - | - | - | - | - |
| Growth | $497/mo | 60 | 4 | 4 | - | - | - |
| Scale | $1,497/mo | 90 | 8 | 8 | 4 | 10 | 2 |
| Enterprise | Custom | 150 | 12 | 12 | 8 | 20 | 4 |

## Quick Start

### 1. Clone and install

```bash
git clone <repo-url> autopromo-engine
cd autopromo-engine
npm install
cd apps/api && npm install && cd ../..
cd apps/dashboard && npm install && cd ../..
cd apps/portal && npm install && cd ../..
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env with your API keys and configuration
```

Required services to set up:
- **Supabase**: Create project at supabase.com, get URL and keys
- **Stripe**: Create account, set up products/prices for each tier, get webhook secret
- **Anthropic**: Get API key from console.anthropic.com
- **Buffer**: Connect social accounts, get access token
- **Cloudflare R2**: Create bucket, get access credentials

### 3. Set up database

Run the SQL from `scripts/seed-db.js` in your Supabase Dashboard SQL Editor, then:

```bash
node scripts/seed-db.js
```

This creates all tables and inserts test data (a sample client, brand profile, content item, and lead).

### 4. Start development servers

Terminal 1 — API:
```bash
cd apps/api && npm run dev
```

Terminal 2 — Dashboard:
```bash
cd apps/dashboard && npm run dev
```

Terminal 3 — Portal:
```bash
cd apps/portal && npm run dev
```

- API: http://localhost:3000
- Dashboard: http://localhost:3001
- Portal: http://localhost:3002

### 5. Run end-to-end test

```bash
node scripts/test-pipeline.js
```

Tests the full pipeline: create lead, score, outreach, onboard client, generate content, approve, and verify scheduling.

### 6. Deploy to production

```bash
bash scripts/deploy.sh
```

Deploys API to Railway, Dashboard and Portal to Vercel.

**First-time setup:**
- Run `railway init` in `apps/api`
- Run `vercel` in `apps/dashboard` and `apps/portal`
- Configure environment variables in Railway and Vercel dashboards

## API Endpoints

### Clients
- `GET /api/clients` — List all clients
- `GET /api/clients/:id` — Get client with brand profile
- `POST /api/clients` — Create client
- `PUT /api/clients/:id` — Update client
- `DELETE /api/clients/:id` — Churn client
- `POST /api/clients/:id/onboard` — Run onboarding pipeline

### Content
- `GET /api/content` — List content (filter by client, status, platform)
- `GET /api/content/:id` — Get single item
- `POST /api/content/generate` — Generate content for client
- `POST /api/content/:id/approve` — Approve and schedule
- `POST /api/content/:id/reject` — Reject
- `POST /api/content/:id/request-edit` — Request revision with feedback
- `POST /api/content/:id/generate-image` — Generate image for content

### Leads
- `GET /api/leads` — List leads (filter by stage, score)
- `POST /api/leads` — Create lead
- `POST /api/leads/:id/score` — AI-score lead
- `POST /api/leads/:id/outreach` — Send next outreach email
- `POST /api/leads/import/apollo` — Import leads from Apollo.io

### Billing
- `POST /api/billing/checkout` — Create Stripe checkout session
- `POST /api/billing/portal` — Get Stripe billing portal URL
- `POST /api/billing/upgrade` — Upgrade subscription tier
- `POST /api/billing/cancel` — Cancel subscription
- `GET /api/billing/revenue` — Revenue summary with MRR/ARR

### Reports
- `GET /api/reports` — List reports
- `POST /api/reports/generate` — Generate monthly report
- `POST /api/reports/:id/send` — Re-send report email

### Webhooks
- `POST /api/webhooks/stripe` — Stripe events
- `POST /api/webhooks/make` — Make.com automations
- `POST /api/webhooks/calendly` — Calendly booking events
- `POST /api/webhooks/buffer` — Buffer publishing events

## Automated Schedules (Cron Jobs)

| Schedule | Task |
|----------|------|
| Daily 08:30 UTC | Content generation pipeline — generates, reviews, queues for approval |
| Daily 23:00 UTC | Metrics pull, auto-approve timeout (48h), maintenance |
| Weekly Sunday 10:00 UTC | Upsell opportunity checks |
| Monthly last day 20:00 UTC | Monthly report generation and delivery |
| Daily 09:00 UTC | Lead outreach sequence automation |

## Quality Gate

All AI-generated content passes through a quality review:
- **Score 8+**: Queued for client approval
- **Score 6-7**: Escalated to owner dashboard
- **Score < 6**: Auto-regenerated (max 3 attempts), then escalated

Content not reviewed by clients within 48 hours is auto-approved and scheduled.

## Lead Outreach Sequence

Automated 5-email sequence over 18 days:
1. Day 0 — Cold outreach
2. Day 3 — Value-first follow-up
3. Day 7 — Social proof
4. Day 12 — Urgency
5. Day 18 — Professional breakup

Sequence pauses automatically when a lead replies.
