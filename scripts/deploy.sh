#!/usr/bin/env bash
set -euo pipefail

# AutoPromo Engine — One-Command Deploy
# Deploys API to Railway, Dashboard and Portal to Vercel
#
# Prerequisites:
#   - railway CLI installed (npm i -g @railway/cli)
#   - vercel CLI installed (npm i -g vercel)
#   - Logged in to both: `railway login` and `vercel login`
#   - .env file configured with all required variables

echo "========================================="
echo "  AutoPromo Engine — Deploy"
echo "========================================="

# Verify tools
command -v railway >/dev/null 2>&1 || { echo "Error: railway CLI not installed. Run: npm i -g @railway/cli"; exit 1; }
command -v vercel >/dev/null 2>&1 || { echo "Error: vercel CLI not installed. Run: npm i -g vercel"; exit 1; }

# --- 1. Deploy API to Railway ---
echo ""
echo "[1/3] Deploying API to Railway..."
cd "$(dirname "$0")/../apps/api"
railway up --detach 2>&1 || echo "  Note: If this is the first deploy, run 'railway init' in apps/api first."
echo "  API deployment initiated."

# --- 2. Deploy Dashboard to Vercel ---
echo ""
echo "[2/3] Deploying Dashboard to Vercel..."
cd "$(dirname "$0")/../apps/dashboard"
vercel --prod --yes 2>&1 || echo "  Note: If this is the first deploy, run 'vercel' in apps/dashboard first."
echo "  Dashboard deployment initiated."

# --- 3. Deploy Portal to Vercel ---
echo ""
echo "[3/3] Deploying Portal to Vercel..."
cd "$(dirname "$0")/../apps/portal"
vercel --prod --yes 2>&1 || echo "  Note: If this is the first deploy, run 'vercel' in apps/portal first."
echo "  Portal deployment initiated."

echo ""
echo "========================================="
echo "  Deployment Complete!"
echo "========================================="
echo ""
echo "Next steps:"
echo "  1. Verify API health: curl https://your-api.railway.app/api/health"
echo "  2. Check dashboard: https://your-dashboard.vercel.app"
echo "  3. Check portal: https://your-portal.vercel.app"
echo "  4. Run seed script if first deploy: node scripts/seed-db.js"
echo "  5. Run test pipeline: node scripts/test-pipeline.js"
echo ""
