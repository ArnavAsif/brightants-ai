# Test report: v0.5.4, 2026-12-23

Windows 11, Node 26, Playwright's Chromium in headless mode. Browser tests ran on the files unpacked from `release/tweako-ai-v0.5.4-unlisted-beta.zip`.

| Check | Result |
| --- | --- |
| ESLint, types | No errors |
| Unit, integration, security, compatibility, performance | 90 of 90 passed |
| Browser tests from the ZIP | 14 of 14 passed |
| ZIP scan, and search for the 7 local secrets | Nothing found |
| `pnpm audit --prod` | No known vulnerabilities |

## What was covered

| Area | How | Result |
| --- | --- | --- |
| Fresh install, icon click, side panel opens | Browser | Pass |
| No access before the click or on another website | Browser | Pass |
| Editing without a key, undo, redo, no outside request, no console error | Browser | Pass |
| Background worker stopped, editing goes on | Browser | Pass |
| Extension reloaded while a page is open | Browser | Pass |
| Docked panel, following links on the same site | Browser | Pass |
| Device preview, detach, change report | Browser | Pass |
| Wrong key, right key, list, search, free and paid, star, test, delete key | Browser, provider played by the test | Pass |
| Key in memory or on disk, unreadable from the page | Browser | Pass |
| Permission refused | Browser, Chrome's answer simulated | Pass |
| Consent refused, given, taken back | Browser, provider played by the test | Pass |
| Apply and undo of an AI edit | Browser, provider played by the test | Pass |
| Form values kept out, harmful AI answer refused | Browser and unit | Pass |
| No credit, rate limit, no second paid request, page changed | Browser, provider played by the test | Pass |
| Screenshot only when turned on; Gemini picture | Browser, provider played by the test | Pass |
| Paging, all seven providers' formats, cut-off and cancelled answers, timeouts | Unit, answers made by the test | Pass |

**Real providers** (with v0.4.2 plus these changes; owner's test keys, a few small requests): Anthropic with Claude Haiku 5.5 and Google with Gemini Flash-Lite each listed models, passed Test model and changed a heading. Earlier, one Gemini answer was refused because `-webkit-` properties were not allowed; that is fixed. One Gemini Flash test got no answer within 40 seconds.

**Real websites** (same build; activate, change a size, undo): example.com, Wikipedia "Bangladesh" (17,581 elements, on in 0.3 s), react.dev, stripe.com, and two GitHub repositories passed. In the first run, example.com and GitHub failed because the test script looked for the wrong heading or clicked while the page was still moving. They passed with a corrected script.

## Not tested

- Installing from the Chrome Web Store, and an update through the store
- Chrome's own Allow/Deny dialog (tests cannot click it)
- Working keys for OpenAI, DeepSeek, Groq and Mistral, and a generation through OpenRouter
- Voice typing with a microphone
- Google Chrome itself (Chromium was used), Chrome 116 as the oldest version, macOS and Linux
- Screen readers
- Long sessions and memory use
