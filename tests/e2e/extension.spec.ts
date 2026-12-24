import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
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
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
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
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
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

test("plain controls place, size and arrange things, and a slider shows its effect before it is let go", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  const tab = (name: string) => panel.getByRole("tab", { name }).click();
  const box = (selector: string) => page.locator(selector).evaluate((el) => el.getBoundingClientRect().toJSON());
  const css = (selector: string, prop: string) =>
    page.locator(selector).evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
  const drag = async (name: string, to: number) => {
    const area = (await panel.getByRole("slider", { name, exact: true }).boundingBox())!;
    await panel.mouse.move(area.x + 8, area.y + area.height / 2);
    await panel.mouse.down();
    await panel.mouse.move(area.x + area.width * to, area.y + area.height / 2, { steps: 4 });
  };

  // Narrower first, then to every side of the room it has
  await page.locator("#hero-title").click();
  await tab("Layout");
  const place = panel.getByRole("group", { name: "Place on the page" });
  await expect(place.getByRole("button", { name: "Center" })).toBeDisabled();
  await panel.getByRole("button", { name: "Half" }).click();
  await place.getByRole("button", { name: "Right" }).click();
  await expect(place.getByRole("button", { name: "Right" })).toHaveAttribute("aria-pressed", "true");
  const room = await page.locator("#hero-title").evaluate((el) => {
    const holder = el.parentElement!;
    const style = getComputedStyle(holder);
    const edge = holder.getBoundingClientRect();
    return { left: edge.left + parseFloat(style.paddingLeft), right: edge.right - parseFloat(style.paddingRight) };
  });
  expect((await box("#hero-title")).right).toBeCloseTo(room.right, 0);
  await place.getByRole("button", { name: "Center" }).click();
  await expect(place.getByRole("button", { name: "Center" })).toHaveAttribute("aria-pressed", "true");
  const middle = await box("#hero-title");
  expect((middle.left + middle.right) / 2).toBeCloseTo((room.left + room.right) / 2, 0);
  await panel.getByRole("button", { name: "Move right" }).click();
  await expect.poll(async () => (await box("#hero-title")).left - middle.left).toBeCloseTo(10, 0);

  // A page that fades its changes must not confuse the numbers in the panel
  const card = '[data-testid="product-card-1"]';
  await page.locator(card).evaluate((el) => (el.style.transition = "all 1s"));
  await page.locator(card).click({ position: { x: 4, y: 4 } });
  await tab("Style");
  const undo = panel.getByRole("button", { name: "Undo" });
  await drag("Rounded corners", 0.6);
  await expect.poll(async () => parseFloat(await css(card, "border-radius"))).toBeGreaterThan(40);
  expect(await page.locator(card).evaluate((el) => el.style.borderRadius)).toBe("");
  await panel.mouse.up();
  await expect.poll(() => page.locator(card).evaluate((el) => parseFloat(el.style.borderRadius))).toBeGreaterThan(40);
  await expect(page.locator("[data-webmorph-trial]")).toHaveCount(0);
  await undo.click();
  await expect.poll(() => css(card, "border-radius")).toBe("10px");

  await panel.getByRole("group", { name: "Shadow" }).getByRole("button", { name: "Glow" }).click();
  await panel.getByLabel("Shadow intensity value").fill("80");
  await panel.keyboard.press("Enter");
  await expect.poll(() => css(card, "box-shadow")).toBe("rgba(37, 99, 235, 0.6) 0px 0px 48px 0px");
  await panel.getByRole("group", { name: "Border line" }).getByRole("button", { name: "Dashed" }).click();
  await panel.getByLabel("Border color hex").fill("ff0000");
  await panel.keyboard.press("Enter");
  await expect.poll(() => css(card, "border")).toBe("1px dashed rgb(255, 0, 0)");

  await tab("Layout");
  const before = await box(card);
  await panel.getByRole("button", { name: "Later" }).click();
  await expect.poll(async () => (await box(card)).left).toBeGreaterThan(before.left + 100);
  await panel.getByRole("group", { name: "Arrange" }).getByRole("button", { name: "Side by side" }).click();
  await expect.poll(async () => (await box(`${card} h3`)).top - (await box(`${card} p`)).top).toBeLessThan(5);
});

