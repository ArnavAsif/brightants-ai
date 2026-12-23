import { defineConfig } from "vite";
import vercel from "./vercel.json" with { type: "json" };

/**
 * The public Chrome Web Store page. There is none yet (unlisted beta, in review), so the install buttons lead to the
 * section that says how to get access. Set VITE_STORE_URL in Vercel once the listing is live; nothing else changes.
 */
const STORE_URL = process.env.VITE_STORE_URL ?? "";
if (STORE_URL && !STORE_URL.startsWith("https://chromewebstore.google.com/")) {
  throw new Error(`VITE_STORE_URL is not a Chrome Web Store address: ${STORE_URL}`);
}

export default defineConfig({
  build: { target: "es2022", modulePreload: { polyfill: false } },
  // The same security headers as the live site, so a preview shows what the content policy would block
  preview: { port: 4331, headers: Object.fromEntries(vercel.headers[0]!.headers.map(({ key, value }) => [key, value])) },
  plugins: [
    {
      name: "store-link",
      transformIndexHtml: (html) =>
        html
          .replaceAll("%STORE_HREF%", STORE_URL || "#install")
          .replaceAll("%STORE_STATE%", STORE_URL ? "live" : "beta"),
    },
  ],
});
