import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium, expect, type BrowserContext, type Page, type Worker } from "@playwright/test";

/** Point EXTENSION_DIR at an unpacked release ZIP to test exactly what is submitted. */
export const extensionPath = path.resolve(
  process.env["EXTENSION_DIR"] ?? "apps/extension/.output/chrome-mv3",
);

export interface Site {
  url: string;
  close: () => Promise<void>;
}

/** Serves the fixture on every path, so links stay inside one site. */
export async function serveSite(): Promise<Site> {
  const html = fs.readFileSync(path.resolve("fixtures/universal-lab.html"), "utf8");
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(html);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () => new Promise((resolve) => void server.close(() => resolve())),
  };
}

export interface Browser {
  context: BrowserContext;
  worker: Worker;
  id: string;
  /** Presses the toolbar icon while this page is in front, which is what gives the extension access to it. */
  clickIcon: (page: Page) => Promise<void>;
  /**
   * Runs code in the popup ("place=popup"), a side panel ("place=side") or a docked panel ("place=left"), as if the user had just clicked there.
   * Playwright does not list these as pages.
   */
  runIn: (place: string, code: string) => Promise<unknown>;
  /** Picks a place such as "Right side" from the position menu of the panel that is open in `place`. */
  moveTo: (place: string, label: string) => Promise<void>;
  /** Presses the icon, moves the panel from the popup to a window, and returns that window. */
  openPanel: (page: Page) => Promise<Page>;
  close: () => Promise<void>;
}

/**
 * `grantProviders` gives a copy of the extension its optional provider access up front, because
 * nobody can press Allow in Chrome's own dialog during a test. Everything else stays the same.
 */
export async function launch(options: { grantProviders?: boolean } = {}): Promise<Browser> {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "brightants-e2e-"));
  let dir = extensionPath;
  if (options.grantProviders) {
    dir = path.join(temp, "extension");
    fs.cpSync(extensionPath, dir, { recursive: true });
    const file = path.join(dir, "manifest.json");
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(
      file,
      JSON.stringify({
        ...manifest,
        host_permissions: manifest.optional_host_permissions,
        optional_host_permissions: [],
      }),
    );
  }
  const context = await chromium.launchPersistentContext(path.join(temp, "profile"), {
    headless: false,
    channel: "chromium",
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${dir}`,
      `--load-extension=${dir}`,
      "--headless=new",
      "--no-sandbox",
      "--enable-unsafe-extension-debugging",
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;

  const clickIcon = async (page: Page) => {
    await page.bringToFront();
    const cdp = await context.browser()!.newBrowserCDPSession();
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const target = targetInfos.find((t) => t.url === page.url());
    // Newer than Playwright's own protocol types
    await (cdp.send as (method: string, params: object) => Promise<unknown>)(
      "Extensions.triggerAction",
      {
        id,
        targetId: target!.targetId,
      },
    );
    await cdp.detach();
  };

  const runIn = async (place: string, code: string) => {
    const cdp = await context.browser()!.newBrowserCDPSession();
    try {
      let targetId: string | undefined;
      await expect
        .poll(async () => {
          const { targetInfos } = await cdp.send("Target.getTargets");
          targetId = targetInfos.find((t) => t.url.includes(id) && t.url.includes(place))?.targetId;
          return targetId;
        })
        .toBeTruthy();
      const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: targetId!, flatten: false });
      const answer = new Promise<string>((resolve) =>
        cdp.once("Target.receivedMessageFromTarget", (e) => resolve(e.message)),
      );
      const params = { expression: code, awaitPromise: true, returnByValue: true, userGesture: true };
      await cdp.send("Target.sendMessageToTarget", {
        sessionId,
        message: JSON.stringify({ id: 1, method: "Runtime.evaluate", params }),
      });
      const { result } = JSON.parse(await answer);
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value as unknown;
    } finally {
      await cdp.detach();
    }
  };

  const moveTo = async (place: string, label: string) => {
    const menu = `document.querySelector('[aria-label="Panel position"]')`;
    await expect.poll(() => runIn(place, `Boolean(${menu})`)).toBe(true);
    await runIn(place, `${menu}.click()`);
    // Not in the same step: the panel closes itself after this
    const item = `[...document.querySelectorAll('[role="menuitemradio"]')].find((e) => e.innerText === "${label}")`;
    await runIn(place, `setTimeout(() => ${item}.click())`);
  };

  return {
    context,
    worker,
    id,
    clickIcon,
    runIn,
    moveTo,
    openPanel: async (page) => {
      await clickIcon(page);
      const opened = context.waitForEvent("page");
      await moveTo("place=popup", "Separate window");
      const panel = await opened;
      await expect(panel.getByRole("img", { name: "Tweako" })).toBeVisible();
      return panel;
    },
    close: async () => {
      await context.close();
      fs.rmSync(temp, { recursive: true, force: true });
    },
  };
}