test("an icon has its own colors, and a font can be picked from a list or typed", async () => {
  const page = await browser.context.newPage();
  const asked: Array<{ url: string; referer?: string }> = [];
  let allowed = true;
  await browser.context.route("https://fonts.googleapis.com/**", (route) => {
    asked.push({ url: route.request().url(), referer: route.request().headers()["referer"] });
    return allowed
      ? route.fulfill({
          contentType: "text/css",
          body: `@font-face{font-family:Poppins;src:url(https://fonts.gstatic.com/a.woff2)}`,
        })
      : route.abort();
  });
  await browser.context.route("https://fonts.gstatic.com/**", (route) =>
    route.fulfill({ path: "apps/website/public/fonts/anybody.woff2", headers: { "access-control-allow-origin": "*" } }),
  );
  await page.goto(site.url);
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();

  const icon = (await page.locator("#hero-cta svg").boundingBox())!;
  await page.mouse.click(icon.x + icon.width / 2, icon.y + icon.height / 2);
  await panel.getByRole("tab", { name: "Content" }).click();
  await panel.getByLabel("Color hex").fill("ffcc00");
  await panel.keyboard.press("Enter");
  const path = page.locator("#hero-cta path");
  await expect.poll(() => path.evaluate((el) => getComputedStyle(el).stroke)).toBe("rgb(255, 204, 0)");

  await page.locator("#hero-title").click();
  await panel.getByRole("tab", { name: "Style" }).click();
  const font = panel.getByRole("group", { name: "Font" });
  const family = () => page.locator("#hero-title").evaluate((el) => getComputedStyle(el).fontFamily);
  await font.getByRole("button").first().click();
  expect(asked).toEqual([]);
  await font.getByLabel("Search or type a font name").fill("popp");
  await font.getByRole("button", { name: "Poppins" }).click();
  await expect.poll(family).toBe("Poppins, sans-serif");
  await expect.poll(() => page.evaluate(() => document.fonts.check("16px Poppins"))).toBe(true);
  expect(asked).toHaveLength(1);
  expect(asked[0]!.referer).toBeUndefined();

  allowed = false;
  await font.getByRole("button").first().click();
  await font.getByLabel("Search or type a font name").fill("lora");
  await panel.keyboard.press("Enter");
  await expect(font.getByRole("alert")).toContainText("Lora could not be loaded");

  await font.getByRole("button").first().click();
  await font.getByLabel("Search or type a font name").fill("My Brand Font");
  await panel.keyboard.press("Enter");
  await expect.poll(family).toBe('"My Brand Font", sans-serif');
  expect(asked).toHaveLength(2);

  await panel.getByRole("navigation").getByRole("button", { name: "AI", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "AI is not connected yet" })).toBeVisible();
  await panel.getByRole("button", { name: "Connect AI" }).click();
  await expect(panel.getByLabel("AI provider")).toBeVisible();
});

