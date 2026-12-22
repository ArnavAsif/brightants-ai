# BrightAnts AI

**Edit any website. Visually. Intelligently. Instantly.**

**Current Version**: `0.4.0`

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

## Versions

Every update gets its own version. The panel shows the running version under its name, so if that number differs from the one above, run `pnpm build` and press Reload on `chrome://extensions`. The deployed API reports its version at `/health`.

```bash
pnpm bump "What changed"          # small fix: 0.2.0 -> 0.2.1
pnpm bump minor "New feature"     # new feature: 0.2.1 -> 0.3.0
```

This updates every version number and adds a row here and in [CHANGELOG.md](./CHANGELOG.md).

| Version | Date | What changed |
| --- | --- | --- |
| 0.4.0 | 2026-12-22 | New change report: before and after pictures with a list of what is different now, ready to save as a PDF; Redo works again after undoing an AI edit that was not applied yet, and after undoing text while typing |
| 0.3.0 | 2026-12-22 | New colorful design in light and dark, with cards, colored icons and Style/Layout/Content/Advanced tabs; Close button on the panel; the toolbar icon also opens and closes a docked panel; New Animate tab, hide and lock buttons, step values with arrow keys, edit all sides at once |
| 0.2.1 | 2026-12-22 | AI suggestions in the English panel are all in English |
| 0.2.0 | 2026-12-22 | AI edits are more polished, stack on each other and undo cleanly; Redesigned panel with icon menu, new colors and light/dark themes; Change images by upload, URL or AI generation; Panel can sit in the side panel, a separate window, or docked left, right, top or bottom; Device preview really resizes the page; Panel shows the running version |
| 0.1.0 | 2026-12-21 | First version |

## Workspace Layout

- `apps/extension` — WXT Chrome Manifest V3 Extension (Side Panel + isolated Shadow DOM overlays + Service Worker)
- `apps/api` — Hono AI Gateway (OpenAI, Anthropic, Gemini, OpenAI-compatible, local Ollama) + Drizzle/PostgreSQL backend
- `apps/dashboard` — Project & Client Revision Management Dashboard
- `apps/local-bridge` — Secure localhost bridge for source mapping, diff previews, patch application & rollback
- `apps/mcp-server` — MCP server exposing 29 typed tools for Codex, Claude Code, Gemini CLI & VS Code
- `packages/*` — 19 modular core engines and shared UI/schema packages
- `fixtures/` & `tests/` — Universal Website Compatibility Test Laboratory and automated test suites

See [ARCHITECTURE.md](./ARCHITECTURE.md), [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md), and [docs/](./docs/) for detailed guides.
