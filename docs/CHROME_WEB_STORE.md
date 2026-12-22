# BrightAnts AI — Chrome Web Store Submission & Known Limitations

## Store Listing Metadata

- **Name**: BrightAnts AI — Universal Live Website Editor
- **Short Tagline**: Edit any website. Visually. Intelligently. Instantly.
- **Category**: Developer Tools
- **Manifest Version**: 3 (`apps/extension/.output/chrome-mv3/manifest.json`)

## Permission Explanations

| Permission | Purpose |
| --- | --- |
| `activeTab` | Inspect and modify the active webpage only after explicit user activation. |
| `sidePanel` | Host the docked visual inspector, AI assistant, revisions, and export UI without altering the webpage layout. |
| `storage` | Persist user preferences (theme, language, privacy toggles) and recover MV3 service worker state. |
| `scripting` | Inject the isolated content script on user-initiated activation when recovering suspended tabs. |
| `debugger` | Device preview: sets the tab's viewport width while a device is selected, and detaches when the preview or panel closes. Change report: takes the before/after pictures when the user presses "Create report", then detaches. The report stays in the browser. |
| Optional host permissions (`http://*/*`, `https://*/*`) | Requested only when the user enables persistent auto-restore across refreshes on specific sites. |
| Optional `<all_urls>` | Requested only when the user turns on "Send screenshot to AI"; Chrome requires it for capturing the visible tab. |

## Privacy Policy Summary

- BrightAnts AI executes visual editing and deterministic local AI edits 100% inside the browser.
- No webpage content leaves Chrome unless the user explicitly sends an AI request to a configured gateway with Local-Only Mode disabled.
- Passwords, credit card fields, API keys, JWTs, and Bearer tokens are automatically redacted prior to AI context serialization.
- Screenshot sharing requires explicit user opt-in.
- Users can export or delete all locally stored IndexedDB project data at any time.

## Browser Capability Boundaries & Known Limitations

1. **Restricted Chrome Pages**: `chrome://`, `chrome-extension://`, `devtools://`, and Chrome Web Store pages cannot be edited due to Chrome security boundaries. BrightAnts AI detects these pages and displays an actionable notice.
2. **Closed Shadow DOM**: Closed shadow roots are intentionally inaccessible to extensions by browser specification. Open Shadow DOM is supported.
3. **Cross-Origin Iframes**: Browser Same-Origin Policy isolates cross-origin iframes; only container-level styling is supported. Same-origin iframes are supported.
4. **Canvas & WebGL**: Internal GPU-rendered objects inside `<canvas>` are not DOM nodes; container dimensions, borders, and placement remain editable.
5. **Third-Party JS Animation Timelines (GSAP, Framer Motion, Lottie)**: Existing timelines are detected and preserved intact rather than destroyed; source-level timeline editing requires Local Bridge source sync.
6. **Inferred vs Verified Code Export**: Browser-exported components are always labeled `inferred-reconstruction` until mapped and verified against local source code.
