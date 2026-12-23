# Chrome Web Store policy report: v0.5.4

Compared with the official pages as read on 2026-12-23. This is our own check, not Google's. Only a review decides, and no result here promises approval.

**Pass** needs evidence from the code or a test. **Manual review** means a person has to decide or finish something.

| Requirement | Source | Before 0.5.0 | Risk | Now | Evidence | Result |
| --- | --- | --- | --- | --- | --- | --- |
| Narrowest permissions | [Policies][p] | Script on every website, optional access to all | High | Access only after a click on the icon; seven provider addresses, each asked for separately | `extension.spec.ts` "stays out of every page"; packaging refuses broad access | Pass |
| `debugger` is justified | [Policies][p] | Used without explanation | Medium | Same use, explained, detach tested | [PERMISSION_JUSTIFICATIONS.md](./PERMISSION_JUSTIFICATIONS.md) | Manual review |
| No code from outside | [MV3 rules][m] | None found, but zod could compile text to code | Medium | Removed from the package | Package scan; `script-src 'self'` | Pass |
| No interpreter for complex commands from a remote source | [MV3 rules][m] | AI answer is JSON, applied by packaged code | Medium | Fixed list of edits, strict schema, no scripts, no event attributes, no new outside addresses | `ai-plan-limits.test.ts`, `ai.spec.ts` "code out of the page" | Manual review |
| Clear disclosure and consent inside the product | [User data FAQ][u] | Missing; sharing was on | High | Dialog before the first request, per provider, with refuse and take back | `ai.spec.ts` "sends nothing before consent" | Pass |
| Ask again when practices change | [User data FAQ][u] | Missing | Medium | `CONSENT_VERSION` | Code only, no test | Manual review |
| Only the data the purpose needs | [2026 update][n] | Page address with query was sent | High | Chosen part of the page only, no queries, form values left out, known patterns masked | `ai-plan-limits.test.ts`, `ai.spec.ts` "form contents" | Pass |
| Privacy policy that names every receiver | [Policies][p] | Missing | High | Page written, names all | https://tweako.vercel.app/privacy.html, opened without a login | Pass; link still to be entered in the dashboard |
| Limited Use statement on the website | [User data FAQ][u] | Missing | Medium | On the privacy page, linked from home | Same page, linked from the home page | Pass |
| Secure transmission | [User data FAQ][u] | `http://127.0.0.1` by default | High | HTTPS only, straight to the provider, key in a header | `ai-providers.test.ts`; package scan | Pass |
| Sensitive data stored with strong encryption | [User data FAQ][u] | Token in plain text | High | Memory only by default. "Remember" stores the key unencrypted after a clear warning | `ai.spec.ts` "keeps the key" | Manual review |
| Single purpose | [Policies][p] | Description promised source sync that did not work | Medium | One purpose, claim removed | Manifest, listing | Pass |
| Truthful listing, no missing pictures | [Policies][p] | Wrong claims about permissions | Medium | Texts rewritten, pictures from the real extension | [CHROME_WEB_STORE.md](./CHROME_WEB_STORE.md), `store-assets/` | Manual review: listing not filled in yet |
| Works without hidden parts | [MV3 rules][m] | Needed a local server for AI | High | Works from the ZIP | 14 browser tests on the unpacked ZIP | Pass |
| No bypass of AI safety limits | [2026 update][n] | Not done | Low | Not done; a refusal is shown to the user | `providers.ts` | Pass |
| Developer account rules | [Publishing][b] | Unknown | High | Steps written down | [CHROME_WEB_STORE.md](./CHROME_WEB_STORE.md) | Manual review |

## Open points

1. **AI answers and the interpreter rule.** Google bans "building an interpreter to run complex commands fetched from a remote source, even if those commands are fetched as data". We read our edit list as data: it sets styles, text and safe elements, has no conditions, loops or expressions, and the user approves it. Google does not give this exact case, so a reviewer could see it differently. If that happens, AI can be switched off without touching the rest of the editor.
2. **`debugger`** is allowed when justified but invites questions.
3. **Remember on this computer** is honest about being unencrypted, but the FAQ asks for encryption of sensitive data at rest. Encrypting with a key kept beside it would only look safer. Removing the option is the strictest choice.
4. Google's pages disagree on whether a disclosure in the listing is enough. The stricter reading, inside the product, was used.

[p]: https://developer.chrome.com/docs/webstore/program-policies/policies
[m]: https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements
[u]: https://developer.chrome.com/docs/webstore/program-policies/user-data-faq
[n]: https://developer.chrome.com/blog/cws-policy-updates-2026
[b]: https://developer.chrome.com/docs/webstore/publish
