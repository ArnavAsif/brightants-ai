# Tweako

**AI-based UI experimentation.** Made by BrightAnts.

**Current Version**: `0.6.0`

Tweako is a Chrome extension for trying out design changes on any web page, in your own browser: by hand, or by describing them to an AI model you connect with your own API key. Changes can be exported as code. The real website is never changed.

The extension needs no server. To give it to others, see [docs/CHROME_WEB_STORE.md](./docs/CHROME_WEB_STORE.md) and [docs/BETA_TESTING_GUIDE.md](./docs/BETA_TESTING_GUIDE.md). For AI, see [docs/AI_PROVIDER_SETUP.md](./docs/AI_PROVIDER_SETUP.md).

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
pnpm bump "What changed"          # every update: 0.5.6 -> 0.5.7
pnpm bump minor "What changed"    # only when the owner asks for it: 0.5.7 -> 0.6.0
```

This updates every version number and adds a row here and in [CHANGELOG.md](./CHANGELOG.md).

| Version | Date | What changed |
| --- | --- | --- |
| 0.6.0 | 2026-12-24 | The version for the Chrome Web Store, with everything from 0.5.5 to 0.5.14 |
| 0.5.14 | 2026-12-24 | A picked SVG, image or background image can be downloaded from Content |
| 0.5.13 | 2026-12-24 | History is short and in plain words: newest first, five at a time with See more, details after a press; A change made by the AI keeps what you asked for, in the history and, if you want, in the change report |
| 0.5.12 | 2026-12-24 | What you type shows on the page while you type, and a number needs no unit; Small floating pictures and badges that let the mouse through can be picked; Add is now part of Design: new things take over the look of the page, are ready to edit, and can be removed with one press; "Nudge" is now "Move a little" |
| 0.5.11 | 2026-12-24 | The popup is gone: the toolbar icon opens the panel on the right straight away; left, under the page and separate window are still there; The eye button now says what it does: see the page before your edits |
| 0.5.10 | 2026-12-24 | Layout, border and effects in plain words: move, align, swap, size and arrange with buttons and sliders that show their effect live; the CSS values moved to Advanced; Font list with this page's fonts, common fonts and Google Fonts, or any name you type; SVG icons: change colors, line thickness and size; The AI tab says when no AI is connected, and how to connect one |
| 0.5.9 | 2026-12-24 | Two modes only: Select and Deselect; the Preview and Client modes are gone; The Content tab shows only what fits the selected element: its own text, its image, or a background image for containers; New color picker with opacity, transparent, and linear and radial gradients |
| 0.5.8 | 2026-12-24 | Closing the panel now also turns the editor off in the page, however it is closed; moving the panel keeps it on; The box around an element no longer stays behind when the mouse leaves the page, or after the extension is updated |
| 0.5.7 | 2026-12-24 | A separate window now opens in front of the browser, also when it is opened from the side panel; Four places for the panel: right side, left side, under the page and a separate window |
| 0.5.6 | 2026-12-24 | New name: Tweako; The toolbar icon now opens a popup; one button at its top moves the panel to the side panel or to a separate window; A side panel stays with the tab it was opened for and is hidden on every other tab; The panel can no longer be docked inside a page; use the browser's own side panel; Settings, permissions and keys changed in one panel now count in every open panel |
| 0.5.5 | 2026-12-23 | New interactive website: a working editor in the hero, Edit this website, playgrounds for type, color, layout and motion, and code export with the extension's own exporter; The help pages inside the extension have the new look |
| 0.5.4 | 2026-12-23 | Support address added to the support and privacy pages |
| 0.5.3 | 2026-12-23 | Sharper extension icon, redrawn from the clear original |
| 0.5.2 | 2026-12-23 | More room in the panel's header; Powered by BrightAnts now has its own line at the bottom of every tab |
| 0.5.1 | 2026-12-23 | New Tweako AI logo and icon, and the panel now shows that it is powered by BrightAnts |
| 0.5.0 | 2026-12-23 | New name: Tweako AI, made by BrightAnts; AI now uses your own key: connect OpenRouter, Anthropic, Google Gemini, OpenAI, DeepSeek, Groq or Mistral in Settings, and pick from the models your account really offers; no server of ours in between; Asks before anything on a page is sent to an AI, shows exactly what would be sent, and can take the permission back; The extension can only see a page after you click its icon there; it no longer asks for access to all websites; Keys are forgotten when Chrome closes unless you choose to keep them; Fixed: titles and icon names could inject markup, page addresses were sent to AI with their query, AI could add outside addresses, and an old toolbar stayed after an update |
| 0.4.2 | 2026-12-23 | Claude works again: the gateway no longer sends a setting that current Claude models reject, and the default is Claude Sonnet 5.6 |
| 0.4.1 | 2026-12-23 | Fixed AI requests timing out when a Gemini model is busy: the next model now starts beside a slow one after 12 seconds and the first good answer is used; Gemini uses light thinking so edits arrive faster |
| 0.4.0 | 2026-12-22 | New change report: before and after pictures with a list of what is different now, ready to save as a PDF; Redo works again after undoing an AI edit that was not applied yet, and after undoing text while typing |
| 0.3.0 | 2026-12-22 | New colorful design in light and dark, with cards, colored icons and Style/Layout/Content/Advanced tabs; Close button on the panel; the toolbar icon also opens and closes a docked panel; New Animate tab, hide and lock buttons, step values with arrow keys, edit all sides at once |
| 0.2.1 | 2026-12-22 | AI suggestions in the English panel are all in English |
| 0.2.0 | 2026-12-22 | AI edits are more polished, stack on each other and undo cleanly; Redesigned panel with icon menu, new colors and light/dark themes; Change images by upload, URL or AI generation; Panel can sit in the side panel, a separate window, or docked left, right, top or bottom; Device preview really resizes the page; Panel shows the running version |
| 0.1.0 | 2026-12-21 | First version |

## Workspace Layout

- `apps/extension` — WXT Chrome Manifest V3 Extension (Side Panel + isolated Shadow DOM overlays + Service Worker)
- `apps/website` — The interactive website. Its privacy policy, how-to and support pages are also shown inside the extension
- `apps/api` — Optional AI gateway and project database. The extension has not used it since 0.5.0
- `apps/dashboard` — Project & Client Revision Management Dashboard
- `apps/local-bridge` — Secure localhost bridge for source mapping, diff previews, patch application & rollback
- `apps/mcp-server` — MCP server exposing 29 typed tools for Codex, Claude Code, Gemini CLI & VS Code
- `packages/*` — 19 modular core engines and shared UI/schema packages
- `fixtures/` & `tests/` — Universal Website Compatibility Test Laboratory and automated test suites

See [ARCHITECTURE.md](./ARCHITECTURE.md), [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md), and [docs/](./docs/) for detailed guides.
