import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { PROVIDER_IDS, PROVIDERS } from "@webmorph/ai-engine";

const SITE_FILES = ["privacy.html", "docs.html", "support.html", "style.css", "brightants.png", "tweako.png", "tweako-dark.png", "icon.svg", "fonts/anybody.woff2", "fonts/instrument-sans.woff2", "fonts/OFL.txt"];

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    plugins: [
      tailwindcss(),
      {
        // zod can compile its checks with new Function and falls back to plain code when that throws. Chrome blocks it
        // anyway; taking it out means the package holds no way at all to run text as code.
        name: "no-code-from-text",
        transform: (code: string, id: string) =>
          /[\\/]zod[\\/]/.test(id) && code.includes("const F = Function;")
            ? { code: code.replaceAll("const F = Function;", "const F = undefined;"), map: null }
            : undefined,
      },
    ],
  }),
  hooks: {
    // The same help pages as the public website, so the policy can be read before anything is agreed to
    "build:publicAssets": (_wxt, files) => {
      // The public home page is an app with scripts of its own; the extension carries a plain one instead
      files.push({
        relativeDest: "site/index.html",
        absoluteSrc: fileURLToPath(new URL("../website/extension-home.html", import.meta.url)),
      });
      for (const file of SITE_FILES) {
        files.push({
          relativeDest: `site/${file}`,
          absoluteSrc: fileURLToPath(new URL(`../website/public/${file}`, import.meta.url)),
        });
      }
    },
  },
  manifest: {
    name: "Tweako",
    short_name: "Tweako",
    description:
      "AI-based UI experimentation by BrightAnts. Restyle any web page in your own browser, by hand or with your own AI key.",
    version: "0.5.9",
    // "debugger" drives the device preview and takes the pictures of a change report; Chrome does not allow it to be optional
    permissions: ["activeTab", "sidePanel", "storage", "scripting", "debugger"],
    // Asked for one by one, when the user connects that AI provider with their own key
    optional_host_permissions: PROVIDER_IDS.map((id) => PROVIDERS[id].origin),
    // First version with sidePanel.open(), AbortSignal.any() and access levels for storage
    minimum_chrome_version: "116",
    action: {
      default_title: "Open Tweako",
      default_popup: "sidepanel.html?place=popup",
    },
    side_panel: {
      default_path: "sidepanel.html",
    },
    icons: {
      16: "icon/icon-16.png",
      32: "icon/icon-32.png",
      48: "icon/icon-48.png",
      128: "icon/icon-128.png",
    },
    // Lets the content script dock the panel inside the page, on the left or under it
    web_accessible_resources: [
      { resources: ["sidepanel.html"], matches: ["https://*/*", "http://*/*"], use_dynamic_url: true },
    ],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  },
});