test("keeps working on an open page after the extension is updated", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  let panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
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

test("the icon opens the panel on the right, only on that tab, and leaves it alone when it is already open", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  await browser.clickIcon(page);
  await expect.poll(places).toEqual(["SIDE_PANEL"]);
  const visible = () => browser.runIn("place=side", "document.visibilityState");
  await expect.poll(visible).toBe("visible");
  const activate = `document.querySelector('[title="Activate Editor"]')`;
  await expect.poll(() => browser.runIn("place=side", `Boolean(${activate})`)).toBe(true);
  await browser.runIn("place=side", `${activate}.click()`);
  await expect(page.locator("#webmorph-ai-shadow-host")).toHaveCount(1);

  await browser.runIn("place=side", "window.sameCopy = true");
  await browser.clickIcon(page);
  await page.waitForTimeout(500);
  expect(await browser.runIn("place=side", "window.sameCopy")).toBe(true);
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
  await browser.moveTo("place=side", "Left side");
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

  const close = `document.querySelector('[aria-label="Close panel"]')`;
  await browser.clickIcon(page);
  await start("place=side");
  await browser.runIn("place=side", `setTimeout(() => ${close}.click())`);
  await expect(editor).toHaveCount(0);
  await expect.poll(places).toEqual([]);

  await browser.clickIcon(page);
  await start("place=side");
  await browser.moveTo("place=side", "Left side");
  const docked = () => page.frames().find((f) => f.url().includes("place=left"));
  await expect.poll(() => Boolean(docked())).toBe(true);
  await staysOn();
  // The icon does not open a second panel next to one the user put elsewhere
  await browser.clickIcon(page);
  await staysOn();
  await expect.poll(places).toEqual(["TAB"]);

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
  await browser.clickIcon(page);
  await staysOn();
  await expect.poll(places).toEqual(["TAB"]);
  await win.close();
  await expect(editor).toHaveCount(0);

  // Chrome's own close button on its side panel, which the panel itself never hears about
  await browser.clickIcon(page);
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

test("what is typed shows at once, a number needs no unit, and it is one step in the history", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  const title = page.locator("#hero-title");
  const size = () => title.evaluate((el) => getComputedStyle(el).fontSize);
  const before = await size();
  await title.click();

  await panel.getByRole("tab", { name: "Style" }).click();
  const field = panel.getByLabel("Font size");
  await field.fill("");
  await field.pressSequentially("61");
  await expect.poll(size).toBe("61px");
  expect(await title.evaluate((el) => (el as HTMLElement).style.fontSize)).toBe("");
  await field.blur();
  await expect.poll(() => title.evaluate((el) => (el as HTMLElement).style.fontSize)).toBe("61px");
  await expect(field).toHaveValue("61px");
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect.poll(size).toBe(before);
  // Typing something and taking it back leaves nothing behind
  await field.fill("90px");
  await expect.poll(size).toBe("90px");
  await field.fill(before);
  await field.blur();
  await expect(page.locator("[data-webmorph-trial]")).toHaveCount(0);

  await panel.getByRole("tab", { name: "Content" }).click();
  const text = panel.getByRole("textbox", { name: "Text", exact: true });
  await text.fill("");
  await text.pressSequentially("Hello there");
  await expect(title).toHaveText("Hello there");
  await expect(text).toBeFocused();
  await text.blur();
  await expect(panel.getByRole("button", { name: "Undo" })).toBeEnabled();
  await expect(title).toHaveText("Hello there");
  await panel.getByRole("button", { name: "Undo" }).click();
  await expect(title).toHaveText("Ship Client Website Revisions Live");
  await expect(text).toHaveValue("Ship Client Website Revisions Live");
});

test("floating pictures and badges the mouse falls through can be picked, glows and covers cannot", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  await page.evaluate(() => {
    // The left half of the big picture is empty, the right half is not
    const pen = Object.assign(document.createElement("canvas"), { width: 400, height: 200 });
    const ink = pen.getContext("2d")!;
    ink.fillRect(200, 0, 200, 200);
    const big = pen.toDataURL();
    const layer = "position:absolute;pointer-events:none;";
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div style="position:fixed;left:100px;top:300px;width:900px;height:300px;z-index:99;background:#fff">
        <img id="small-behind" src="${big}" style="${layer}left:40px;top:40px;width:40px;height:40px;z-index:1">
        <img id="hidden-behind" src="${big}" style="${layer}left:300px;top:40px;width:40px;height:40px;z-index:1">
        <img id="big" src="${big}" style="position:absolute;left:0;top:0;width:400px;height:200px;z-index:5">
        <div id="badge" style="${layer}left:500px;top:20px;padding:10px 20px;border-radius:99px;background:#222;color:#fff;z-index:20"><span id="badge-text">Webflow</span></div>
        <p id="plain" style="position:absolute;left:500px;top:120px;width:200px;height:30px;margin:0">Plain text</p>
        <div id="glow" style="${layer}left:450px;top:100px;width:300px;height:150px;z-index:9;background:rgba(0,0,255,.1)"></div>
      </div>`,
    );
  });
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  // The last step of the path in the panel is the picked element
  const crumb = panel.getByRole("button", { name: /^› / }).last();
  for (const [x, y, id] of [
    [60, 60, "small-behind"],
    [320, 60, "big"],
    [530, 40, "badge-text"],
    [505, 40, "badge"],
    [530, 135, "plain"],
  ] as const) {
    await page.mouse.click(100 + x, 300 + y);
    await expect(crumb).toHaveAttribute("title", new RegExp(`#${id}$`));
  }
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("#badge")!).pointerEvents)).toBe("none");
});

