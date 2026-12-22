import { serve } from "@hono/node-server";
import { createLocalBridgeApp } from "./bridge.js";

export { createLocalBridgeApp } from "./bridge.js";

const isMain =
  typeof process !== "undefined" &&
  process.argv[1] &&
  (process.argv[1].endsWith("index.ts") || process.argv[1].endsWith("index.js"));

if (isMain) {
  const port = Number(process.env["WEBMORPH_BRIDGE_PORT"] ?? 4319);
  // Bind strictly to localhost (127.0.0.1) by default
  const host = "127.0.0.1";
  const allowed = process.env["WEBMORPH_ALLOWED_ROOTS"]
    ? process.env["WEBMORPH_ALLOWED_ROOTS"].split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const { app, pairingSecret } = createLocalBridgeApp({ initialAllowedRoots: allowed });

  serve({ fetch: app.fetch, port, hostname: host }, (info) => {
    console.log(`BrightAnts Local Bridge listening on http://${info.address}:${info.port}`);
    console.log(`Pairing secret (share only with authorized local BrightAnts AI Extension): ${pairingSecret}`);
  });
}
