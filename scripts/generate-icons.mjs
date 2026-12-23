// Usage: node scripts/generate-icons.mjs. Draws the extension icons from apps/website/public/icon.svg.
import fs from "node:fs";
import { chromium } from "@playwright/test";

const svg = fs.readFileSync("apps/website/public/icon.svg").toString("base64");
const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  // The Chrome Web Store asks for 96x96 artwork inside the 128 icon; the small ones need every pixel
  const art = size === 128 ? 96 : size;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<body style="margin:0;height:100vh;display:grid;place-items:center"><img width="${art}" height="${art}" src="data:image/svg+xml;base64,${svg}">`,
  );
  await page.screenshot({
    path: `apps/extension/public/icon/icon-${size}.png`,
    omitBackground: true,
  });
}
await browser.close();
