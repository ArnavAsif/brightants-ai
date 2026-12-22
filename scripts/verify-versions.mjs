import fs from "node:fs";
import path from "node:path";

const rootPkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const expected = rootPkg.version;
const targets = [
  "apps/extension/package.json",
  "apps/api/package.json",
  "apps/dashboard/package.json",
  "apps/local-bridge/package.json",
  "apps/mcp-server/package.json",
];

let mismatch = false;
for (const rel of targets) {
  if (!fs.existsSync(rel)) continue;
  const pkg = JSON.parse(fs.readFileSync(path.resolve(rel), "utf8"));
  if (pkg.version !== expected) {
    console.error(`Version mismatch in ${rel}: expected ${expected}, found ${pkg.version}`);
    mismatch = true;
  }
}

const wxtCfg = fs.readFileSync("apps/extension/wxt.config.ts", "utf8");
if (!wxtCfg.includes(`version: "${expected}"`)) {
  console.error(`Version mismatch in apps/extension/wxt.config.ts: expected ${expected}`);
  mismatch = true;
}

if (mismatch) process.exit(1);
console.log(`All workspace apps and extension manifest match version ${expected}.`);
