/** Every file that states the current version, as `version: "x"`, `"version": "x"` or `Version**: \`x\``. */
export const VERSION_FILES = [
  "package.json",
  "apps/extension/package.json",
  "apps/api/package.json",
  "apps/dashboard/package.json",
  "apps/local-bridge/package.json",
  "apps/mcp-server/package.json",
  "apps/website/package.json",
  "apps/extension/wxt.config.ts",
  "apps/api/src/app.ts",
  "apps/local-bridge/src/bridge.ts",
  "apps/mcp-server/src/index.ts",
  "docs/VERCEL_DEPLOYMENT.md",
  "IMPLEMENTATION_STATUS.md",
  "README.md",
];

export const VERSION_PATTERN = /(version(?:"|\*\*)?: ?["`])(\d+\.\d+\.\d+)(?=["`])/gi;
