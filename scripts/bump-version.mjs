// Usage: pnpm bump [patch|minor|major] "What changed" ["Another change"]
import fs from "node:fs";
import { VERSION_FILES, VERSION_PATTERN } from "./version-files.mjs";

const args = process.argv.slice(2);
const level = ["patch", "minor", "major"].includes(args[0]) ? args.shift() : "patch";
const notes = args.map((note) => note.trim()).filter(Boolean);
if (notes.length === 0) {
  console.error('Say what changed: pnpm bump [patch|minor|major] "What changed"');
  process.exit(1);
}

const current = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
const [major, minor, patch] = current.split(".").map(Number);
const next = { major: `${major + 1}.0.0`, minor: `${major}.${minor + 1}.0`, patch: `${major}.${minor}.${patch + 1}` }[level];
const date = new Date().toLocaleDateString("en-CA");

/** Inserts text right after the first match, keeping the file's own line endings. */
function insertAfter(content, anchor, text) {
  const at = content.search(anchor);
  if (at === -1) throw new Error(`Cannot find ${anchor}`);
  const end = content.indexOf("\n", at) + 1;
  return content.slice(0, end) + (content.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text) + content.slice(end);
}

const updated = new Map(
  VERSION_FILES.map((file) => [file, fs.readFileSync(file, "utf8").replace(VERSION_PATTERN, `$1${next}`)]),
);
const row = `| ${next} | ${date} | ${notes.join("; ").replaceAll("|", "\\|")} |\n`;
updated.set("README.md", insertAfter(updated.get("README.md"), /^\| --- \| --- \| --- \|/m, row));
updated.set(
  "CHANGELOG.md",
  insertAfter(
    fs.readFileSync("CHANGELOG.md", "utf8"),
    /^All notable changes/m,
    `\n## [${next}] - ${date}\n\n${notes.map((note) => `- ${note}\n`).join("")}`,
  ),
);

for (const [file, content] of updated) fs.writeFileSync(file, content);
console.log(`${current} -> ${next}. Now run \`pnpm build\` and reload the extension.`);
