import { expect, test, type Page } from "@playwright/test";
import { launch, serveSite, type Browser, type Site } from "./harness.js";

// The provider is played by this test. No real provider is contacted and no key is real.
const GOOD_KEY = "sk-or-test-good-key-000";
const HEADERS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
const MODEL = {
  context_length: 200_000,
  architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
  supported_parameters: ["structured_outputs", "reasoning"],
  created: 1,
};
const MODELS = [
  {
    ...MODEL,
    id: "acme/painter",
    name: "Acme: Painter",
    pricing: { prompt: "0.000001", completion: "0.000002" },
  },
  {
    ...MODEL,
    id: "acme/painter:free",
    name: "Acme: Painter (free)",
    pricing: { prompt: "0", completion: "0" },
  },
  {
    ...MODEL,
    id: "other/writer",
    name: "Other: Writer",
    pricing: { prompt: "0.000003", completion: "0.000004" },
  },
];

let site: Site;
let browser: Browser;
let page: Page;
let panel: Page;
/** Bodies of every request that would have cost money. */
let paid: string[];
let answer: () => { status?: number; plan?: unknown; error?: string } | Promise<{ plan: unknown }>;

const planFor = (...operations: unknown[]) => ({ summary: "Changed the title", operations });
const colorOp = (color: string) => ({
  type: "setStyle",
  target: { selector: "#hero-title" },
  properties: { color },
});

test.beforeEach(async () => {
  site = await serveSite();
  browser = await launch({ grantProviders: true });
  paid = [];
  answer = () => ({ plan: planFor(colorOp("rgb(1, 2, 3)")) });
  await browser.context.route("https://openrouter.ai/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: HEADERS });
    const url = request.url();
    if (request.headers()["authorization"] !== `Bearer ${GOOD_KEY}` && !url.endsWith("/models")) {
      return route.fulfill({
        status: 401,
        headers: HEADERS,
        json: { error: { code: 401, message: "User not found." } },
      });
    }
    if (url.includes("/key")) {
      return route.fulfill({
        headers: HEADERS,
        json: { data: { is_free_tier: false, usage: 1.25, limit_remaining: null } },
      });
    }
    if (url.includes("/models")) return route.fulfill({ headers: HEADERS, json: { data: MODELS } });
    paid.push(request.postData() ?? "");
    const reply = (await answer()) as { status?: number; plan?: unknown; error?: string };
    if (reply.status) {
      return route.fulfill({
        status: reply.status,
        headers: HEADERS,
        json: { error: { code: reply.status, message: reply.error } },
      });
    }
    const events = [
      { choices: [{ delta: { content: JSON.stringify(reply.plan) }, finish_reason: null }] },
      { choices: [{ delta: {}, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.0002 } },
    ];
    return route.fulfill({
      headers: { ...HEADERS, "content-type": "text/event-stream" },
      body: [...events.map((e) => `data: ${JSON.stringify(e)}\n\n`), "data: [DONE]\n\n"].join(""),
    });
  });
  page = await browser.context.newPage();
  await page.goto(site.url);
  panel = await browser.openPanel(page);
});
test.afterEach(async () => {
  await browser.close();
  await site.close();
});

const openTab = (name: string) =>
  panel.getByRole("navigation").getByRole("button", { name, exact: true }).click();
async function connectAndPick(): Promise<void> {
  await openTab("Settings");
  await panel.getByLabel("Your OpenRouter API key").fill(GOOD_KEY);
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await panel.getByRole("radio", { name: /acme\/painter \s*\$1/ }).click();
}
async function selectTitle(): Promise<void> {
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await page.locator("#hero-title").click();
}
async function ask(text: string): Promise<void> {
  await openTab("AI");
  await panel.getByRole("textbox").last().fill(text);
  await panel.keyboard.press("Enter");
}
const agree = () => panel.getByRole("button", { name: "I agree" }).click();
const titleColor = () => page.locator("#hero-title").evaluate((el) => getComputedStyle(el).color);

