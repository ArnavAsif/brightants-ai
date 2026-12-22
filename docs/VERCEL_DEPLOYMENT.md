# BrightAnts AI Backend — Production Vercel Deployment Guide

This guide deploys `apps/api` (the Hono AI Gateway) to **Vercel** as a serverless backend so the BrightAnts AI Chrome Extension can use Gemini, OpenAI, and Anthropic cloud AI features **without running any server on your local computer**.

- **Offline visual editing & deterministic local AI commands** continue working 100% inside Chrome with zero network calls.
- **Local Development Bridge (`apps/local-bridge`) & MCP Server (`apps/mcp-server`)** remain completely independent on `127.0.0.1`.
- **Database-free mode supported:** `DATABASE_URL` and Supabase are **not required** for AI generation.

---

## 1. Prerequisites

1. Push this monorepo to a Git repository (GitHub, GitLab, or Bitbucket) — **ensure `.env.local` is never committed** (it is already in `.gitignore`).
2. Have at least one AI provider API key ready (`GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY`).
3. Find your Chrome Extension ID:
   - Open `chrome://extensions`
   - Enable **Developer mode**
   - Copy the 32-character **ID** shown under **BrightAnts AI — Universal Live Website Editor** (e.g. `abcdefghijklmnopqrstuvwxyzabcdef`).

---

## 2. Deploy via Vercel Dashboard (Recommended)

1. Go to [https://vercel.com/new](https://vercel.com/new) and import your repository.
2. Under **Configure Project**:
   - **Project Name**: e.g. `brightants-ai-api`
   - **Root Directory**: click **Edit** and select **`apps/api`**
   - **Framework Preset**: `Hono` (auto-detected via `apps/api/vercel.json`)
   - **Install Command**: `cd ../.. && pnpm install --frozen-lockfile` *(pre-configured in `apps/api/vercel.json`)*
   - **Build Command**: `cd ../.. && pnpm --filter @webmorph/api... build` *(pre-configured in `apps/api/vercel.json` — compiles all internal `@webmorph/*` workspace packages first)*
   - **Node.js Version**: `22.x` (in *Project Settings -> Build and Deployment -> Node.js Version*)
3. Open **Environment Variables** and add the variables from Section 4 below.
4. Click **Deploy**.

### Alternative: Deploy via Vercel CLI

From the repository root:

```bash
npx vercel login
npx vercel link --cwd apps/api
# Add environment variables (repeat for each required variable)
npx vercel env add GEMINI_API_KEY production --cwd apps/api
npx vercel env add BRIGHTANTS_API_TOKEN production --cwd apps/api
npx vercel env add REQUIRE_API_AUTH production --cwd apps/api
npx vercel env add ALLOWED_EXTENSION_IDS production --cwd apps/api
# Deploy to production
npx vercel --prod --cwd apps/api
```

---

## 3. Verify the Deployed Backend

Replace `https://your-api.vercel.app` with your Vercel deployment URL:

```bash
curl https://your-api.vercel.app/health
```

Expected response (`HTTP 200`):

```json
{
  "ok": true,
  "service": "brightants-ai-api",
  "version": "0.1.0",
  "runtime": "vercel-serverless",
  "databaseMode": "disabled",
  "cloudSyncEnabled": false,
  "authRequired": true,
  "rateLimitMode": "isolate",
  "defaultProvider": "gemini",
  "defaultModel": "gemini-3-flash-preview"
}
```

Verify authentication blocks unauthenticated requests (`HTTP 401`):

```bash
curl -i https://your-api.vercel.app/api/providers
```

Verify authenticated access (`HTTP 200`):

```bash
curl -H "Authorization: Bearer YOUR_BRIGHTANTS_API_TOKEN" https://your-api.vercel.app/api/providers
```

---

## 4. Environment Variables Reference

Configure these in **Vercel -> Project -> Settings -> Environment Variables** (Production & Preview):

### Required (at least one AI provider key)

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | Recommended | Google Gemini API key (sent server-side via `x-goog-api-key` header) |
| `OPENAI_API_KEY` | Optional | OpenAI API key (if using OpenAI models) |
| `ANTHROPIC_API_KEY` | Optional | Anthropic API key (if using Claude models) |
| `DEFAULT_AI_PROVIDER` | Optional | Default provider (`gemini`, `openai`, or `anthropic`; defaults to `gemini`) |
| `DEFAULT_GEMINI_MODEL` | Optional | Default/fallback Gemini model (defaults to `gemini-3-flash-preview`) |

### Security, Auth & CORS (Strongly Recommended for Production)

| Variable | Recommended Value | Description |
| --- | --- | --- |
| `BRIGHTANTS_API_TOKEN` | Random 64-char hex | Shared Bearer token verified with constant-time comparison. Generate via `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `REQUIRE_API_AUTH` | `true` | Fails closed (`HTTP 503`) if `BRIGHTANTS_API_TOKEN` is missing |
| `ALLOWED_EXTENSION_IDS` | `<your-32-char-id>` | Comma-separated Chrome Extension IDs allowed by CORS (e.g. `abcdefghijklmnopabcdefghijklmnop`) |
| `ALLOWED_ORIGINS` | Optional | Comma-separated exact HTTPS origins if you also deploy `apps/dashboard` (e.g. `https://dashboard.brightants.ai`) |
| `RATE_LIMIT_PER_MINUTE` | `60` | Per-IP/token requests per 60-second window |
| `AI_TIMEOUT_MS` | `45000` | Upstream AI timeout in ms (capped at `55000` within Vercel's `60s` `maxDuration`) |

### Optional: Distributed Rate Limiting Across Serverless Isolates

Without Redis, the backend uses a bounded per-isolate limiter. For strict global rate limiting across concurrent Vercel serverless instances, connect a free **Upstash Redis** database from the Vercel Marketplace and set:

| Variable | Description |
| --- | --- |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST token |

### Optional: Cloud Project Synchronization (Supabase)

Leave these unset (or set `CLOUD_SYNC_ENABLED=false`) to run **without any database or `DATABASE_URL`**. To enable cloud project/revision sync:

| Variable | Description |
| --- | --- |
| `CLOUD_SYNC_ENABLED` | Set to `false` to explicitly disable cloud sync |
| `SUPABASE_URL` | Your Supabase project URL (`https://<ref>.supabase.co`) |
| `SUPABASE_PUBLISHABLE_KEY` | Your Supabase publishable key (or `SUPABASE_SERVICE_ROLE_KEY` server-only) |

---

## 5. Connect the Chrome Extension to Your Vercel URL

1. Reload the **BrightAnts AI** extension in `chrome://extensions`.
2. Open the **BrightAnts AI** Side Panel on any website and click the **Diag** tab.
3. Under **Privacy & AI Gateway**:
   - Set **AI Gateway URL** to your deployed Vercel HTTPS URL (e.g. `https://brightants-ai-api.vercel.app`).
   - If you configured `BRIGHTANTS_API_TOKEN` on Vercel, paste that token into **Gateway Auth Token**.
   - Click **Test Connection** — you should see `Connected (vercel-serverless, DB: ...) · Providers: gemini`.
4. Both the Gateway URL and optional Bearer Token are saved in `chrome.storage.local` and **persist across Chrome restarts** (never bundled into extension source code).

> **Optional Build-Time Default URL:** If you build a private extension bundle and want your Vercel URL pre-filled as the default for new installs, set `VITE_DEFAULT_AI_GATEWAY_URL=https://your-api.vercel.app` before running `pnpm build`. Never put `BRIGHTANTS_API_TOKEN` or AI provider keys in any `VITE_*` variable.
