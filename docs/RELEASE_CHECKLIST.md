# Release checklist

## Done for 0.6.0

- [x] Version the same everywhere, changelog written
- [x] Lint, types, 113 unit tests, 1 speed test, 44 browser tests on the unpacked ZIP
- [x] ZIP scanned for keys, local addresses and ways to run text as code
- [x] Screenshots made from the real extension

## Before submitting (owner)

- [ ] Decide whether to keep `debugger` ([PERMISSION_JUSTIFICATIONS.md](./PERMISSION_JUSTIFICATIONS.md))
- [ ] Try OpenAI, DeepSeek, Groq, Mistral and an OpenRouter generation with working keys, or say in the listing that they are untested
- [ ] Press Chrome's own Allow and Deny once for a provider: automated tests cannot click that dialog
- [ ] Try voice typing with a microphone
- [ ] Put the privacy page of 24 December 2026 online: https://tweako.vercel.app/privacy.html still shows the one of 23 December
- [ ] Have somebody read the privacy policy who can answer for it legally
- [ ] Account: fee, 2-Step Verification, publisher name, trader declaration
- [ ] Remove API keys that were shared in chats or used for testing, and make new ones
- [ ] Listing, privacy tab, permission texts, test instructions, **Unlisted**, submit
