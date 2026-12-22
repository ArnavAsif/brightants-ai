import fs from "node:fs";
import { VERSION_FILES, VERSION_PATTERN } from "./version-files.mjs";

const expected = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
let mismatch = false;
for (const file of VERSION_FILES) {
  const found = [...fs.readFileSync(file, "utf8").matchAll(VERSION_PATTERN)].map((m) => m[2]);
  if (found.length === 0 || found.some((version) => version !== expected)) {
    console.error(`Version mismatch in ${file}: expected ${expected}, found ${found.join(", ") || "none"}`);
    mismatch = true;
  }
}

if (mismatch) process.exit(1);
console.log(`All apps, the extension manifest and the docs match version ${expected}.`);
