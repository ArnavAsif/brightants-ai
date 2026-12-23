# Tweako AI — Architecture

> **Tagline:** Edit any website. Visually. Intelligently. Instantly.

## System Overview

Tweako AI operates directly on the live webpage loaded in Google Chrome without re-rendering it inside an iframe or screenshot canvas. All editing primitives are decomposed into strictly typed, independently testable packages orchestrated across five runtime applications.

```text
+-----------------------------------------------------------------------------+
|                           Google Chrome Browser                             |
|                                                                             |
|  +---------------------------+      +------------------------------------+  |
|  |   Active Webpage DOM      |<---->|  Content Script (WXT, Isolated)    |  |
|  |  - Live website preserved |      |  - Shadow DOM overlay & toolbar    |  |
|  |  - Targeted mutations     |      |  - DOM/Selector/Style/Layout       |  |
|  |  - Dynamic reconciliation |      |  - Transactional Patch Engine      |  |
|  +---------------------------+      |  - Design System & Context Engine  |  |
|                                     +-----------------+------------------+  |
|                                                       | Typed Runtime Msg   |
|  +---------------------------+      +-----------------v------------------+  |
|  |  Chrome Side Panel (React)|<---->|  Background Service Worker (MV3)   |  |
|  |  - Layers / Properties    |      |  - Tab state & SW recovery         |  |
|  |  - AI Assistant / Voice   |      |  - IndexedDB / Chrome Storage sync |  |
|  |  - Responsive / Revisions |      |  - Loads the editor after a click  |  |
|  |  - Export / Diagnostics   |      +--------+------------------+--------+  |
|  +---------------------------+               |                  |           |
+----------------------------------------------|------------------|-----------+
                                               | HTTPS / SSE      | Localhost Token + WS/HTTP
                                      +--------v--------+   +-----v-------------------+
                                      |  apps/api       |   |  apps/local-bridge      |
                                      |  (Hono Gateway) |   |  - Explicit root allow  |
                                      |  - OpenAI       |   |  - Source Mapper        |
                                      |  - Anthropic    |   |  - Diff / Apply / Undo  |
                                      |  - Gemini       |   +------------+------------+
                                      |  - OpenAI-compat|                |
                                      |  - Local Ollama |   +------------v------------+
                                      |  - Drizzle/PG   |   |  apps/mcp-server        |
                                      +-----------------+   |  - 29 Typed MCP Tools   |
                                                            |  - Codex/Claude/Gemini  |
                                                            +-------------------------+
```

Since 0.5.0 the side panel sends AI requests straight to the provider the user connected (`packages/ai-engine/src/providers.ts`). `apps/api` and `apps/local-bridge` are separate tools that the extension does not contact.

## Security Invariants

1. **No Arbitrary Code Execution**: No `eval()`, `new Function()`, or AI-generated JavaScript execution anywhere in the extension, bridge, or backend.
2. **Structured Operations Only**: AI responses must conform to the versioned Zod operation schema (`@webmorph/shared-schema`) and pass `@webmorph/security-engine` sanitization before execution.
3. **CSS Isolation**: All extension overlays and floating toolbars mount inside an isolated Shadow DOM host (`data-webmorph-ui="true"`) with `all: initial` reset and excluded from DOM selection.
4. **Secret Isolation**: The extension holds only the user's own API key, in `chrome.storage.session` (or `local` if the user asks), closed to content scripts. No key is ever bundled.
5. **Privacy & Untrusted Content**: Sensitive form inputs, tokens, and PII are redacted before AI context transmission; all webpage content is fenced as untrusted data against prompt injection.
6. **Local Bridge Least Privilege**: Binds strictly to `127.0.0.1`, enforces short-lived pairing tokens, origin validation, canonical path containment, and separate authorization for destructive or command execution actions.

## Monorepo Package Responsibilities

| Package | Responsibility |
| --- | --- |
| `@webmorph/shared-schema` | Zod schemas for messages, operations, design systems, projects, revisions, diagnostics, bridge & MCP contracts |
| `@webmorph/utils` | Color math, CSS unit parsing, stable hashing, debounce/throttle, IDs, i18n (English + Bangla) |
| `@webmorph/security-engine` | HTML/SVG/CSS/URL sanitization, XSS/prototype-pollution prevention, prompt injection defense, PII redaction, path guard |
| `@webmorph/diagnostics` | Runtime telemetry, health diagnostics, privacy-redacted report exporter |
| `@webmorph/selector-engine` | Multi-strategy element identity, structural/text fingerprints, confidence-scored resolution |
| `@webmorph/dom-engine` | Live DOM inspection, Shadow DOM/iframe/SVG/Canvas capability detection, geometry & accessibility extraction |
| `@webmorph/style-engine` | Computed/original style inspection, safe stylesheet/inline patching without unnecessary `!important`, CSS variable support |
| `@webmorph/layout-engine` | Flex/Grid/Flow context detection, safe drag-to-reorder, alignment guides, snapping, layout anomaly checks |
| `@webmorph/patch-engine` | Atomic transactional patch application, rollback, conflict detection, scoped MutationObserver reconciliation |
| `@webmorph/history-engine` | Logical undo/redo stack, grouped transactions, element/section/page reset |
| `@webmorph/persistence-engine` | Dexie.js IndexedDB persistence for projects, pages, revisions, schema migrations, import/export |
| `@webmorph/responsive-engine` | Device viewport presets, breakpoint-scoped CSS rules, container query awareness, responsive issue audit |
| `@webmorph/animation-engine` | Transitions, keyframes, bundled secure interactive/animation modules, reduced-motion, existing library detection |
| `@webmorph/design-system-engine` | Statistical extraction of website colors, typography, spacing, radii, shadows, buttons, cards, and context-aware matching |
| `@webmorph/context-engine` | Scoped context collection, token budgeting, compression, caching, redaction, prompt-injection fencing |
| `@webmorph/ai-engine` | Task classification, deterministic local solver, structured op planning, image-to-section, QA validation, bounded self-correction |
| `@webmorph/code-exporter` | Framework-aware export: HTML, CSS, Responsive CSS, JSON patches, React JSX/TSX, Next.js, Tailwind, Shopify Liquid, Vue, Reports |
| `@webmorph/source-mapper` | Multi-signal browser-to-source mapping (source maps, data attrs, AST/text/class scoring) and unified diff generation |
| `@webmorph/ui` | Shared React + Tailwind v4 accessible UI primitives with light/dark themes |