test("something new takes over the look of the page, is ready to edit, and is easy to take away", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  // Quotes in a font name used to cut off the rest of the style
  await page.addStyleTag({
    content: `body { background: #111 !important; color: #eee; font-family: "Trebuchet MS", sans-serif }
      #hero-cta { background: none !important; border-radius: 14px !important; position: relative }
      #hero-cta i { position: absolute; inset: 0; z-index: -1; background: linear-gradient(90deg, rgb(20, 80, 200), rgb(220, 40, 40)) }`,
  });
  // As many sites do it: the color is a layer inside the button
  await page.locator("#hero-cta").evaluate((el) => el.prepend(document.createElement("i")));
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await expect(panel.getByRole("navigation").getByRole("button", { name: "Add" })).toHaveCount(0);
  const add = async (name: string) => {
    await panel.getByRole("button", { name: "Add something new" }).click();
    await panel.getByRole("button", { name, exact: true }).click();
  };

  // On the word in the button, which is an element of its own
  await page.locator("#hero-cta span").first().click();
  await add("Button");
  const button = page.locator("#hero-cta + button");
  await expect(button).toHaveCSS("background-image", "linear-gradient(90deg, rgb(20, 80, 200), rgb(220, 40, 40))");
  await expect(button).toHaveCSS("border-radius", "14px");
  // It is the picked element now, with its text ready to change
  await expect(panel.getByText("You added this")).toBeVisible();
  await panel.getByRole("textbox", { name: "Text", exact: true }).fill("Buy now");
  await expect(button).toHaveText("Buy now");
  await panel.getByRole("button", { name: "Remove it" }).click();
  await expect(button).toHaveCount(0);

  await page.locator("#hero-title").click();
  await add("Paragraph");
  const paragraph = page.locator("#hero-title + p");
  const [r = 0] = (await paragraph.evaluate((el) => getComputedStyle(el).color)).match(/\d+/g)!.map(Number);
  expect(r).toBeGreaterThan(100);
  await add("Pricing");
  await expect(page.locator('[data-webmorph-section="pricing"]')).toBeInViewport();
  await expect(page.locator('section [data-webmorph-section="pricing"]')).toHaveCount(0);

  // Everything that was added is in one list
  await panel.getByRole("button", { name: "Add something new" }).click();
  await expect(panel.getByRole("button", { name: /^Remove / })).toHaveCount(2);
  await panel.getByRole("button", { name: "Remove Pricing" }).click();
  await expect(page.locator('[data-webmorph-section="pricing"]')).toHaveCount(0);
  await panel.getByRole("button", { name: /^Paragraph / }).click();
  await expect(panel.getByText("You added this")).toBeVisible();
  await page.bringToFront();
  await page.keyboard.press("Delete");
  await expect(paragraph).toHaveCount(1);
  await expect(paragraph).not.toHaveText(/Edit this paragraph/);
});

