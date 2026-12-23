import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { expect, test as base, type Page } from "@playwright/test";

const DIST = path.resolve("apps/website/dist");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".txt": "text/plain", ".xml": "text/xml" };
const { headers } = (JSON.parse(fs.readFileSync("apps/website/vercel.json", "utf8")) as { headers: { headers: { key: string; value: string }[] }[] }).headers[0]!;

/** The built site with the headers of the live one. A blocked script or style shows up as a console error and fails the test. */
const test = base.extend<{ site: Page }, { address: string }>({
  address: [
    // Playwright only accepts a destructured first argument
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const server = http.createServer((request, response) => {
        const name = new URL(request.url!, "http://x").pathname;
        const file = path.join(DIST, name === "/" ? "index.html" : name);
        if (!file.startsWith(DIST) || !fs.existsSync(file)) return void response.writeHead(404).end();
        for (const { key, value } of headers) response.setHeader(key, value);
        response.setHeader("Content-Type", TYPES[path.extname(file)] ?? "application/octet-stream");
        fs.createReadStream(file).pipe(response);
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      await use(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
      server.close();
    },
    { scope: "worker" },
  ],
  site: async ({ page, address }, use) => {
    const problems: string[] = [];
    page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("response", (response) => response.status() >= 400 && problems.push(`${response.status()} ${response.url()}`));
    // A hash loads every section at once
    await page.goto(`${address}#top`);
    await expect(page.locator(".codes pre code span").first()).toBeAttached();
    await use(page);
    expect(problems).toEqual([]);
  },
});
test.use({ viewport: { width: 1280, height: 850 }, permissions: ["clipboard-read", "clipboard-write"] });

const css = (page: Page, selector: string, prop: string): Promise<string> =>
  page.locator(selector).first().evaluate((el, name) => getComputedStyle(el).getPropertyValue(name), prop);
const slide = (page: Page, scope: string, label: string, value: string): Promise<void> =>
  page.locator(scope).getByLabel(label, { exact: true }).evaluate((el, next) => {
    (el as HTMLInputElement).value = next;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
const clipboard = (page: Page): Promise<string> => page.evaluate(() => navigator.clipboard.readText());

test("hero editor: select, edit, preset, undo, redo, reset", async ({ site }) => {
  const editor = site.locator("#hero-editor");
  const title = editor.locator("[data-el=title]");
  await editor.getByLabel("Text", { exact: true }).fill("Bright ideas");
  await expect(title).toHaveText("Bright ideas");
  await slide(site, "#hero-editor", "Size", "60");
  await expect(title).toHaveCSS("font-size", "60px");
  await editor.getByRole("button", { name: "Undo" }).click();
  await expect(title).not.toHaveCSS("font-size", "60px");
  await editor.getByRole("button", { name: "Redo" }).click();
  await expect(title).toHaveCSS("font-size", "60px");

  await editor.locator("[data-el=cta]").click();
  await expect(editor.getByLabel("Element", { exact: true })).toHaveValue("cta");
  await slide(site, "#hero-editor", "Radius", "30");
  await slide(site, "#hero-editor", "Background", "#00ff00");
  await expect(editor.locator("[data-el=cta]")).toHaveCSS("border-radius", "30px");
  await expect(editor.locator("[data-el=cta]")).toHaveCSS("background-color", "rgb(0, 255, 0)");

  await editor.getByRole("button", { name: "Night" }).click();
  await expect(editor.locator("[data-el=page]")).toHaveCSS("background-color", "rgb(13, 20, 48)");
  // The pressed button stays readable under the mouse, and the panel shows the color the page ended up with
  await expect(editor.getByRole("button", { name: "Night" })).toHaveCSS("background-color", "rgb(10, 16, 51)");
  await editor.locator("[data-el=title]").click();
  await editor.getByRole("button", { name: "Poster" }).click();
  await expect(editor.getByLabel("Text color")).toHaveValue("#fff4e0");
  await editor.getByRole("button", { name: "Reset the design" }).click();
  await expect(title).toHaveText("Lamps for late evenings");
  await expect(editor.locator("[data-el=page]")).toHaveCSS("background-color", "rgb(247, 239, 228)");
});

test("hero editor: edit in place, drag the handle, stretch the headline", async ({ site }) => {
  const title = site.locator("#hero-editor [data-el=title]");
  await title.dblclick();
  await site.keyboard.type("Typed right here");
  await site.keyboard.press("Enter");
  await expect(title).toHaveText("Typed right here");
  await expect(title).not.toHaveAttribute("contenteditable");

  const before = parseFloat(await css(site, "#hero-editor [data-el=title]", "font-size"));
  const box = (await site.locator("#hero-editor .frame-handle").boundingBox())!;
  await site.mouse.move(box.x + 8, box.y + 8);
  await site.mouse.down();
  await site.mouse.move(box.x - 60, box.y - 30, { steps: 4 });
  await site.mouse.up();
  expect(parseFloat(await css(site, "#hero-editor [data-el=title]", "font-size"))).toBeLessThan(before);

  const width = (await site.locator(".stretch").boundingBox())!.width;
  await site.locator(".stretch-handle").focus();
  for (let i = 0; i < 6; i++) await site.keyboard.press("ArrowLeft");
  expect((await site.locator(".stretch").boundingBox())!.width).toBeLessThan(width);
  for (let i = 0; i < 25; i++) await site.keyboard.press("ArrowRight");
  expect(await site.locator(".stretch-word").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("edit this website: changes the page itself and keeps links and legal text locked", async ({ site }) => {
  await site.getByRole("button", { name: "Edit this website" }).click();
  const dock = site.locator(".edit-dock");
  await expect(dock).toBeVisible();
  const heading = site.locator(".verbs h2");
  await heading.click();
  await dock.getByLabel("Text", { exact: true }).fill("My own heading");
  await expect(heading).toHaveText("My own heading");
  await slide(site, ".edit-dock", "Text color", "#ff0000");
  await expect(heading).toHaveCSS("color", "rgb(255, 0, 0)");
  await dock.getByRole("button", { name: "Copy CSS" }).click();
  await expect(dock.getByText("Copied")).toBeVisible();
  expect(await clipboard(site)).toContain("color: #ff0000;");

  await dock.getByRole("button", { name: "Undo" }).click();
  await expect(heading).not.toHaveCSS("color", "rgb(255, 0, 0)");
  await dock.getByRole("button", { name: "Reset element" }).click();
  await expect(heading).toHaveText("Twelve verbs for any page");

  // Locked: privacy facts, the footer and the help links are not in the list and cannot be selected
  const options = await dock.getByLabel("Element", { exact: true }).locator("option").allTextContents();
  expect(options.join()).not.toMatch(/privacy|Add to Chrome|Make the web yours/i);
  const picked = await dock.getByLabel("Element", { exact: true }).inputValue();
  await site.locator(".end h2").click();
  await expect(dock.getByLabel("Element", { exact: true })).toHaveValue(picked);

  // The first press lets go of the element, the second ends editing
  await site.keyboard.press("Escape");
  await expect(dock.getByLabel("Element", { exact: true })).toHaveValue("");
  await site.keyboard.press("Escape");
  await expect(dock).toBeHidden();
  await heading.click();
  await expect(site.locator(".edit-layer .frame:visible")).toHaveCount(0);
});

test("typography, color and motion playgrounds write what they show", async ({ site }) => {
  await site.locator(".type-presets").getByRole("button", { name: "Ticket" }).click();
  await slide(site, ".lab-type", "Weight", "300");
  await expect(site.locator(".type-specimen")).toHaveCSS("font-weight", "300");
  await site.locator(".lab-type").getByRole("button", { name: "Copy CSS" }).click();
  await expect.poll(() => clipboard(site)).toMatch(/font-stretch: 50%;[\s\S]*|font-weight: 300;/);
  expect(await clipboard(site)).toContain("font-weight: 300;");

  const lab = site.locator(".lab-color");
  await lab.getByRole("button", { name: "Harbor" }).click();
  await slide(site, ".lab-color", "Text", "#eeeeee");
  await expect(lab.locator(".color-contrast")).toContainText("Hard to read");
  await lab.getByRole("button", { name: "Make text readable" }).click();
  await expect(lab.locator(".color-contrast")).toContainText("Easy to read");
  await lab.getByRole("button", { name: "Dark preview" }).click();
  await expect(lab).toHaveAttribute("data-mode", "dark");
  const before = await css(site, ".verbs", "background-color");
  await lab.getByRole("button", { name: "Use on this page" }).click();
  await expect.poll(() => css(site, ".verbs", "background-color")).not.toBe(before);
  await lab.getByRole("button", { name: "Reset" }).click();
  await expect.poll(() => css(site, ".verbs", "background-color")).toBe(before);

  const motion = site.locator(".lab-motion");
  await motion.scrollIntoViewIfNeeded();
  await motion.getByRole("button", { name: "Elastic" }).click();
  await slide(site, ".lab-motion", "Rotate", "90");
  await expect(motion.locator("code")).toContainText("rotate(90deg)");
  await motion.getByLabel("Position in the animation").evaluate((el: HTMLInputElement) => {
    el.value = "0";
    el.dispatchEvent(new Event("input"));
  });
  await expect(motion.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  // A quarter turn at scale 0.4
  expect(await css(site, ".motion-subject", "transform")).toMatch(/^matrix\(.*0\.4, -0\.4,/);
});

test("canvas: add, drag, nest, copy, delete, undo and export", async ({ site }) => {
  const sheet = site.locator(".canvas-sheet");
  const parts = site.locator(".canvas-parts");
  const tools = site.locator(".canvas-tools");
  const roots = sheet.locator("> .node");
  await expect(roots).toHaveCount(4);
  await parts.getByRole("button", { name: "Container" }).click();
  await expect(roots).toHaveCount(5);

  // Drag a new badge to the very top
  await sheet.scrollIntoViewIfNeeded();
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> => {
    await site.mouse.move(from.x, from.y);
    await site.mouse.down();
    await site.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 3 });
    await site.mouse.move(to.x, to.y, { steps: 3 });
    await site.mouse.up();
  };
  const middle = async (name: string): Promise<{ x: number; y: number }> => {
    const box = (await parts.getByRole("button", { name }).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const area = (await sheet.boundingBox())!;
  await drag(await middle("Divider"), { x: area.x + 200, y: area.y + 8 });
  await expect(roots).toHaveCount(6);
  await expect(roots.first()).toHaveClass(/node-divider/);

  // Drag a paragraph into the container
  const inside = (await sheet.locator(".node-container").boundingBox())!;
  await drag(await middle("Paragraph"), { x: inside.x + 60, y: inside.y + inside.height / 2 });
  await expect(sheet.locator(".node-container > .node-paragraph")).toHaveCount(1);
  await tools.getByRole("button", { name: "Move out onto the sheet" }).click();
  await expect(sheet.locator(".node-container > .node")).toHaveCount(0);
  await tools.getByRole("button", { name: "Move into the nearest" }).click();
  await expect(sheet.locator(".node-container > .node-paragraph")).toHaveCount(1);

  await tools.getByRole("button", { name: "Duplicate" }).click();
  await expect(sheet.locator(".node-container > .node-paragraph")).toHaveCount(2);
  await tools.getByRole("button", { name: "Delete" }).click();
  await tools.getByRole("button", { name: "Undo" }).click();
  await expect(sheet.locator(".node-container > .node-paragraph")).toHaveCount(2);

  await sheet.locator(".node-heading").click();
  await site.locator(".canvas-tool .panel").getByLabel("Text", { exact: true }).fill("Built by a robot");
  await expect(sheet.locator(".node-heading")).toContainText("Built by a robot");
  await site.keyboard.press("Tab");

  const code = site.locator(".codes");
  await code.getByRole("button", { name: "Your canvas" }).click();
  for (const [tab, sign] of [["React", "export function MyDesign"], ["Vue", "<style scoped>"], ["Liquid", "{% schema %}"], ["Tailwind", "bg-["], ["HTML", "Built by a robot"]] as const) {
    await code.getByRole("tab", { name: tab }).click();
    await expect(code.locator("pre")).toContainText(sign);
  }
  const download = site.waitForEvent("download");
  await site.locator(".canvas-tool").getByRole("button", { name: "Download page" }).click();
  const page = fs.readFileSync(await (await download).path(), "utf8");
  expect(page).toContain("Built by a robot");

  await tools.getByRole("button", { name: "Reset the sheet" }).click();
  await expect(roots).toHaveCount(4);
});

test("ai demo is labelled, and apply and reject do what they say", async ({ site }) => {
  const ai = site.locator(".ai");
  await expect(ai).toContainText("No AI runs on this page");
  const cta = ai.locator("[data-el=cta]");
  const plain = await css(site, ".ai [data-el=cta]", "background-color");
  await ai.getByRole("button", { name: "Redesign this button" }).click();
  await expect(cta).toHaveCSS("background-color", "rgb(237, 28, 36)");
  await ai.getByRole("button", { name: "Show before" }).click();
  await expect(cta).toHaveCSS("background-color", plain);
  await ai.getByRole("button", { name: "Other version" }).click();
  await expect(cta).toHaveCSS("background-color", "rgb(255, 211, 107)");
  await ai.getByRole("button", { name: "Reject" }).click();
  await expect(cta).toHaveCSS("background-color", plain);
  await ai.getByRole("button", { name: "colorful product card" }).click();
  await expect(ai.locator("[data-el=card1]")).toHaveCSS("background-color", "rgb(237, 28, 36)");
  await ai.getByRole("button", { name: "Apply" }).click();
  await expect(ai.getByRole("button", { name: "Reject" })).toBeDisabled();
  await expect(ai.locator("[data-el=card1]")).toHaveCSS("background-color", "rgb(237, 28, 36)");
});

test("compare works by key and pointer, screens really reflow", async ({ site }) => {
  await site.getByRole("button", { name: "Portfolio" }).click();
  await expect(site.locator(".demo-after .demo-title")).toHaveText("Posters for loud rooms");
  const slider = site.getByLabel("Divide between before and after");
  await slider.focus();
  await site.keyboard.press("Home");
  await expect(site.locator(".compare-frame")).toHaveAttribute("style", /--cut: 0%/);
  const frame = (await site.locator(".compare-frame").boundingBox())!;
  await site.mouse.click(frame.x + frame.width * 0.75, frame.y + 100);
  expect(Number(await slider.inputValue())).toBeGreaterThan(65);

  const columns = (): Promise<number> => css(site, ".device .h-cards", "grid-template-columns").then((value) => value.split(" ").length);
  await site.getByRole("button", { name: "Desktop" }).click();
  await expect.poll(columns).toBe(3);
  await site.getByRole("button", { name: "Mobile" }).click();
  await expect.poll(columns).toBe(1);
  await site.getByLabel("Width in px").fill("700");
  await site.keyboard.press("Enter");
  await expect(site.locator(".device")).toHaveAttribute("style", /width: 700px/);
  const grip = site.getByRole("slider", { name: "Preview width" });
  await grip.focus();
  await site.keyboard.press("ArrowLeft");
  await expect(grip).toHaveAttribute("aria-valuenow", "680");
});

test("the scroll story runs forward and back, and its steps can be pressed", async ({ site }) => {
  const button = site.locator(".tern .t-btn");
  await site.locator(".story-steps button").nth(7).click();
  await expect(button).toHaveCSS("background-color", "rgb(237, 28, 36)", { timeout: 8000 });
  await expect(site.locator(".story-steps button").nth(7)).toHaveAttribute("aria-current", "");
  await site.locator(".story-steps button").nth(0).click();
  await expect(button).toHaveCSS("background-color", "rgb(239, 239, 239)", { timeout: 8000 });
});

test("with reduced motion the story is an ordinary section and nothing plays by itself", async ({ page, address }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${address}#transform`);
  await page.locator(".story-steps button").nth(5).click();
  await expect(page.locator(".tern .t-btn")).toHaveCSS("background-color", "rgb(237, 28, 36)");
  expect((await page.locator(".story").boundingBox())!.height).toBeLessThan(1200);
  await page.locator(".motion-stage").scrollIntoViewIfNeeded();
  await expect(page.locator(".lab-motion").getByRole("button", { name: "Play", exact: true })).toBeVisible();
});

test("links lead somewhere, ids are unique, and the store button is honest", async ({ site, address }) => {
  const { links, ids } = await site.evaluate(() => ({
    links: [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")!),
    ids: [...document.querySelectorAll("[id]")].map((el) => el.id),
  }));
  expect(new Set(ids).size).toBe(ids.length);
  for (const href of new Set(links)) {
    if (href.startsWith("#")) expect(ids, href).toContain(href.slice(1));
    else if (href.startsWith("/")) expect((await site.request.get(new URL(href, address).href)).status(), href).toBe(200);
    else expect(href).toMatch(/^(mailto:|https:\/\/chromewebstore\.google\.com\/)/);
  }
  if ((await site.locator("body").getAttribute("data-store")) === "beta") {
    await site.locator(".hero .cta").click();
    await expect(site.getByRole("link", { name: "Ask for beta access" })).toBeInViewport();
  }
});

for (const width of [320, 375, 390, 768, 1024, 1280, 1440, 1920]) {
  test(`nothing sticks out or is cut off at ${width}px`, async ({ page, address }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(`${address}#top`);
    await expect(page.locator(".codes pre code span").first()).toBeAttached();
    await page.evaluate(() => document.fonts.ready);
    const out = await page.evaluate(() => {
      const limit = document.documentElement.clientWidth + 1;
      // Strips that scroll sideways on purpose, and frames that crop on purpose
      const skip = ".device, .motion-stage, .how-page, .story-steps, .canvas-parts, .ai-list, .how-tabs, .tiles, pre, .nav nav, .tern, .type-stage, .compare-frame, .edit-layer";
      return [...document.querySelectorAll("body *")]
        .filter((el) => !el.closest(skip) && el.getBoundingClientRect().right > limit && el.getBoundingClientRect().width > 0)
        .map((el) => `${el.tagName}.${el.getAttribute("class")} ${Math.round(el.getBoundingClientRect().right)}`);
    });
    expect(out).toEqual([]);
    if (width < 1080) {
      await page.getByRole("button", { name: "Menu" }).click();
      await expect(page.locator(".nav nav").getByRole("link", { name: "Support" })).toBeVisible();
    }
  });
}