test("connects, lists models, filters, tests a model, and deletes the key", async () => {
  await openTab("Settings");
  const field = panel.getByLabel("Your OpenRouter API key");
  await expect(field).toHaveAttribute("type", "password");
  await field.fill("sk-or-wrong-key-1234");
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(panel.getByRole("alert")).not.toContainText("sk-or-wrong-key-1234");
  const stored = () =>
    browser.worker.evaluate(async () => ({
      session: JSON.stringify(await chrome.storage.session.get()),
      local: JSON.stringify(await chrome.storage.local.get()),
    }));
  expect((await stored()).session).not.toContain("sk-or-wrong-key-1234");

  await field.fill(GOOD_KEY);
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
  await expect(panel.getByText("$1.25")).toBeVisible();
  await expect(panel.getByRole("radio")).toHaveCount(3);
  expect(paid).toEqual([]);

  // Memory only unless asked, out of reach of pages, and nowhere on screen
  expect((await stored()).session).toContain(GOOD_KEY);
  expect((await stored()).local).not.toContain(GOOD_KEY);
  expect(await panel.content()).not.toContain(GOOD_KEY);
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  const fromPage = await browser.worker.evaluate(async () => {
    const [tab] = await chrome.tabs
      .query({ url: "http://127.0.0.1/*" })
      .then((t) => (t.length ? t : chrome.tabs.query({})));
    const tabs = [tab!, ...(await chrome.tabs.query({}))];
    for (const t of tabs) {
      try {
        const [res] = await chrome.scripting.executeScript({
          target: { tabId: t.id! },
          func: async () => {
            const read = (area: chrome.storage.StorageArea) =>
              area.get(null).then(
                (v) => JSON.stringify(v),
                (e) => `blocked: ${e}`,
              );
            return [await read(chrome.storage.local), await read(chrome.storage.session)];
          },
        });
        return res!.result;
      } catch {
        // a page the extension may not touch
      }
    }
    return null;
  });
  expect(fromPage).toEqual([
    expect.stringContaining("blocked"),
    expect.stringContaining("blocked"),
  ]);

  await panel.getByRole("button", { name: "Free", exact: true }).click();
  await expect(panel.getByRole("radio")).toHaveCount(1);
  await panel.getByRole("button", { name: "Paid", exact: true }).click();
  await expect(panel.getByRole("radio")).toHaveCount(2);
  await panel.getByRole("button", { name: "All", exact: true }).click();
  await panel.getByLabel("Search models").fill("other writer");
  await expect(panel.getByRole("radio")).toHaveCount(1);
  await panel.getByLabel("Star Writer").click();
  await panel.getByRole("radio").click();

  await panel.getByRole("button", { name: "Test model" }).click();
  await expect(panel.getByText("Works with your account. The test used 120 tokens.")).toBeVisible();
  expect(paid).toHaveLength(1);

  await panel.reload();
  await openTab("Settings");
  await expect(panel.getByText("$3.00 in / $4.00 out per 1M tokens").first()).toBeVisible();
  await panel.getByRole("button", { name: "Disconnect and delete key" }).click();
  await expect(panel.getByText("Not connected")).toBeVisible();
  expect(JSON.stringify(await stored())).not.toContain(GOOD_KEY);
});

test("keeps the key after a restart only when asked, and explains a refused permission", async () => {
  await openTab("Settings");
  await panel.evaluate(() => {
    chrome.permissions.request = (async () => false) as typeof chrome.permissions.request;
  });
  await panel.getByLabel("Your OpenRouter API key").fill(GOOD_KEY);
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(panel.getByRole("alert")).toContainText("choose Allow");
  await panel.reload();
  await openTab("Settings");
  await panel.getByLabel("Your OpenRouter API key").fill(GOOD_KEY);
  await panel.getByLabel(/Remember on this computer/).check();
  await expect(panel.getByText("Saved without encryption")).toBeVisible();
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
  expect(
    await browser.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get())),
  ).toContain(GOOD_KEY);
  await panel.getByRole("button", { name: "Disconnect and delete key" }).click();
  await expect(panel.getByText("Not connected")).toBeVisible();
  expect(
    await browser.worker.evaluate(async () => JSON.stringify(await chrome.storage.local.get())),
  ).not.toContain(GOOD_KEY);
});

