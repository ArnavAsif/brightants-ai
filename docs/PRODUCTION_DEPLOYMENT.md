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

Plain files in `apps/website/public`, no build. **Live at https://tweako.vercel.app/** (checked on 2026-12-23: every file matches this folder). The same files are inside the extension, so change them here and rebuild.

1. In Vercel: Add New, Project, import this repository.
2. Root Directory: `apps/website`. The rest comes from its `vercel.json`. No environment variables.
3. Deploy, then open `/privacy.html` in a private window. If Vercel asks for a login, turn off Deployment Protection for production.
4. Put that address in the store's Privacy policy field.

After this one-time setup, every push to `main` updates the website by itself. A push to another branch only makes a preview.

The contact address on the pages is devtalha86@gmail.com.
