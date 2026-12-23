# Production build and deployment

## The extension

```bash
pnpm install --frozen-lockfile
pnpm bump "What changed"
pnpm turbo run build --concurrency=2
pnpm package:extension
```

The ZIP is `release/tweako-ai-v<version>-unlisted-beta.zip`, with `manifest.json` at its root. Packaging stops if it finds something that looks like a key, a local address, a way to run text as code, a script from the internet, source files, or access to all websites.

To test exactly that ZIP, unpack it and run:

```bash
EXTENSION_DIR=/path/to/unpacked pnpm test:e2e
```

The extension has no environment variables and no server. `apps/api`, `apps/dashboard`, `apps/local-bridge` and `apps/mcp-server` are not part of it.

## The website (home, privacy, how to use, support)

**Live at https://tweako.vercel.app/**. Vite builds `apps/website` into static files; there is no server and no analytics.

- The home page is `apps/website/index.html` with its styles and scripts in `src/`. `pnpm --filter @webmorph/website dev` runs it, and `preview` serves the build with the live security headers.
- The help pages (privacy, how to use, support) are plain files in `apps/website/public`. The extension ships the same files, so after changing one, rebuild the extension too. Its own short home page is `apps/website/extension-home.html`.
- **Install buttons:** there is no public store page yet, so they lead to "Ask for beta access". When the listing is live, add the environment variable `VITE_STORE_URL` with its `https://chromewebstore.google.com/...` address in Vercel and redeploy.

1. In Vercel: Add New, Project, import this repository.
2. Root Directory: `apps/website`. The rest comes from its `vercel.json`. Keep "Include files outside the root directory" on: the build uses packages of this repository.
3. Deploy, then open `/privacy.html` in a private window. If Vercel asks for a login, turn off Deployment Protection for production.
4. Put that address in the store's Privacy policy field.

After this one-time setup, every push to `main` updates the website by itself. A push to another branch only makes a preview.

The contact address on the pages is devtalha86@gmail.com.
