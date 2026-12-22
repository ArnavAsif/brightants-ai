import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, expect, test } from "@playwright/test";

const extensionPath = path.resolve("apps/extension/.output/chrome-mv3");
const fixtureHtml = fs.readFileSync(path.resolve("fixtures/universal-lab.html"), "utf8");

test.describe("BrightAnts AI Chrome Extension E2E", () => {
  let server: http.Server;
  let baseUrl: string;

  test.beforeAll(async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(fixtureHtml);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to start fixture server");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  test("loads built MV3 extension in Chromium, opens Side Panel, switches EN/BN i18n, and interacts with live fixture", async () => {
    expect(fs.existsSync(path.join(extensionPath, "manifest.json"))).toBe(true);

    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "webmorph-pw-"));
    const launchOpts: Parameters<typeof chromium.launchPersistentContext>[1] = {
      headless: false,
      channel: "chromium",
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        "--headless=new",
        "--no-sandbox",
      ],
    };

    const context = await chromium.launchPersistentContext(userDataDir, launchOpts);
    try {
      // Wait for MV3 service worker to register and extract extension ID
      let [serviceWorker] = context.serviceWorkers();
      if (!serviceWorker) {
        serviceWorker = await context.waitForEvent("serviceworker", { timeout: 15000 });
      }
      const extensionId = new URL(serviceWorker.url()).host;
      expect(extensionId).toBeTruthy();

      // Open live website fixture
      const sitePage = await context.newPage();
      await sitePage.goto(baseUrl, { waitUntil: "domcontentloaded" });
      await expect(sitePage.locator("#hero-title")).toContainText("Ship Client Website Revisions Live");

      // Verify existing site cart interaction still works untouched
      await sitePage.click("#cart-btn");
      await expect(sitePage.locator("#cart-count")).toHaveText("1");

      // Open Extension Side Panel page directly and verify UI & EN/BN i18n
      const panelPage = await context.newPage();
      await panelPage.goto(`chrome-extension://${extensionId}/sidepanel.html`, {
        waitUntil: "domcontentloaded",
      });
      await expect(panelPage.getByText("BrightAnts AI")).toBeVisible();

      // Regression check: verify WmButton primary & secondary styles from @webmorph/ui are compiled by Tailwind v4
      const editBtnBg = await panelPage.getByTitle("Activate Editor").evaluate((el) => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, color: cs.color };
      });
      expect(editBtnBg.bg).not.toBe("rgba(0, 0, 0, 0)");
      expect(editBtnBg.bg).not.toBe("rgb(240, 240, 240)");
      expect(editBtnBg.bg).not.toBe(editBtnBg.color);

      // Switch to AI tab and verify secondary WmButton (Voice Prompt) is dark-styled, not white-on-white
      await panelPage.getByRole("button", { name: "AI", exact: true }).click();
      const voiceBtnStyle = await panelPage.getByTitle("Voice Prompt").evaluate((el) => {
        const cs = getComputedStyle(el);
        return { bg: cs.backgroundColor, color: cs.color };
      });
      expect(voiceBtnStyle.bg).not.toBe("rgb(240, 240, 240)");
      expect(voiceBtnStyle.bg).not.toBe("rgb(255, 255, 255)");
      expect(voiceBtnStyle.bg).not.toBe(voiceBtnStyle.color);

      // Verify AI Gateway HTTPS URL persists across Side Panel reload / browser restart
      await panelPage.getByRole("button", { name: "Diag", exact: true }).click();
      const gatewayInput = panelPage.getByPlaceholder(
        "https://your-api.vercel.app or http://127.0.0.1:8787",
      );
      await gatewayInput.fill("https://brightants-ai-api.vercel.app");
      await panelPage.reload({ waitUntil: "domcontentloaded" });
      await panelPage.getByRole("button", { name: "Diag", exact: true }).click();
      await expect(
        panelPage.getByPlaceholder("https://your-api.vercel.app or http://127.0.0.1:8787"),
      ).toHaveValue("https://brightants-ai-api.vercel.app");

      // Toggle Bangla i18n
      await panelPage.getByRole("button", { name: "Switch Language" }).click();
      await expect(panelPage.getByText("ব্রাইটঅ্যান্টস এআই")).toBeVisible();
    } finally {
      await context.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
