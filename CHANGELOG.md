# Changelog

All notable changes to BrightAnts AI are documented in this file.

## [0.4.0] - 2026-12-22

- New change report: before and after pictures with a list of what is different now, ready to save as a PDF
- Redo works again after undoing an AI edit that was not applied yet, and after undoing text while typing

## [0.3.0] - 2026-12-22

- New colorful design in light and dark, with cards, colored icons and Style/Layout/Content/Advanced tabs
- Close button on the panel; the toolbar icon also opens and closes a docked panel
- New Animate tab, hide and lock buttons, step values with arrow keys, edit all sides at once

## [0.2.1] - 2026-12-22

- AI suggestions in the English panel are all in English

## [0.2.0] - 2026-12-22

- AI edits are more polished, stack on each other and undo cleanly
- Redesigned panel with icon menu, new colors and light/dark themes
- Change images by upload, URL or AI generation
- Panel can sit in the side panel, a separate window, or docked left, right, top or bottom
- Device preview really resizes the page
- Panel shows the running version

## [0.1.0] - 2026-12-21

### Added
- **Monorepo & Core Architecture**: 19 modular `@webmorph/*` packages and 5 applications (`extension`, `api`, `dashboard`, `local-bridge`, `mcp-server`) orchestrated with pnpm workspaces and Turborepo.
- **Chrome Extension (WXT + MV3 + React + Tailwind v4)**: Isolated Shadow DOM floating overlays/toolbar and docked Side Panel with Layers, 15-section Properties, AI Assistant (with English/Bangla Voice Editing), 22-element & 17-section Builder, Responsive Audit, IndexedDB Revisions, Client Meeting Mode, 12-format Code Exporter, Local Bridge controls, and Privacy/Diagnostics.
- **Core Browser Engines**: Multi-strategy stable selector engine with confidence scoring, universal DOM & capability engine (Open Shadow DOM, SVG, Canvas, iframes), non-`!important` style engine, responsive-preserving layout engine, atomic transactional patch engine with MutationObserver conflict-loop pausing, undo/redo history, Dexie.js persistence, responsive `@media`/`@container` engine, and bundled CSP-safe animation/interaction modules.
- **Design Intelligence & AI Pipeline**: Automatic `DesignSystemProfile` extractor, redacted & prompt-injection-fenced context collector, EN/BN deterministic local solver, Hono multi-provider AI gateway (OpenAI, Anthropic, Gemini, OpenAI-compatible, Ollama) with SSE streaming, and deterministic QA validator with bounded self-correction.
- **Code Export, Local Bridge, Source Mapper & MCP Server**: Framework-aware code exporter (including Shopify Liquid schemas), localhost-only paired bridge with path-traversal protection and atomic rollback, multi-signal source mapper with unified diffs, and 29-tool `@modelcontextprotocol/sdk` server.
- **Test Laboratory & Release Packaging**: Universal multi-framework HTML fixture, sample Next.js project fixture, 28 automated tests across unit, integration, compatibility, security, performance, visual regression, and Playwright Chromium MV3 E2E suites, plus verified Chrome MV3 ZIP package.
