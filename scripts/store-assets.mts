// Usage: pnpm store:assets. Takes the store pictures again, for example after a new logo or version.
// The real panel next to the sample page it edits, as in Chrome's side panel; nothing is drawn in afterwards. The AI picture shows OpenRouter's real public list.
import fs from "node:fs";
import http from "node:http";
import type { Page } from "@playwright/test";
import { launch } from "../tests/e2e/harness.js";
const out = "store-assets";
fs.mkdirSync(out, { recursive: true });
const html = `<!doctype html><meta charset=utf-8><title>Harbor Coffee</title><style>body{margin:0;font:17px/1.6 system-ui;color:#2b211a;background:#fbf7f1}nav{display:flex;gap:24px;padding:22px 48px;align-items:center}nav b{margin-right:auto;font-size:20px}.hero{padding:56px 48px 40px;display:grid;gap:18px;max-width:640px}h1{font-size:46px;line-height:1.1;margin:0;letter-spacing:-.02em}p{margin:0}.btn{justify-self:start;background:#7a3e1d;color:#fff;border:0;border-radius:10px;padding:13px 22px;font:600 16px system-ui}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;padding:12px 48px 48px}.card{background:#fff;border:1px solid #eadfd2;border-radius:14px;padding:20px}.card h3{margin:0 0 6px}</style><nav><b>Harbor Coffee</b><span>Menu</span><span>Visit</span><span>Beans</span></nav><section class=hero id=hero><h1 id=t>Slow mornings start here</h1><p>Small-batch coffee, roasted by the water and poured by people who remember your order.</p><button class=btn>See the menu</button></section><section class=grid><div class=card><h3>House blend</h3><p>Cocoa, toasted almond, soft finish.</p></div><div class=card><h3>Harbor light</h3><p>Citrus and honey, bright and clean.</p></div><div class=card><h3>Night watch</h3><p>Dark, smoky and calm. Decaf.</p></div></section>`;
const server = http.createServer((_q, r) => {
  r.writeHead(200, { "content-type": "text/html" });
  r.end(html);
});
await new Promise<void>((d) => server.listen(0, "127.0.0.1", d));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
const b = await launch({ grantProviders: true });
const H = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
await b.context.route("https://openrouter.ai/api/v1/key", (r) =>
  r.request().method() === "OPTIONS"
    ? r.fulfill({ status: 204, headers: H })
    : r.fulfill({
        headers: H,
        json: { data: { is_free_tier: false, usage: 0, limit_remaining: null } },
      }),
);
const page = await b.context.newPage();
await page.goto(url);
const win = await b.openPanel(page);
const nav = (p: Page, n: string) =>
  p.getByRole("navigation").getByRole("button", { name: n, exact: true }).click();
await nav(win, "Settings");
await win.getByLabel("Your OpenRouter API key").fill("sk-or-demo-000000000");
await win.getByRole("button", { name: "Connect", exact: true }).click();
await win.getByRole("radio").first().waitFor({ timeout: 20000 });
// Side by side they are as wide as the finished picture
const PANEL_WIDTH = 380;
await win.setViewportSize({ width: PANEL_WIDTH, height: 800 });
await page.setViewportSize({ width: 1280 - PANEL_WIDTH, height: 800 });
await nav(win, "Design");
await win.getByTitle("Activate Editor").click();
await win.getByRole("button", { name: "Deactivate" }).waitFor();
await page.locator("#t").click();
await win.getByLabel("Font size").fill("60px");
await win.keyboard.press("Enter");
await page.waitForTimeout(500);
const shots: { name: string; parts: string[] }[] = [];
const shot = async (name: string) => {
  await page.waitForTimeout(500);
  const parts = [await page.screenshot(), await win.screenshot()];
  shots.push({ name, parts: parts.map((png) => `data:image/png;base64,${png.toString("base64")}`) });
};
await shot("screenshot-1-edit-by-hand");
await win.getByRole("button", { name: "Add something new" }).click();
await shot("screenshot-2-add-elements");
await win.getByRole("button", { name: "Back", exact: true }).click();
await nav(win, "Settings");
await win.getByRole("button", { name: "Free", exact: true }).click();
await win.getByLabel("Search models").evaluate((e: Element) => e.scrollIntoView({ block: "start" }));
await shot("screenshot-3-choose-your-ai-model");
await nav(win, "AI");
await win.getByRole("textbox").last().fill("Make this section feel calmer");
await nav(win, "Settings");
await win.getByRole("radio").first().click();
await nav(win, "AI");
await win.getByRole("textbox").last().fill("Make this section feel calmer");
await win.keyboard.press("Enter");
await win.getByRole("button", { name: "I agree" }).waitFor();
await shot("screenshot-4-asks-before-sending");
await win.getByRole("button", { name: "No, thanks" }).click();
await nav(win, "Export");
await page.waitForTimeout(500);
await shot("screenshot-5-export");
const inline = (file: string, type: string) =>
  `data:${type};base64,${fs.readFileSync(`apps/website/public/${file}`).toString("base64")}`;
const tile = await b.context.newPage();
await tile.setViewportSize({ width: 1280, height: 800 });
for (const { name, parts } of shots) {
  await tile.setContent(
    `<style>body{margin:0;display:flex}img+img{box-shadow:0 0 0 1px #dfe6f3}</style>${parts.map((src) => `<img src="${src}">`).join("")}`,
  );
  await tile.screenshot({ path: `${out}/${name}.png` });
}
await tile.setViewportSize({ width: 440, height: 280 });
await tile.setContent(
  `<style>body{margin:0;width:440px;height:280px;display:grid;place-content:center;justify-items:center;gap:14px;background:#fff;font:500 18px system-ui;color:#44506b}span{display:flex;gap:7px;align-items:center;font-size:14px}</style><img width=76 src="${inline("icon.svg", "image/svg+xml")}"><img width=230 src="${inline("tweako.png", "image/png")}">AI-based UI experimentation<span><img width=18 src="${inline("brightants.png", "image/png")}">Powered by BrightAnts</span>`,
);
await tile.screenshot({ path: `${out}/promo-tile-440x280.png` });
await b.close();
server.close();
