import { defineConfig } from "wxt";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: "BrightAnts AI — Universal Live Website Editor",
    short_name: "BrightAnts AI",
    description:
      "Edit any website. Visually. Intelligently. Instantly. Real-time visual & AI website editor with code export and local source sync.",
    version: "0.1.0",
    permissions: ["activeTab", "sidePanel", "storage", "scripting"],
    optional_host_permissions: ["https://*/*", "http://*/*"],
    action: {
      default_title: "Open BrightAnts AI",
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
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
  },
});