test("a long history shows its newest steps first, with the rest behind See more", async () => {
  const page = await browser.context.newPage();
  await page.goto(site.url);
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await page.locator("#hero-title").click();
  const field = panel.getByLabel("Font size");
  for (let px = 41; px <= 58; px++) {
    await field.fill(`${px}px`);
    await panel.keyboard.press("Enter");
    await expect.poll(() => page.locator("#hero-title").evaluate((el) => (el as HTMLElement).style.fontSize)).toBe(`${px}px`);
  }
  await panel.getByRole("navigation").getByRole("button", { name: "History" }).click();
  const steps = panel.getByRole("listitem");
  await expect(steps).toHaveCount(5);
  await expect(steps.first()).toContainText("Font size: 58px");
  await expect(steps.first()).toContainText("Heading “Ship Client");
  await panel.getByRole("button", { name: "See more (13)" }).click();
  await expect(steps).toHaveCount(15);
  await panel.getByRole("button", { name: "See more (3)" }).click();
  await expect(steps).toHaveCount(18);
  await expect(panel.getByRole("button", { name: /See more/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "Show less" }).click();
  await expect(steps).toHaveCount(5);
});

test("a picked icon or picture can be downloaded, in its best size and with the look it has on the page", async () => {
  const page = await browser.context.newPage();
  const png = (width: number) =>
    page.evaluate((w) => Object.assign(document.createElement("canvas"), { width: w, height: 10 }).toDataURL().split(",")[1]!, width);
  await page.goto(site.url);
  const [small, big] = [Buffer.from(await png(20), "base64"), Buffer.from(await png(400), "base64")];
  await page.route("**/_next/image?**", (route) => route.fulfill({ contentType: "image/png", body: small }));
  await page.route("**/media/red%20ant.png", (route) => route.fulfill({ contentType: "image/png", body: big }));
  // A real server: Playwright's stand-ins let everybody read them, and come too late for a tab opened in the background
  const other = http.createServer((_req, res) => res.writeHead(200, { "content-type": "image/png" }).end(small));
  await new Promise<void>((done) => other.listen(0, "127.0.0.1", done));
  const locked = `http://127.0.0.1:${(other.address() as AddressInfo).port}/a.png`;
  await page.evaluate((locked) => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<style>.tint { color: rgb(200, 30, 40) } .tint .thick { stroke: rgb(1, 2, 3); stroke-width: 3px }</style>
      <svg width="0" height="0"><symbol id="shape" viewBox="0 0 10 10"><rect width="10" height="10" fill="currentColor"/></symbol></svg>
      <div style="position:fixed;left:0;top:300px;width:900px;height:200px;background:#fff;z-index:99">
        <svg id="icon" class="tint" aria-label="My icon" onclick="0" viewBox="0 0 40 40" style="position:absolute;left:10px;top:10px;width:80px;height:80px">
          <mask id="hole" maskUnits="userSpaceOnUse" x="0" y="0" width="40" height="40" style="mask-type:alpha"><path d="M0 0H40V40H0z"/></mask><path class="thick" d="M0 5H40" fill="none" mask="url(#hole)"/><use href="#shape" x="10" y="15" width="20" height="20"/></svg>
        <img id="ant" src="/_next/image?url=%2Fmedia%2Fred%2520ant.png&w=48&q=75" style="position:absolute;left:200px;top:10px;width:80px;height:80px">
        <img id="locked" src="${locked}" style="position:absolute;left:400px;top:10px;width:80px;height:80px">
      </div>`,
    );
  }, locked);
  const panel = await browser.openPanel(page);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  const save = async (x: number, y: number, button: string) => {
    await page.mouse.click(x, y);
    await panel.getByRole("tab", { name: "Content" }).click();
    const saving = panel.waitForEvent("download");
    await panel.getByRole("button", { name: button }).click();
    const file = await saving;
    return { name: file.suggestedFilename(), body: fs.readFileSync(await file.path()) };
  };

  const icon = await save(50, 350, "Download as SVG");
  expect(icon.name).toBe("My-icon.svg");
  expect(icon.body.toString("utf8")).not.toMatch(/onclick|class=/);

  const ant = await save(240, 350, "Download this image");
  expect(ant.name).toBe("red-ant.png");
  expect(ant.body.equals(big)).toBe(true);

  await page.mouse.click(440, 350);
  const opened = browser.context.waitForEvent("page");
  await panel.getByRole("button", { name: "Download this image" }).click();
  await expect(await opened).toHaveURL(locked);
  other.close();
  await expect(panel.getByText(/Save image as/)).toBeVisible();

  // Opened on its own, without the page and its stylesheet, it still has its colors
  const alone = await browser.context.newPage();
  const pixels = await alone.evaluate(async (svg) => {
    const img = new Image();
    img.src = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    await img.decode();
    const pen = Object.assign(document.createElement("canvas"), { width: 80, height: 80 }).getContext("2d")!;
    pen.drawImage(img, 0, 0);
    const at = (x: number, y: number) => [...pen.getImageData(x, y, 1, 1).data];
    return [img.naturalWidth, at(40, 50), at(40, 10), at(5, 70)];
  }, icon.body.toString("utf8"));
  expect(pixels, icon.body.toString("utf8")).toEqual([80, [200, 30, 40, 255], [1, 2, 3, 255], [0, 0, 0, 0]]);
});
