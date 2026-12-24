# Chrome Web Store listing: Tweako (Unlisted beta)

Copy these texts into the Developer Dashboard. Items in [brackets] are for the account owner to fill in.

## Store listing tab

- **Name** (from the manifest): Tweako
- **Summary** (from the manifest): AI-based UI experimentation by BrightAnts. Restyle any web page in your own browser, by hand or with your own AI key.
- **Category**: Developer Tools
- **Language**: English
- **Website / homepage**: https://tweako.vercel.app/
- **Support**: devtalha86@gmail.com

**Detailed description**

> Tweako lets you try out design changes on a web page, right where you see it. This is an unlisted beta by BrightAnts.
>
> Click an element and change how it looks. You can add new sections, see the page at phone and tablet widths, undo any step, and compare with the original. When you like the result, export it as code for your project.
>
> You can also describe a change in words and let AI make it. This is optional and needs your own API key from a supported AI provider, which may charge you for its use. No AI credit is included.
>
> Good to know:
> - Edits exist only in your browser. The real website does not change, and a reload removes them.
> - Editing by hand needs no key and no account.
> - The extension sees a page only after you click its icon there.
> - Before any page content goes to an AI provider, you are asked.
> - Chrome's own pages and the Chrome Web Store cannot be edited.

Do not list framework or AI provider names in this text. The first submission (0.5.4, 2026-12-23) was rejected for that: Keyword Spam, reference Yellow Argon.

**Pictures** (in `store-assets/`, made with `pnpm store:assets` from the real extension): five screenshots 1280x800, one small promo tile 440x280. Icon: `apps/extension/public/icon/icon-128.png`. It is drawn from `apps/website/public/icon.svg` by `node scripts/generate-icons.mjs`, with the 16 px of clear space Google asks for.

Screenshots 3, 4 and 5 show names of AI models, an AI provider and frameworks. After the Keyword Spam rejection it is safer to upload only 1 and 2; one screenshot is enough for the store.

## Privacy practices tab

**Single purpose**

> Lets the user experiment with the look of the web page they are viewing, by hand or with an AI model of their choice, and export the changes.

**Permission justifications**: see [PERMISSION_JUSTIFICATIONS.md](./PERMISSION_JUSTIFICATIONS.md).

**Remote code**: No, I am not using remote code. All JavaScript is in the package. AI answers are JSON data: a list of edits checked against a fixed schema and applied by code in the package. Picking a font from Google Fonts loads a stylesheet and a font file from Google into the page, no code. See the open point about this in [POLICY_COMPLIANCE_REPORT.md](./POLICY_COMPLIANCE_REPORT.md).

**Data usage**: the form asks what is collected, which includes sending it to somebody else. Suggested ticks, to be confirmed by the account owner:

| Type | Tick | Why |
| --- | --- | --- |
| Website content | Yes | Page text, HTML and optional screenshots go to the chosen AI provider |
| Authentication information | Yes | The user's API key is stored and sent to its provider |
| Web history | Yes, to be safe | The address of the page being edited is sent, without its query |
| Personally identifiable information | Yes, to be safe | Masked where recognised, but a page can contain it |
| Personal communications | Yes, to be safe | A page the user edits could contain them |
| Health, financial, location, user activity | No | Not looked for or used. Card numbers are masked |

All three certifications (no sale, no unrelated use, no use for creditworthiness) match what the code does.

**Privacy policy URL**: https://tweako.vercel.app/privacy.html

## Test instructions tab

Use [REVIEWER_TEST_GUIDE.md](./REVIEWER_TEST_GUIDE.md).

## Distribution tab

Visibility: **Unlisted**. Free. Regions: all, or as the owner prefers.

## Release notes

See the entries since 0.5.4 in [CHANGELOG.md](../CHANGELOG.md).

## Known limitations

- Closed shadow roots, pages inside other pages from another site, and the inside of a canvas cannot be edited.
- Existing GSAP, Framer Motion and Lottie timelines are left alone, not edited.
- Exported code is rebuilt from what the browser shows; it is not the site's own source.
- Pages that keep rebuilding themselves can undo an edit. The editor then stops and says so.

## Uploading a new version to the item that already exists

1. Put the current `apps/website/public/privacy.html` online first: the policy has to match the package.
2. Run `pnpm build`, then `pnpm package:extension`.
3. Dashboard, the item, **Package**, **Upload new package**: `release/tweako-v<version>-unlisted-beta.zip`. The store only takes a version higher than the last one uploaded.
4. **Store listing**: replace the whole description with the text above and the screenshots with those in `store-assets/`.
5. **Privacy practices** and **Test instructions**: compare with this folder.
6. Distribution stays **Unlisted**. Submit for review.

## Steps for an unlisted release

Nothing here was done for you. Each step needs the owner of the developer account.

1. Register at the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) and pay the one-time fee. The account's email cannot be changed later, so use a company address.
2. Turn on 2-Step Verification for that Google account. Publishing is blocked without it.
3. Fill in the publisher name, verify the contact email, and make the trader or non-trader declaration. A company that offers this as part of its business is normally a trader, and its name, address and phone number are then shown publicly.
4. The website is live at https://tweako.vercel.app/. Open the privacy page once more just before submitting.
5. Add new item, upload `release/tweako-v<version>-unlisted-beta.zip`.
6. Fill in the tabs from this file.
7. Distribution: choose **Unlisted**, not Public.
8. Submit for review. Unlisted items get the same review as public ones; new accounts and the `debugger` permission can make it longer.
9. After approval, share the item's store link. Anybody with the link can install it.
