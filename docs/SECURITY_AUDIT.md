# Security audit: v0.5.4

Done on 2026-12-23 by reading the code and testing the built extension. It was not done by an outside company. Scope: the extension and the packages inside it. The gateway, dashboard, local bridge and MCP server are not in the ZIP and were only looked at where the extension used them.

## Found and fixed

| # | Severity | Problem | Fix |
| --- | --- | --- | --- |
| 1 | High | Icon name and color were put into markup unchecked, so an AI answer could inject HTML | Only bundled names and real colors (`patch-engine/src/icons.ts`) |
| 2 | High | Section title, subtitle and notes were put into markup unchecked | Escaped (`templates.ts`) |
| 3 | High | AI could add outside addresses (background picture, link, `srcset`) and so leak page text to somebody else | Addresses that were not on the page or in the request are dropped (`restrictAIPlan`) |
| 4 | High | Page and link addresses went to AI with their query, which can hold login tokens | Query removed (`context-engine`) |
| 5 | High | Page content could be sent without asking first | Consent dialog, off by default |
| 6 | High | Gateway token in plain text in two storages | Gateway removed from the extension; old value deleted at first start |
| 7 | Medium | The editor script was loaded into every website | Loaded after a click on the icon |
| 8 | Medium | `formaction`, `srcset`, `xlink:href` and `style` attributes escaped the address check | One shared check |
| 9 | Medium | Screen-size conditions could break out into free CSS | Strict pattern |
| 10 | Medium | An AI answer could land on another page if the user moved on | Address compared before applying |
| 11 | Medium | Attributes that other libraries run as code (htmx, Alpine) were allowed | Attribute allowlist for AI |
| 12 | Low | Two quick presses could start two paid requests | Blocked at once |
| 13 | Low | zod contained a way to compile text to code (blocked by Chrome anyway) | Taken out of the package |
| 14 | Low | After an update, the old toolbar and its listeners stayed on open pages | Removed |

## How keys are handled

- `chrome.storage.session` by default: memory only. `chrome.storage.local` only if the user turns on "Remember". That is **not encrypted**, and the panel says so.
- Both areas are closed to content scripts (`TRUSTED_CONTEXTS`). A browser test confirms that a script in the page is refused.
- Read only by `ai-connection.ts`, sent only as a header to the provider it belongs to. Redirects are refused, and cookies are not sent.
- Not in messages, settings, the diagnostics report, exports or Chrome Sync. Removed from provider error texts.
- Cannot be typed in while the panel is docked inside a page, where the page could lay something over it.

## Dependencies

`pnpm audit --prod`: no known vulnerabilities. With development tools: 8 (2 high, 6 moderate) in `domutils` (through WXT's `linkedom`) and `minimatch` (through `archiver`). They run only while building, on our own files, and are not in the ZIP. Update them when WXT and archiver do.

## Remaining risks

- Masking uses patterns. It misses names, addresses and unusual formats. The dialog and the policy say so.
- Page text can try to talk the AI into something (prompt injection). It can at worst suggest an ugly or misleading edit in the user's own browser, which the user sees first.
- Screenshots are not masked. They are off by default.
- Someone with access to the user's Chrome profile can read a remembered key.
- A picture address typed in by the user is loaded from that website.
- `apps/api` can start a second model when the first is slow, which can cost twice. The extension no longer uses it. If it is still online with a key in it, turn it off or protect it.
