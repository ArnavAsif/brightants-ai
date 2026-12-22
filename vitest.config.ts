import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

const packagesDir = path.resolve("packages");
const alias: Record<string, string> = {};
for (const dir of fs.readdirSync(packagesDir)) {
  const pkgJsonPath = path.join(packagesDir, dir, "package.json");
  if (!fs.existsSync(pkgJsonPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8")) as { name?: string };
  if (pkg.name) {
    alias[pkg.name] = path.join(packagesDir, dir, "dist/index.js");
  }
}

export default defineConfig({
  resolve: { alias },
  test: {
    globals: true,
    environment: "happy-dom",
    include: [
      "tests/unit/**/*.test.ts",
      "tests/integration/**/*.test.ts",
      "tests/compatibility/**/*.test.ts",
      "tests/security/**/*.test.ts",
      "tests/performance/**/*.test.ts",
    ],
    testTimeout: 15000,
  },
});
