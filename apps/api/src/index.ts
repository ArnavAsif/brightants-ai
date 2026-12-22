import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { createApiApp } from "./app.js";

export { createApiApp, type ApiAppOptions } from "./app.js";
export * from "./providers.js";
export * from "./rate-limit.js";
export * from "./db/schema.js";
export * from "./db/supabase.js";

/**
 * Vercel Serverless Function execution configuration (native Hono preset).
 */
export const config = {
  maxDuration: 60,
};

function loadEnvFiles(): void {
  if (process.env["VERCEL"]) return;
  const candidates = [
    path.resolve(".env.local"),
    path.resolve("apps/api/.env.local"),
    path.resolve("../../.env.local"),
  ];
  for (const file of candidates) {
    if (fs.existsSync(file) && typeof process.loadEnvFile === "function") {
      try {
        process.loadEnvFile(file);
      } catch {
        // ignore if already loaded
      }
    }
  }
}

loadEnvFiles();

const app = createApiApp();

// Default export consumed directly by Vercel's native Hono serverless runtime
export default app;

const isMain =
  !process.env["VERCEL"] &&
  typeof process !== "undefined" &&
  Boolean(process.argv[1]) &&
  (process.argv[1]!.endsWith("index.ts") || process.argv[1]!.endsWith("index.js"));

if (isMain) {
  const port = Number(process.env["PORT"] ?? 8787);
  const host = process.env["HOST"] ?? "127.0.0.1";
  serve({ fetch: app.fetch, port, hostname: host }, (info) => {
    console.log(`BrightAnts AI Gateway listening at http://${info.address}:${info.port}`);
  });
}
