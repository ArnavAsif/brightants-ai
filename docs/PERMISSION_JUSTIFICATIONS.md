# Permission justifications

Taken from `apps/extension/.output/chrome-mv3/manifest.json` (checked for v0.6.0). The quoted texts can be pasted into the dashboard.

| Permission | Text for the dashboard |
| --- | --- |
| `activeTab` | "Gives the editor access to the page only after the user clicks the toolbar icon on it. It is also used for the optional screenshot of the visible tab." |
| `scripting` | "Adds the packaged editor script (content-scripts/content.js) to that page after the click. No code from outside the package is used." |
| `sidePanel` | "Shows the editor's controls next to the page, for the one tab where the user asked for it." |
| `storage` | "Keeps settings, the chosen AI model, and the user's own API key: in memory until Chrome closes, or on disk if the user asks for that." |
| `debugger` | "Used for two things the user starts: Device preview changes the tab's width so that the page's own phone and tablet styles apply, and Create report takes full before and after pictures. It detaches when they end. It does not read network traffic and does not run scripts." |

## Optional host permissions

None is granted at install. When the user presses Connect for one provider, Chrome asks for that one address. Disconnect gives it back.

> "Needed to send the user's request, with the user's own API key, straight to the AI provider they chose."

`https://openrouter.ai/*`, `https://api.anthropic.com/*`, `https://generativelanguage.googleapis.com/*`, `https://api.openai.com/*`, `https://api.deepseek.com/*`, `https://api.groq.com/*`, `https://api.mistral.ai/*`

## About `debugger`

It is the permission most likely to cause questions or a longer review, and Chrome does not allow it to be optional.

- **Activation**: Devices tab, pick a size; or History tab, Create report. Code: `apps/extension/device-emulation.ts` and `apps/extension/change-report.ts`.
- **Detach**: when the size is reset, the report is done, or the panel closes. Tested in `tests/e2e/extension.spec.ts`.
- **Without it**: `chrome.tabs.captureVisibleTab` can only take the visible part, and a page cannot be given a phone's width without resizing the whole window. Both features would have to be removed or made weaker. That is the owner's decision, so it was kept.

## Removed in 0.5.0

- The content script that ran on every website.
- Optional access to `http://*/*`, `https://*/*` and `<all_urls>`.

## Other manifest points

- `web_accessible_resources`: only `sidepanel.html`, with a changing address, so that the panel can be docked on the left of a page or under it. API keys cannot be typed in there.
- `content_security_policy`: `script-src 'self'; object-src 'self'`.
- No `externally_connectable`. Minimum Chrome version 116.
