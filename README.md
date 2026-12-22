# BrightAnts AI

**Edit any website. Visually. Intelligently. Instantly.**

BrightAnts AI is a production-grade AI-powered Chrome Extension and developer toolchain that lets developers, designers, agencies, freelancers, and clients visually edit live websites directly in Google Chrome, apply natural-language AI design changes, manage client revisions, export framework-ready code, and safely synchronize approved changes back to local source code or AI coding agents via MCP.

## Quick Start

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm test:compatibility
pnpm test:security
pnpm test:performance
pnpm test:e2e
pnpm package:extension
```

## Workspace Layout

- `apps/extension` — WXT Chrome Manifest V3 Extension (Side Panel + isolated Shadow DOM overlays + Service Worker)
- `apps/api` — Hono AI Gateway (OpenAI, Anthropic, Gemini, OpenAI-compatible, local Ollama) + Drizzle/PostgreSQL backend
- `apps/dashboard` — Project & Client Revision Management Dashboard
- `apps/local-bridge` — Secure localhost bridge for source mapping, diff previews, patch application & rollback
- `apps/mcp-server` — MCP server exposing 29 typed tools for Codex, Claude Code, Gemini CLI & VS Code
- `packages/*` — 19 modular core engines and shared UI/schema packages
- `fixtures/` & `tests/` — Universal Website Compatibility Test Laboratory and automated test suites

See [ARCHITECTURE.md](./ARCHITECTURE.md), [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md), and [docs/](./docs/) for detailed guides.
