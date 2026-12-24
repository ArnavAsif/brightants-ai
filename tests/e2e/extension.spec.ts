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

test("the panel shows only what fits the element, and Deselect gives the page back", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  const modes = panel.getByRole("group", { name: "Mode" }).getByRole("button");
  await expect(modes).toHaveText(["Select", "Deselect"]);
  const content = () => panel.getByRole("tab", { name: "Content" }).click();

  await page.locator("#hero-img").click();
  await content();
  await expect(panel.getByRole("heading", { name: "Image", exact: true })).toBeVisible();
  await expect(panel.getByRole("textbox", { name: "Text", exact: true })).toHaveCount(0);

  await page.locator("#products").click({ position: { x: 4, y: 4 } });
  await content();
  await expect(panel.getByText("This is a container.")).toBeVisible();
  await expect(panel.getByRole("heading", { name: "Background image" })).toBeVisible();
  await expect(panel.getByRole("textbox", { name: "Text", exact: true })).toHaveCount(0);

  await page.locator("#hero-title").click();
  await content();
  await expect(panel.getByRole("textbox", { name: "Text", exact: true })).toHaveValue("Ship Client Website Revisions Live");

  await modes.filter({ hasText: "Deselect" }).click();
  await expect(panel.getByText("Selecting is off")).toBeVisible();
  await page.click("#cart-btn");
  await expect(page.locator("#cart-count")).toHaveText("1");
  await expect(panel.getByText("Selecting is off")).toBeVisible();
});

test("a background can be a gradient, see-through or gone, and undo brings it back", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  const card = page.locator('[data-testid="product-card-1"]');
  await card.click({ position: { x: 4, y: 4 } });
  await panel.getByRole("tab", { name: "Style" }).click();
  const css = (prop: string) => card.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
  const fill = panel.getByRole("group", { name: "Background", exact: true });

  await fill.getByLabel("Background opacity").fill("50");
  await panel.keyboard.press("Enter");
  await expect.poll(() => css("background-color")).toBe("rgba(248, 250, 252, 0.5)");

  await fill.getByRole("button", { name: "Pick background" }).click();
  await fill.getByRole("button", { name: "Linear", exact: true }).click();
  await expect.poll(() => css("background-image")).toContain("linear-gradient(90deg");
  await fill.getByLabel("Stop 2 hex").fill("ff0000");
  await panel.keyboard.press("Enter");
  await expect.poll(() => css("background-image")).toContain("rgb(255, 0, 0) 100%");
  await fill.getByLabel("Stop 2 opacity").fill("40");
  await panel.keyboard.press("Enter");
  await expect.poll(() => css("background-image")).toContain("rgba(255, 0, 0, 0.4) 100%");

  // Dragging a stop is one step in the history, however far it goes
  const pin = fill.getByRole("button", { name: "Color stop at 100%" });
  const box = (await pin.boundingBox())!;
  await panel.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await panel.mouse.down();
  await panel.mouse.move(box.x - 40, box.y + 5, { steps: 5 });
  await panel.mouse.move(box.x - 80, box.y + 5, { steps: 5 });
  await panel.mouse.up();
  await expect.poll(() => css("background-image")).not.toContain("100%");
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => css("background-image")).toContain("rgba(255, 0, 0, 0.4) 100%");

  await fill.getByRole("button", { name: "Add a color" }).click();
  await expect(fill.getByRole("listitem")).toHaveCount(3);
  await fill.getByRole("button", { name: "Turn by 45 degrees" }).click();
  await expect.poll(() => css("background-image")).toContain("135deg");

  await fill.getByRole("button", { name: "Make it transparent" }).click();
  await expect.poll(() => css("background-image")).toBe("none");
  await expect.poll(() => css("background-color")).toBe("rgba(0, 0, 0, 0)");
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => css("background-image")).toContain("135deg");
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
  await expect.poll(() => worker.evaluate(() => chrome.runtime.onMessage.hasListeners())).toBe(true);
  await extensions.close();
  // The old copy goes as soon as the page is used again, not only after the next click on the icon
  await page.bringToFront();
  await page.mouse.move(200, 200);
  await expect(page.locator("#webmorph-ai-shadow-host")).toHaveCount(0);

  panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  // One toolbar: the copy from before the update has cleaned up after itself
  await expect(page.locator("#webmorph-ai-shadow-host")).toHaveCount(1);
});

