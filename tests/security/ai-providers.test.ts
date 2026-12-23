import { afterEach, describe, expect, it, vi } from "vitest";
import {
  connectProvider,
  generateText,
  isFreeModel,
  PROVIDERS,
  requestAIEditPlan,
  type ProviderId,
  type ProviderModel,
} from "@webmorph/ai-engine";
import type { CollectedAIContext } from "@webmorph/context-engine";

const KEY = "user-key-1234567890";
const model = (over: Partial<ProviderModel> = {}): ProviderModel => ({
  id: "m1",
  name: "M1",
  group: "G",
  kind: "text",
  ...over,
});

/** Answers by the start of the URL and remembers every request. */
function mockFetch(routes: Record<string, (url: string, init: RequestInit) => Response>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const route = Object.keys(routes).find((prefix) => url.startsWith(prefix));
    if (!route) throw new TypeError("Failed to fetch");
    return routes[route]!(url, init);
  });
  return calls;
}
const sse = (...events: unknown[]) =>
  new Response(events.map((e) => `data: ${typeof e === "string" ? e : JSON.stringify(e)}\r\n\r\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("model discovery", () => {
  it("OpenRouter: checks the key first, reads prices, and hides models that cannot be used", async () => {
    const text = { input_modalities: ["text"], output_modalities: ["text"] };
    const base = { context_length: 128000, architecture: text, supported_parameters: [], created: 1 };
    const calls = mockFetch({
      "https://openrouter.ai/api/v1/key": () =>
        Response.json({ data: { is_free_tier: true, usage: 1.5, limit_remaining: null } }),
      "https://openrouter.ai/api/v1/models": () =>
        Response.json({
          data: [
            { ...base, id: "acme/a", name: "Acme: A", pricing: { prompt: "0.0000001", completion: "0.0000005" } },
            { ...base, id: "acme/a", name: "Acme: A again", pricing: { prompt: "0", completion: "0" } },
            { ...base, id: "acme/a:free", name: "Acme: A (free)", pricing: { prompt: "0", completion: "0" } },
            { ...base, id: "acme/a:batch", name: "Acme: A (batch)", pricing: { prompt: "0", completion: "0" } },
            { ...base, id: "acme/per-request", name: "Acme: Per request", pricing: { prompt: "0", completion: "0", request: "0.01" } },
            { ...base, id: "openrouter/auto", name: "Auto", pricing: { prompt: "-1", completion: "-1" } },
            { ...base, id: "~acme/latest", name: "Acme: Latest", pricing: { prompt: "0", completion: "0" } },
            { ...base, id: "acme/tiny", name: "Acme: Tiny", context_length: 4096, pricing: { prompt: "0", completion: "0" } },
            { ...base, id: "acme/music", name: "Acme: Music", architecture: { input_modalities: ["text"], output_modalities: ["text", "audio"] }, pricing: {} },
          ],
        }),
    });
    const { account, models } = await connectProvider("openrouter", KEY);
    expect(calls[0]!.url).toBe("https://openrouter.ai/api/v1/key");
    expect(account).toEqual({ freeTier: true, usedUsd: 1.5, limitRemainingUsd: null });
    expect(models.map((m) => m.id).sort()).toEqual(["acme/a", "acme/a:free", "acme/per-request"]);
    const byId = Object.fromEntries(models.map((m) => [m.id, m]));
    expect(byId["acme/a"]).toMatchObject({ name: "A", group: "Acme", pricing: { input: 0.1, output: 0.5 } });
    expect(models.filter(isFreeModel).map((m) => m.id)).toEqual(["acme/a:free"]);
  });

  it("Anthropic: follows every page, skips retired models and sends the browser header", async () => {
    const calls = mockFetch({
      "https://api.anthropic.com/v1/models": (url) =>
        url.includes("after_id=c1")
          ? Response.json({ data: [{ id: "c2", display_name: "C2", line: "opus" }, { id: "c3", lifecycle: "retired" }], has_more: false, last_id: "c3" })
          : Response.json({
              data: [{ id: "c1", display_name: "C1", line: "haiku", max_input_tokens: 200000, capabilities: { effort: { low: { supported: true } }, image_input: { supported: true } } }],
              has_more: true,
              last_id: "c1",
            }),
    });
    const { models } = await connectProvider("anthropic", KEY);
    expect(models.map((m) => m.id)).toEqual(["c1", "c2"]);
    expect(models[0]).toMatchObject({ group: "Claude Haiku", vision: true, lowEffort: true });
    // The list has no prices, so nothing may be called free
    expect(models.some(isFreeModel)).toBe(false);
    expect(new Headers(calls[0]!.init.headers).get("anthropic-dangerous-direct-browser-access")).toBe("true");
  });

  it("Gemini: pages by token and separates picture models from text models", async () => {
    const generate = { supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1_000_000 };
    mockFetch({
      "https://generativelanguage.googleapis.com/v1beta/models": (url) =>
        url.includes("pageToken=t2")
          ? Response.json({ models: [{ ...generate, name: "models/gemini-2.5-flash", thinking: true }] })
          : Response.json({
              models: [
                { ...generate, name: "models/gemini-3.8-flash", displayName: "Gemini 3.8 Flash", thinking: true },
                { ...generate, name: "models/gemini-3.1-flash-image" },
                { ...generate, name: "models/gemini-3.8-flash-tts" },
                { name: "models/embedding-001", supportedGenerationMethods: ["embedContent"] },
              ],
              nextPageToken: "t2",
            }),
    });
    const { models } = await connectProvider("gemini", KEY);
    const byId = Object.fromEntries(models.map((m) => [m.id, m]));
    expect(Object.keys(byId).sort()).toEqual(["gemini-2.5-flash", "gemini-3.1-flash-image", "gemini-3.8-flash"]);
    expect(byId["gemini-3.1-flash-image"]!.kind).toBe("image");
    expect(byId["gemini-3.8-flash"]!.lowEffort).toBe(true);
    expect(byId["gemini-2.5-flash"]!.lowEffort).toBe(false);
  });

  it("OpenAI, Groq, DeepSeek and Mistral: keeps only models that can chat", async () => {
    mockFetch({
      "https://api.openai.com/v1/models": () =>
        Response.json({ data: ["gpt-5.2", "gpt-5.2-pro", "gpt-4o-realtime-preview", "gpt-image-2", "whisper-1", "text-embedding-3-large", "o4-mini", "sora-2"].map((id) => ({ id })) }),
      "https://api.groq.com/openai/v1/models": () =>
        Response.json({ data: [{ id: "llama-x", active: true, context_window: 131072, owned_by: "Meta" }, { id: "old", active: false }, { id: "whisper-large-v3", active: true }] }),
      "https://api.deepseek.com/models": () =>
        Response.json({ data: [{ id: "deepseek-flash", context_window: 1_000_000, input_modalities: ["text", "image"], output_modalities: ["text"] }] }),
      "https://api.mistral.ai/v1/models": () =>
        Response.json([
          { id: "mistral-large", capabilities: { completion_chat: true, vision: true }, max_context_length: 128000 },
          { id: "mistral-embed", capabilities: { completion_chat: false } },
        ]),
    });
    const ids = async (id: ProviderId) => (await connectProvider(id, KEY)).models.map((m) => m.id).sort();
    expect(await ids("openai")).toEqual(["gpt-5.2", "o4-mini"]);
    expect(await ids("groq")).toEqual(["llama-x"]);
    expect(await ids("deepseek")).toEqual(["deepseek-flash"]);
    expect(await ids("mistral")).toEqual(["mistral-large"]);
  });

  it("reports a wrong key once, without retrying and without repeating the key", async () => {
    const calls = mockFetch({
      "https://generativelanguage.googleapis.com": () =>
        Response.json({ error: { message: `Bad key ${KEY}`, details: [{ reason: "API_KEY_INVALID" }] } }, { status: 400 }),
    });
    const err = await connectProvider("gemini", KEY).catch((e) => e);
    expect(err.code).toBe("invalid-key");
    expect(err.message).not.toContain(KEY);
    expect(calls).toHaveLength(1);
  });
});

describe("generation", () => {
  const streams: Record<ProviderId, Response> = {} as never;
  const openAIStream = () =>
    sse(
      { choices: [{ delta: { content: "hel" } }] },
      { choices: [{ delta: { content: "lo" }, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } },
      "[DONE]",
    );
  for (const id of ["openrouter", "openai", "deepseek", "groq", "mistral"] as const) streams[id] = openAIStream();
  streams.anthropic = sse(
    { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 1 } } },
    { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hidden" } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "hello" } },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } },
  );
  streams.gemini = sse(
    { candidates: [{ content: { parts: [{ text: "hidden", thought: true }, { text: "hel" }] } }] },
    { candidates: [{ content: { parts: [{ text: "lo" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 } },
  );

  it.each(Object.keys(PROVIDERS) as ProviderId[])("%s: streams the answer and sends the key only in a header", async (id) => {
    const calls = mockFetch({ "https://": () => streams[id] });
    const res = await generateText(id, KEY, { model: model(), system: "s", prompt: "p" });
    expect(res).toMatchObject({ text: "hello", usage: { inputTokens: 10, outputTokens: 2 } });
    const { url, init } = calls[0]!;
    expect(url).toMatch(new RegExp(`^${PROVIDERS[id].origin.replace("/*", "")}/`));
    expect(url + String(init.body)).not.toContain(KEY);
    expect([...new Headers(init.headers).values()].join()).toContain(KEY);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error" });
  });

  it.each([
    [402, "{}", "no-credit"],
    [403, "{}", "no-access"],
    [404, "{}", "model-gone"],
    [429, "{}", "rate-limit"],
    [429, '{"error":{"code":"credit_balance_exhausted"}}', "no-credit"],
    [400, '{"error":{"message":"Your credit balance is too low"}}', "no-credit"],
    [503, "{}", "unavailable"],
    [422, "{}", "bad-request"],
  ])("never repeats a paid request after HTTP %i %s", async (status, body, code) => {
    const calls = mockFetch({ "https://": () => new Response(body, { status }) });
    await expect(generateText("openai", KEY, { model: model(), system: "s", prompt: "p" })).rejects.toMatchObject({ code });
    expect(calls).toHaveLength(1);
  });

  it("reports answers that were cut, refused, broken off or failed halfway", async () => {
    const ask = (res: Response) => {
      vi.restoreAllMocks();
      mockFetch({ "https://": () => res });
      return generateText("openrouter", KEY, { model: model(), system: "s", prompt: "p" }).catch((e) => e.code);
    };
    expect(await ask(sse({ choices: [{ delta: { content: "{" }, finish_reason: "length" }] }))).toBe("truncated");
    expect(await ask(sse({ choices: [{ delta: {}, finish_reason: "content_filter" }] }))).toBe("refused");
    expect(await ask(sse({ choices: [{ delta: { content: "{" } }] }))).toBe("network");
    expect(await ask(sse({ error: { code: 429, message: "slow down" }, choices: [{ finish_reason: "error" }] }))).toBe("rate-limit");
  });

  it("can be cancelled, and gives up on a silent model", async () => {
    const hang = () =>
      vi.spyOn(globalThis, "fetch").mockImplementation(
        (_url, init) => new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason))),
      );
    hang();
    const user = new AbortController();
    const cancelled = generateText("groq", KEY, { model: model(), system: "s", prompt: "p", signal: user.signal });
    user.abort();
    await expect(cancelled).rejects.toMatchObject({ code: "cancelled" });

    vi.useFakeTimers();
    const silent = expect(generateText("groq", KEY, { model: model(), system: "s", prompt: "p" })).rejects.toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(90_001);
    await silent;
  });
});

describe("edit plans", () => {
  const context = { scope: "selected-element", url: "https://site.test/", sanitizedHtmlFenced: "<p>Hi</p>" } as CollectedAIContext;
  const plan = (operations: unknown[]) => JSON.stringify({ summary: "s", operations });
  const ask = (text: string, over: Partial<ProviderModel> = {}) => {
    const calls = mockFetch({ "https://": () => sse({ choices: [{ delta: { content: text }, finish_reason: "stop" }] }) });
    return {
      calls,
      result: requestAIEditPlan({ provider: "openrouter", key: KEY, model: model(over), prompt: "make it red", context, history: [] }),
    };
  };

  it("returns the safe part of a plan and refuses a plan with nothing safe in it", async () => {
    const good = await ask(
      plan([
        { type: "setStyle", target: "el_1", properties: { color: "red" } },
        { type: "runScript", code: "alert(1)" },
      ]),
    ).result;
    expect(good.plan.operations).toHaveLength(1);
    vi.restoreAllMocks();
    await expect(ask(plan([{ type: "runScript", code: "alert(1)" }])).result).rejects.toMatchObject({ code: "bad-response" });
    vi.restoreAllMocks();
    await expect(ask("Sure! I did it.").result).rejects.toMatchObject({ code: "bad-response" });
  });

  it("fits the page and the answer into a small model", async () => {
    const { calls, result } = ask(plan([{ type: "setStyle", target: "el_1", properties: { color: "red" } }]), { contextTokens: 16_000 });
    await result;
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.max_tokens).toBe(8000);
  });
});
