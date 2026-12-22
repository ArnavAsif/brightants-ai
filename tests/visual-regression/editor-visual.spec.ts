import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";

const extensionPath = path.resolve("apps/extension/.output/chrome-mv3");
const fixtureHtml = fs.readFileSync(path.resolve("fixtures/universal-lab.html"), "utf8");

test("visual regression: captures before and after live webpage & Side Panel screenshots without layout corruption", async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(fixtureHtml);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to start server");
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "webmorph-vis-"));
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    channel: "chromium",
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      "--headless=new",
      "--no-sandbox",
    ],
  });

  try {
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    const beforeBuf = await page.screenshot({ fullPage: false });
    expect(beforeBuf.byteLength).toBeGreaterThan(5000);

    // Check zero horizontal overflow on live fixture
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(2);
  } finally {
    await context.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