test("sends nothing before consent, then previews, applies and undoes", async () => {
  await connectAndPick();
  await selectTitle();
  const before = await titleColor();

  await ask("make the heading feel like a calm evening");
  await expect(
    panel.getByRole("heading", { name: "Send page content to OpenRouter?" }),
  ).toBeVisible();
  expect(paid).toEqual([]);
  await panel.getByRole("button", { name: "No, thanks" }).click();
  await expect(panel.getByText(/Nothing was sent/)).toBeVisible();
  expect(paid).toEqual([]);
  expect(await titleColor()).toBe(before);

  await ask("make the heading feel like a calm evening");
  await agree();
  await expect.poll(titleColor).toBe("rgb(1, 2, 3)");
  expect(paid).toHaveLength(1);
  expect(JSON.parse(paid[0]!).model).toBe("acme/painter");
  await panel.getByRole("button", { name: /^Apply/ }).click();
  await expect(panel.getByTitle("Undo")).toBeEnabled();

  // The history and the report say what was asked, and the report only if the user wants that
  await openTab("History");
  const step = panel.getByRole("listitem").filter({ hasText: "calm evening" });
  await expect(step).toContainText("Changed the title");
  await step.locator("summary").click();
  await expect(step).toContainText("#010203");
  for (const wanted of [true, false]) {
    if (!wanted) await panel.getByLabel("Include what you asked the AI").uncheck();
    const opened = browser.context.waitForEvent("page");
    await panel.getByRole("button", { name: "Create report" }).click();
    const report = await opened;
    await expect(report.locator("body")).toContainText("Text color");
    await expect(report.getByText("“make the heading feel like a calm evening”")).toHaveCount(wanted ? 1 : 0);
    await report.close();
  }
  await panel.getByTitle("Undo").click();
  await expect.poll(titleColor).toBe(before);

  // Taking it back means being asked again
  await openTab("Settings");
  await panel.getByRole("button", { name: "Take back permission" }).click();
  await ask("make the heading feel like a sunny morning");
  await expect(panel.getByRole("button", { name: "I agree" })).toBeVisible();
  expect(paid).toHaveLength(1);
});

test("keeps form contents out of the request, and code out of the page", async () => {
  answer = () => ({
    plan: planFor(
      colorOp("rgb(9, 9, 9)"),
      {
        type: "setAttribute",
        target: { selector: "#hero-title" },
        attributes: { onclick: "window.pwned=1" },
      },
      {
        type: "setText",
        target: { selector: "#hero-subtitle" },
        text: "<img src=x onerror=window.pwned=1>",
      },
      {
        type: "setStyle",
        target: { selector: "#hero-title" },
        properties: { "background-image": "url(https://evil.example/?leak=1)" },
      },
    ),
  });
  const asked: string[] = [];
  browser.context.on("request", (r) => asked.push(r.url()));
  await connectAndPick();
  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await page.locator("#checkout-form").click({ position: { x: 2, y: 2 } });
  await openTab("AI");
  await panel
    .locator("select")
    .filter({ has: panel.locator('option[value="current-page"]') })
    .selectOption("current-page");
  await ask("give this page a more trustworthy mood");
  await agree();
  await expect.poll(titleColor).toBe("rgb(9, 9, 9)");
  for (const secret of [
    "alice@private-corp.com",
    "SuperSecretPass123!",
    "4532 1234 5678 9012",
    "sk-proj-1234567890",
    GOOD_KEY,
  ]) {
    expect(paid[0]).not.toContain(secret);
  }
  // The form itself was part of what was sent, so the check above means something
  expect(paid[0]).toContain("checkout-form");
  await page.locator("#hero-title").dispatchEvent("click");
  expect(await page.locator("#hero-title").getAttribute("onclick")).toBeNull();
  expect(
    await page.evaluate(() => (window as unknown as { pwned?: number }).pwned),
  ).toBeUndefined();
  expect(asked.filter((u) => u.includes("evil.example"))).toEqual([]);
});

