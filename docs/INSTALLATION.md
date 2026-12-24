# Tweako — Installation & Local Development Guide

## Prerequisites

- **Node.js** `>= 20.0.0`
- **pnpm** `>= 9.0.0` (workspace pinned to `pnpm@12.30.1`)
- **Google Chrome** 116 or newer

People who only use the extension need Chrome and nothing else; see [BETA_TESTING_GUIDE.md](./BETA_TESTING_GUIDE.md).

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
5. Pin **Tweako** to your toolbar and click its icon on any `http(s)://` webpage to open the panel on the right. From there it can move to the left, under the page or a separate window.
6. For AI, connect your own key in Settings: [AI_PROVIDER_SETUP.md](./AI_PROVIDER_SETUP.md). No server is needed.

## 3. Optional Backend AI Gateway (`apps/api`)

The extension has not used this since 0.5.0. It remains for the dashboard and for your own tools.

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

Copy the printed one-time pairing secret into your MCP client configuration. The extension does not connect to the bridge.

## 5. Production Extension Release Package

```bash
pnpm build
pnpm package:extension
```

The production ZIP is emitted to `release/tweako-v<version>-unlisted-beta.zip`.
