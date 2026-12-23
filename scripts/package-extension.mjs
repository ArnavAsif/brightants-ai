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

// Everything below ends up on other people's computers and in front of the store's reviewers
const FORBIDDEN = [
  [
    /sk-(?:or-|ant-|proj-)?[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{30,}|gsk_[A-Za-z0-9]{30,}/,
    "something that looks like an API key",
  ],
  // Dexie has a check for a page on localhost, which is not an address the extension contacts
  [/https?:\/\/(?:localhost|127\.0\.0\.1)/, "a local development address"],
  [/\beval\(|new Function\b|(?<![\w.])Function\(|importScripts\(/, "a way to run text as code"],
  [/<script[^>]+src=["']https?:/i, "a script from the internet"],
];
const problems = [];
for (const entry of fs.readdirSync(distDir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const file = path.join(entry.parentPath, entry.name);
  if (/^\.env|\.map$|\.tsx?$|\.log$/.test(entry.name))
    problems.push(`${file} does not belong in the package`);
  if (!/\.(js|json|html|css)$/.test(entry.name)) continue;
  const text = fs.readFileSync(file, "utf8");
  for (const [pattern, what] of FORBIDDEN) {
    // The match itself is not printed: it could be a key
    if (pattern.test(text)) problems.push(`${file} contains ${what}`);
  }
}
const optional = manifest.optional_host_permissions ?? [];
if (
  manifest.host_permissions ||
  manifest.content_scripts ||
  optional.some((o) => /^(<all_urls>|\*|https?:\/\/\*)/.test(o))
) {
  problems.push("manifest.json asks for access to all websites");
}
if (manifest.version !== rootPkg.version)
  problems.push(`the build is v${manifest.version}, not v${rootPkg.version}; run \`pnpm build\``);
if (problems.length > 0) {
  console.error(`Not packaged:\n- ${problems.join("\n- ")}`);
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
const outFile = path.join(releaseDir, `tweako-ai-v${rootPkg.version}-unlisted-beta.zip`);
fs.copyFileSync(zipFiles[0], outFile);

const stat = fs.statSync(outFile);
console.log(`Packaged Tweako AI v${rootPkg.version} -> ${outFile} (${stat.size} bytes)`);