test("explains provider errors, never repeats a paid request, and never edits the wrong page", async () => {
  await connectAndPick();
  await selectTitle();
  answer = () => ({ status: 402, error: "Insufficient credits" });
  await ask("make the heading feel like a calm evening");
  await agree();
  await expect(panel.getByText(/credit/i).last()).toBeVisible();
  expect(paid).toHaveLength(1);
  answer = () => ({ status: 429, error: "Rate limit exceeded" });
  await ask("make the heading feel like a calm evening");
  await expect.poll(() => paid.length).toBe(2);
  await panel.waitForTimeout(1500);
  expect(paid).toHaveLength(2);

  answer = async () => {
    await page.goto(`${site.url}other`);
    return { plan: planFor(colorOp("rgb(5, 5, 5)")) };
  };
  await ask("make the heading feel like a calm evening");
  await expect(panel.getByText(/You moved to another page/)).toBeVisible();
  expect(await titleColor()).not.toBe("rgb(5, 5, 5)");
});

test("sends a screenshot only after the user turns that on", async () => {
  await connectAndPick();
  await selectTitle();
  await ask("make the heading feel like a calm evening");
  await agree();
  await expect.poll(() => paid.length).toBe(1);
  expect(paid[0]).not.toContain("data:image/jpeg");
  await panel.getByRole("button", { name: "Reject" }).click();

  await openTab("Settings");
  await panel.getByLabel(/Send screenshot to AI/).check();
  await ask("make the heading feel like a sunny morning");
  await expect.poll(() => paid.length).toBe(2);
  expect(paid[1]).toContain("data:image/jpeg;base64,");
});

test("creates a picture with the user's Gemini key and a model they picked", async () => {
  const pixel =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const sent: string[] = [];
  await browser.context.route("https://generativelanguage.googleapis.com/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: HEADERS });
    if (request.method() === "GET") {
      const model = (name: string) => ({
        name: `models/${name}`,
        displayName: name,
        inputTokenLimit: 1_000_000,
        outputTokenLimit: 8192,
        supportedGenerationMethods: ["generateContent"],
      });
      return route.fulfill({
        headers: HEADERS,
        json: { models: [model("gemini-test-flash"), model("gemini-test-flash-image")] },
      });
    }
    sent.push(`${request.url()} ${request.postData()}`);
    return route.fulfill({
      headers: HEADERS,
      json: {
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: "image/png", data: pixel } }] } },
        ],
      },
    });
  });
  await openTab("Settings");
  await panel.getByLabel("AI provider").selectOption("gemini");
  await panel.getByLabel("Your Google Gemini API key").fill("AIza-test-key-0000");
  await panel.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(panel.getByText("does not list prices here")).toBeVisible();
  await expect(panel.getByRole("radio")).toHaveCount(1);

  await panel.getByTitle("Activate Editor").click();
  await expect(panel.getByRole("button", { name: "Deactivate" })).toBeVisible();
  await page.locator("#hero-img").click();
  await openTab("Design");
  await panel.getByRole("tab", { name: "Content" }).click();
  await panel.getByLabel("Image model").selectOption("gemini-test-flash-image");
  await panel.getByLabel("Describe an image to generate").fill("a quiet lake");
  await panel.getByRole("button", { name: "Create" }).click();
  await agree();
  await expect.poll(() => page.locator("#hero-img").getAttribute("src")).toMatch(/^data:image\//);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("gemini-test-flash-image");
  // The key travels in a header, never in the address
  expect(sent[0]).not.toContain("AIza-test-key-0000");
});