/** Which kinds of panel are open. */
const places = () =>
  browser.worker.evaluate(async () =>
    (await chrome.runtime.getContexts({})).map((c) => c.contextType as string).filter((c) => c !== "BACKGROUND"),
  );

test("the icon opens a popup, and a side panel shows only on the tab it was opened for", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  await browser.clickIcon(page);
  await expect.poll(places).toEqual(["POPUP"]);
  // Its height depends on the screen, but the panel always fills it exactly
  const fills = `((app) => app.offsetWidth === 420 && app.offsetHeight === innerHeight && innerHeight > 500)`;
  await expect
    .poll(() => browser.runIn("place=popup", `${fills}(document.querySelector(".wm-app") ?? {})`))
    .toBe(true);
  // Chrome closes the popup when it asks for access to a provider, which would lose the key
  await browser.runIn("place=popup", `document.querySelector('nav [aria-label="Settings"]').click()`);
  await expect.poll(() => browser.runIn("place=popup", "document.body.innerText")).toContain("Open the side panel");
  expect(await browser.runIn("place=popup", `document.querySelectorAll("input[type=password]").length`)).toBe(0);

  await browser.moveTo("place=popup", "Right side");
  await expect.poll(places).toEqual(["SIDE_PANEL"]);
  const visible = () => browser.runIn("place=side", "document.visibilityState");
  await expect.poll(visible).toBe("visible");
  const activate = `document.querySelector('[title="Activate Editor"]')`;
  await expect.poll(() => browser.runIn("place=side", `Boolean(${activate})`)).toBe(true);
  await browser.runIn("place=side", `${activate}.click()`);
  await expect(page.locator("#webmorph-ai-shadow-host")).toHaveCount(1);

  // Another tab: no side panel there, and the hidden one keeps to its own page
  const other = await browser.context.newPage();
  await other.goto(`${site.url}other`);
  await other.bringToFront();
  await expect.poll(visible).toBe("hidden");
  expect(
    await browser.runIn("place=side", `chrome.runtime.sendMessage({ type: "GET_EDITOR_STATE" }).then((r) => r.data.url)`),
  ).toBe(site.url);
  // What is changed in one panel counts in the others
  await browser.worker.evaluate(() => chrome.storage.local.set({ brightants_settings_v1: { locale: "bn" } }));
  await expect.poll(() => browser.runIn("place=side", "document.body.innerText")).toContain("BrightAnts-এর তৈরি");

  await page.bringToFront();
  await expect.poll(visible).toBe("visible");
});

test("a window opened from the side panel comes to the front", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  await browser.clickIcon(page);
  await browser.moveTo("place=popup", "Right side");
  await expect.poll(places).toEqual(["SIDE_PANEL"]);
  // A test browser without a screen has no real focus, so this checks what decides it: the side panel is gone first
  await browser.worker.evaluate(() => {
    const create = chrome.windows.create.bind(chrome.windows) as (o: chrome.windows.CreateData) => Promise<unknown>;
    Object.assign(chrome.windows, {
      create: async (options: chrome.windows.CreateData) => {
        const open = await chrome.runtime.getContexts({});
        const openBefore = open.map((c) => c.contextType as string).filter((c) => c !== "BACKGROUND");
        Object.assign(globalThis, { openBefore });
        return create(options);
      },
    });
  });
  await browser.moveTo("place=side", "Separate window");
  await expect.poll(places).toEqual(["TAB"]);
  expect(await browser.worker.evaluate(() => (globalThis as { openBefore?: string[] }).openBefore)).toEqual([]);
});

