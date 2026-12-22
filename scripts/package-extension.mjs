import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const rootPkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const distDir = path.resolve("apps/extension/.output/chrome-mv3");
if (!fs.existsSync(distDir)) {
  console.error("Extension build output not found at:", distDir);
  console.error("Run `pnpm build` first.");
  process.exit(1);
}

const manifestPath = path.join(distDir, "manifest.json");
if (!fs.existsSync(manifestPath)) {
  console.error("manifest.json missing from extension build output.");
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (manifest.manifest_version !== 3) {
  console.error("Expected Manifest V3, got:", manifest.manifest_version);
  process.exit(1);
}

// Use official WXT zip packager for reproducible cross-platform MV3 release archives
const pnpmBin = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
execFileSync(pnpmBin, ["--filter", "@webmorph/extension", "zip"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});

const outputDir = path.resolve("apps/extension/.output");
const zipFiles = fs
  .readdirSync(outputDir)
  .filter((f) => f.endsWith(".zip") && f.includes(`-${rootPkg.version}-`))
  .map((f) => path.join(outputDir, f));

if (zipFiles.length === 0) {
  console.error("WXT zip did not emit a .zip archive in", outputDir);
  process.exit(1);
}

const releaseDir = path.resolve("release");
fs.mkdirSync(releaseDir, { recursive: true });
const outFile = path.join(releaseDir, `brightants-ai-chrome-mv3-v${rootPkg.version}.zip`);
fs.copyFileSync(zipFiles[0], outFile);

const stat = fs.statSync(outFile);
console.log(`Packaged BrightAnts AI v${rootPkg.version} -> ${outFile} (${stat.size} bytes)`);
