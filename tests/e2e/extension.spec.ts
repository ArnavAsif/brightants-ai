import { expect, test } from "@playwright/test";
import { launch, serveSite, type Browser, type Site } from "./harness.js";

let site: Site;
let browser: Browser;
test.beforeAll(async () => {
  site = await serveSite();
});
test.afterAll(() => site.close());
test.beforeEach(async () => {
  browser = await launch();
});
test.afterEach(() => browser.close());

test("stays out of every page until its icon is clicked there", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const canReach = () =>
    browser.worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return chrome.scripting.executeScript({ target: { tabId: tab!.id! }, func: () => 1 }).then(
        () => true,
        () => false,
      );
    });
  expect(await canReach()).toBe(false);
  expect(await browser.worker.evaluate(() => chrome.permissions.getAll())).toMatchObject({
    origins: [],
  });

  await browser.clickIcon(page);
  await expect.poll(canReach).toBe(true);
  // By default the click opens Chrome's side panel
  await expect
    .poll(() =>
      browser.worker.evaluate(async () =>
        (await chrome.runtime.getContexts({})).map((c) => c.contextType as string),
      ),
    )
    .toContain("SIDE_PANEL");

  // Another website needs its own click
  await page.goto(site.url.replace("127.0.0.1", "localhost"));
  expect(await canReach()).toBe(false);
});

test("edits by hand without any key or network request, with undo and redo", async () => {
  const requests: string[] = [];
  browser.context.on("request", (r) => requests.push(r.url()));
  const page = await browser.context.newPage();
  const errors: string[] = [];
  await page.goto(site.url);
  await page.click("#cart-btn");
  await expect(page.locator("#cart-count")).toHaveText("1");

  const panel = await browser.openPanel(page);
  panel.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  panel.on("pageerror", (e) => errors.push(e.message));
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();

  const title = page.locator("#hero-title");
  await title.click();
  await expect(panel.getByRole("tab", { name: "Advanced" })).toBeVisible();
  const size = () => title.evaluate((el) => getComputedStyle(el).fontSize);
  const before = await size();
  await panel.getByLabel("Font size").fill("77px");
  await panel.keyboard.press("Enter");
  await expect.poll(size).toBe("77px");
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect.poll(size).toBe(before);
  await panel.getByRole("button", { name: "Redo" }).click();
  await expect.poll(size).toBe("77px");

  // Chrome stops the background worker when it is idle; editing has to survive that
  const cdp = await browser.context.newCDPSession(panel);
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.stopAllWorkers");
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect.poll(size).toBe(before);

  // The real site is untouched
  await page.reload();
  expect(await size()).toBe(before);

  expect(errors).toEqual([]);
  // The last one is a picture in the test page itself
  const own = [site.url, "chrome-extension://", "data:", "blob:", "https://example.com/hero.png"];
  expect(requests.filter((url) => !own.some((start) => url.startsWith(start)))).toEqual([]);
});

test("keeps working on an open page after the extension is updated", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  let panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(page.locator("#webmorph-ai-shadow-host")).toHaveCount(1);

  const restarted = browser.context.waitForEvent("serviceworker");
  const extensions = await browser.context.newPage();
  await extensions.goto("chrome://extensions");
  await extensions.evaluate(async (id) => {
    // Chrome's own page for this; not in the public API types
    const api = (
      chrome as unknown as {
        developerPrivate: Record<string, (...args: unknown[]) => Promise<unknown>>;
      }
    ).developerPrivate;
    await api["updateProfileConfiguration"]!({ inDeveloperMode: true });
    await api["reload"]!(id);
  }, browser.id);
  const worker = await restarted;
  // Chrome drops a click that comes before the new worker listens for it
  await expect.poll(() => worker.evaluate(() => chrome.action.onClicked.hasListeners())).toBe(true);
  await extensions.close();

  const opened = browser.context.waitForEvent("page");
  await expect(() => browser.clickIcon(page)).toPass({ timeout: 5000 });
  panel = await opened;
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  // One toolbar: the copy from before the update has cleaned up after itself
  await expect(page.locator("#webmorph-ai-shadow-host")).toHaveCount(1);
});

test("a panel docked in the page follows links inside the same site only", async () => {
  await browser.worker.evaluate(async () => {
    await chrome.storage.local.set({ brightants_panel_dock: "right" });
    await chrome.sidePanel.setOptions({ enabled: false, path: "sidepanel.html" });
  });
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const dock = page.locator('html > [data-webmorph-ui="true"]');
  await browser.clickIcon(page);
  await expect(dock).toHaveCount(1);
  const docked = () => page.frames().find((f) => f.url().includes("sidepanel.html"));
  await expect.poll(() => Boolean(docked())).toBe(true);
  await docked()!.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(docked()!.getByText("To keep your key away from the website")).toBeVisible();

  await page.goto(`${site.url}second`);
  await expect(dock).toHaveCount(1);
  await page.goto(site.url.replace("127.0.0.1", "localhost"));
  await page.waitForTimeout(500);
  await expect(dock).toHaveCount(0);
});

test("settings, languages, styles and the built-in privacy pages work", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const panel = await browser.openPanel(page);

  const looks = await panel.getByTitle("Activate Editor").evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, color: cs.color };
  });
  expect(["rgba(0, 0, 0, 0)", "rgb(240, 240, 240)", looks.color]).not.toContain(looks.bg);

  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await panel.getByLabel("AI provider").selectOption("anthropic");
  await expect(panel.getByText("Not connected")).toBeVisible();
  await expect(panel.locator("body")).not.toContainText(/localhost|127\.0\.0\.1|gateway/i);

  await panel.reload();
  await panel.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(panel.getByLabel("AI provider")).toHaveValue("anthropic");

  const opened = browser.context.waitForEvent("page");
  await panel.getByRole("button", { name: "Privacy policy" }).click();
  const policy = await opened;
  await expect(policy.getByRole("heading", { name: "Privacy policy" })).toBeVisible();
  await expect(policy.getByRole("heading", { name: "Chrome Web Store Limited Use" })).toBeVisible();

  await panel.getByRole("button", { name: "Switch Language" }).click();
  await expect(panel.getByRole("img", { name: "টুইকো এআই" })).toBeVisible();
  await expect(panel.getByText("BrightAnts-এর তৈরি")).toBeVisible();
});

test("device preview and the change report work without access to all websites", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const panel = await browser.openPanel(page);
  const openTab = (name: string) =>
    panel.getByRole("navigation").getByRole("button", { name, exact: true }).click();
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await page.locator("#hero-title").click();
  await panel.getByLabel("Font size").fill("61px");
  await panel.keyboard.press("Enter");
  await expect(panel.getByTitle("Undo")).toBeEnabled();

  await openTab("History");
  const opened = browser.context.waitForEvent("page");
  await panel.getByRole("button", { name: "Create report" }).click();
  const report = await opened;
  await expect(report.getByRole("img").first()).toBeVisible();
  await expect(report.locator("body")).toContainText("61px");
  await report.close();

  await openTab("Devices");
  await panel.getByRole("button", { name: /390/ }).first().click();
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(390);
  await panel.close();
  // Chrome's debugging bar must not stay behind
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeGreaterThan(1000);
});