test("the panel docks left and under the page, follows links inside the same site only, and moves on from there", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const dock = page.locator('html > [data-webmorph-ui="true"]');
  const docked = (place: string) => page.frames().find((f) => f.url().includes(`place=${place}`));
  const pick = async (from: string, label: string) => {
    await docked(from)!.getByRole("button", { name: "Panel position" }).click();
    await docked(from)!.getByRole("menuitemradio", { name: label }).click();
  };
  const margin = (side: string) => page.evaluate((s) => document.documentElement.style.getPropertyValue(`margin-${s}`), side);

  await browser.clickIcon(page);
  await browser.moveTo("place=popup", "Left side");
  await expect.poll(() => Boolean(docked("left"))).toBe(true);
  // The docked panel itself: Chrome counts it as part of the tab
  await expect.poll(places).toEqual(["TAB"]);
  expect(await margin("left")).toBe("380px");
  await docked("left")!.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(docked("left")!.getByText("To keep your key away from the website")).toBeVisible();

  await pick("left", "Under the page");
  await expect.poll(() => Boolean(docked("bottom"))).toBe(true);
  await expect(dock).toHaveCount(1);
  expect([await margin("left"), await margin("bottom")]).toEqual(["", "350px"]);

  await page.goto(`${site.url}second`);
  await expect(dock).toHaveCount(1);
  await expect.poll(() => Boolean(docked("bottom"))).toBe(true);
  // Only one panel for a tab: the browser's own replaces the docked one, and the other way round
  await pick("bottom", "Right side");
  await expect.poll(places).toEqual(["SIDE_PANEL"]);
  await expect(dock).toHaveCount(0);
  await browser.moveTo("place=side", "Left side");
  await expect(dock).toHaveCount(1);
  await expect.poll(places).toEqual(["TAB"]);

  await page.goto(site.url.replace("127.0.0.1", "localhost"));
  await page.waitForTimeout(500);
  await expect(dock).toHaveCount(0);
});

test("closing the panel turns the editor off, moving it does not", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const editor = page.locator("#webmorph-ai-shadow-host");
  const start = async (place: string) => {
    const button = `document.querySelector('[title="Activate Editor"]')`;
    await expect.poll(() => browser.runIn(place, `Boolean(${button})`)).toBe(true);
    await browser.runIn(place, `${button}.click()`);
    await expect(editor).toHaveCount(1);
  };
  // Long enough for a closing panel to have had its effect
  const staysOn = async () => {
    await page.waitForTimeout(700);
    await expect(editor).toHaveCount(1);
  };

  // The popup closes by itself at the first click on the page; only its own close button means "done"
  await browser.clickIcon(page);
  await start("place=popup");
  await browser.runIn("place=popup", "setTimeout(() => window.close())");
  await expect.poll(places).toEqual([]);
  await staysOn();
  await browser.clickIcon(page);
  const close = `document.querySelector('[aria-label="Close panel"]')`;
  await expect.poll(() => browser.runIn("place=popup", `Boolean(${close})`)).toBe(true);
  await browser.runIn("place=popup", `setTimeout(() => ${close}.click())`);
  await expect(editor).toHaveCount(0);
  await expect.poll(places).toEqual([]);

  await browser.clickIcon(page);
  await browser.moveTo("place=popup", "Right side");
  await start("place=side");
  await browser.moveTo("place=side", "Left side");
  const docked = () => page.frames().find((f) => f.url().includes("place=left"));
  await expect.poll(() => Boolean(docked())).toBe(true);
  await staysOn();

  // Two messages at once can add the script to a page twice; the first copy has to go on working
  await browser.worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, windowType: "normal" });
    await chrome.scripting.executeScript({ target: { tabId: tab!.id! }, files: ["content-scripts/content.js"] });
  });
  // The box around the element under the mouse goes when the mouse goes to the panel
  const box = page.locator("#webmorph-ai-shadow-host .wm-hover");
  await page.locator("#hero-title").hover();
  await expect(box).toBeVisible();
  await page.mouse.move(100, 700, { steps: 5 });
  await expect(box).toBeHidden();

  const opened = browser.context.waitForEvent("page");
  await docked()!.getByRole("button", { name: "Panel position" }).click();
  await docked()!.getByRole("menuitemradio", { name: "Separate window" }).click();
  const win = await opened;
  await expect(win.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await staysOn();
  await win.close();
  await expect(editor).toHaveCount(0);

  // Chrome's own close button on its side panel, which the panel itself never hears about
  await browser.clickIcon(page);
  await browser.moveTo("place=popup", "Right side");
  await start("place=side");
  await browser.worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, windowType: "normal" });
    await chrome.sidePanel.setOptions({ tabId: tab!.id!, enabled: false });
  });
  await expect(editor).toHaveCount(0);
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
  await expect(panel.getByRole("img", { name: "টুইকো" })).toBeVisible();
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
