# BrightAnts AI — Installation & Local Development Guide

## Prerequisites

- **Node.js** `>= 20.0.0`
- **pnpm** `>= 9.0.0` (workspace pinned to `pnpm@12.30.1`)
- **Google Chrome** (Manifest V3 & Chrome Side Panel API support)

## 1. Install & Build

```bash
pnpm install
pnpm build
```

## 2. Load the Extension in Google Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select `apps/extension/.output/chrome-mv3`.
5. Pin **BrightAnts AI** to your toolbar and click its icon on any `http(s)://` webpage to open the Side Panel.

## 3. Optional Backend AI Gateway (`apps/api`)

Configure provider keys strictly in server environment variables (never inside the extension bundle):

```bash
# Choose one or more providers
export OPENAI_API_KEY="sk-..."
export ANTHROPIC_API_KEY="sk-ant-..."
export GEMINI_API_KEY="AIza..."
export OPENAI_COMPAT_BASE_URL="https://your-endpoint/v1"
export OPENAI_COMPAT_API_KEY="..."
export OLLAMA_BASE_URL="http://127.0.0.1:11434"

# Optional API auth & Postgres/Supabase persistence
export WEBMORPH_API_TOKEN="your-secret-bearer-token"
export DATABASE_URL="postgres://user:pass@host:5432/webmorph"

pnpm --filter @webmorph/api dev
```

## 4. Optional Local Development Bridge (`apps/local-bridge`)

```bash
export WEBMORPH_ALLOWED_ROOTS="/path/to/your/nextjs-project"
pnpm --filter @webmorph/local-bridge dev
```

Copy the printed one-time pairing secret into the BrightAnts AI Extension **Diagnostics -> Local Bridge** panel or MCP client configuration.

## 5. Production Extension Release Package

```bash
pnpm build
pnpm package:extension
```

The production ZIP is emitted to `release/brightants-ai-chrome-mv3-v<version>.zip`.
