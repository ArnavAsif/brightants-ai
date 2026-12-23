# Chrome Web Store listing: Tweako AI (Unlisted beta)

Copy these texts into the Developer Dashboard. Items in [brackets] are for the account owner to fill in.

## Store listing tab

- **Name** (from the manifest): Tweako AI
- **Summary** (from the manifest): AI-based UI experimentation by BrightAnts. Restyle any web page in your own browser, by hand or with your own AI key.
- **Category**: Developer Tools
- **Language**: English
- **Website / homepage**: [address of the deployed `apps/website`]
- **Support**: [support address, or the store's own Support tab]

**Detailed description**

> Tweako AI is for trying out changes to a web page's design, right on the page. This is an unlisted beta by BrightAnts.
>
> Click any element and change its text, colors, spacing, layout, images or animation. Add ready-made sections, check phone and tablet widths, undo and redo, compare with the original, and export the result as HTML, CSS, React, Next.js, Tailwind, Vue or Shopify Liquid.
>
> You can also describe a change in words. For that you connect your own account at OpenRouter, Anthropic, Google Gemini, OpenAI, DeepSeek, Groq or Mistral with your own API key. The provider may charge you. No AI credit is included. Creating pictures works with Gemini only.
>
> Good to know:
> - Edits exist only in your browser. The real website does not change, and a reload removes them.
> - Editing by hand needs no key and no account.
> - The extension sees a page only after you click its icon there.
> - Before any page content goes to an AI provider, you are asked.
> - chrome:// pages and the Chrome Web Store cannot be edited.

**Pictures** (in `store-assets/`, made with `pnpm store:assets` from the real extension): five screenshots 1280x800, one small promo tile 440x280. Icon: `apps/extension/public/icon/icon-128.png`. It is drawn from `apps/website/public/icon.svg` by `node scripts/generate-icons.mjs`, with the 16 px of clear space Google asks for.

## Privacy practices tab

**Single purpose**

> Lets the user experiment with the look of the web page they are viewing, by hand or with an AI model of their choice, and export the changes.

**Permission justifications**: see [PERMISSION_JUSTIFICATIONS.md](./PERMISSION_JUSTIFICATIONS.md).

**Remote code**: No, I am not using remote code. All JavaScript is in the package. AI answers are JSON data: a list of edits checked against a fixed schema and applied by code in the package. See the open point about this in [POLICY_COMPLIANCE_REPORT.md](./POLICY_COMPLIANCE_REPORT.md).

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

**Privacy policy URL**: [address of the deployed site]/privacy.html

## Test instructions tab

Use [REVIEWER_TEST_GUIDE.md](./REVIEWER_TEST_GUIDE.md).

## Distribution tab

Visibility: **Unlisted**. Free. Regions: all, or as the owner prefers.

## Release notes

See the 0.5.0 to 0.5.3 entries in [CHANGELOG.md](../CHANGELOG.md).

## Known limitations

- Closed shadow roots, pages inside other pages from another site, and the inside of a canvas cannot be edited.
- Existing GSAP, Framer Motion and Lottie timelines are left alone, not edited.
- Exported code is rebuilt from what the browser shows; it is not the site's own source.
- Pages that keep rebuilding themselves can undo an edit. The editor then stops and says so.

## Steps for an unlisted release

Nothing here was done for you. Each step needs the owner of the developer account.

1. Register at the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) and pay the one-time fee. The account's email cannot be changed later, so use a company address.
2. Turn on 2-Step Verification for that Google account. Publishing is blocked without it.
3. Fill in the publisher name, verify the contact email, and make the trader or non-trader declaration. A company that offers this as part of its business is normally a trader, and its name, address and phone number are then shown publicly.
4. Deploy the privacy site ([PRODUCTION_DEPLOYMENT.md](./PRODUCTION_DEPLOYMENT.md)) and open the privacy page once in a private window.
5. Add new item, upload `release/tweako-ai-v<version>-unlisted-beta.zip`.
6. Fill in the tabs from this file.
7. Distribution: choose **Unlisted**, not Public.
8. Submit for review. Unlisted items get the same review as public ones; new accounts and the `debugger` permission can make it longer.
9. After approval, share the item's store link. Anybody with the link can install it.
