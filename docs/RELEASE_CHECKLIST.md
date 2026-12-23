# Release checklist

## Done for 0.5.4

- [x] Version raised everywhere, changelog written
- [x] Lint, types, 90 unit tests, 14 browser tests on the unpacked ZIP ([TEST_REPORT.md](./TEST_REPORT.md))
- [x] ZIP scanned for keys, local addresses and ways to run text as code
- [x] Tweako AI logo and icon
- [x] Screenshots and promo tile made from the real extension

## Before submitting (owner)

- [ ] Decide whether to keep `debugger` ([PERMISSION_JUSTIFICATIONS.md](./PERMISSION_JUSTIFICATIONS.md))
- [ ] Try OpenAI, DeepSeek, Groq, Mistral and an OpenRouter generation with working keys, or say in the listing that they are untested
- [ ] Press Chrome's own Allow and Deny once for a provider: automated tests cannot click that dialog
- [ ] Try voice typing with a microphone
- [x] Website deployed, privacy URL opened while signed out: https://tweako.vercel.app/privacy.html
- [ ] Have somebody read the privacy policy who can answer for it legally
- [ ] Account: fee, 2-Step Verification, publisher name, trader declaration
- [ ] Remove API keys that were shared in chats or used for testing, and make new ones
- [ ] Listing, privacy tab, permission texts, test instructions, **Unlisted**, submit
