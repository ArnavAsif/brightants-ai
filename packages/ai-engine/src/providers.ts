/**
 * Bring-your-own-key AI providers. Every request goes straight from the extension to the
 * provider the user picked, with the user's own key. Nothing here retries a paid request.
 */
import { redactSensitiveText } from "@webmorph/security-engine";

export const PROVIDER_IDS = ["openrouter", "anthropic", "gemini", "openai", "deepseek", "groq", "mistral"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export interface ProviderModel {
  /** The provider's own id, sent back unchanged. */
  id: string;
  name: string;
  /** Upstream company on OpenRouter, model family elsewhere. */
  group: string;
  kind: "text" | "image";
  createdAt?: number;
  contextTokens?: number;
  maxOutputTokens?: number;
  /** USD per million tokens. Missing when the provider's model list does not state prices. */
  pricing?: { input: number; output: number };
  /** Capabilities stay undefined when the provider does not report them. */
  vision?: boolean;
  reasoning?: boolean;
  structuredOutput?: boolean;
  /** The provider lists a "low" reasoning setting for this model. */
  lowEffort?: boolean;
  retiresOn?: string;
}

export const isFreeModel = (model: ProviderModel): boolean =>
  model.pricing !== undefined && model.pricing.input === 0 && model.pricing.output === 0;

export type ProviderErrorCode =
  | "invalid-key"
  | "no-credit"
  | "rate-limit"
  | "no-access"
  | "model-gone"
  | "bad-request"
  | "unavailable"
  | "network"
  | "timeout"
  | "cancelled"
  | "refused"
  | "truncated"
  | "bad-response";

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export interface AccountInfo {
  freeTier?: boolean;
  usedUsd?: number;
  /** Left under the limit of this key; null means the key has no limit of its own. */
  limitRemainingUsd?: number | null;
}

export interface TextRequest {
  model: ProviderModel;
  system: string;
  prompt: string;
  images?: Array<{ mimeType: string; data: string }>;
  maxOutputTokens?: number;
  signal?: AbortSignal;
  onText?: (textSoFar: string) => void;
}

export interface TextResult {
  text: string;
  usage?: { inputTokens: number; outputTokens: number; costUsd?: number };
}

interface StreamState {
  text: string;
  finish?: string;
  usage?: TextResult["usage"];
}

export interface ProviderAdapter {
  id: ProviderId;
  name: string;
  /** Host permission the extension asks for when the user connects. */
  origin: string;
  keyPage: string;
  pricingPage: string;
  headers: (key: string) => Record<string, string>;
  /** Only where the model list is public and therefore says nothing about the key. */
  checkKey?: (key: string, signal?: AbortSignal) => Promise<AccountInfo>;
  listModels: (key: string, signal?: AbortSignal) => Promise<ProviderModel[]>;
  textRequest: (req: TextRequest) => { url: string; body: unknown };
  readEvent: (event: Json, state: StreamState) => void;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- provider replies are untyped until each field is checked
type Json = any;

const MAX_OUTPUT_TOKENS = 16_000;
/** A model that sends nothing at all for this long is treated as stuck. */
const SILENCE_MS = 90_000;
const TOTAL_MS = 300_000;
const MAX_LIST_PAGES = 20;
/** The system prompt, a small page section and an answer do not fit in less. */
const MIN_CONTEXT_TOKENS = 16_000;

const num = (value: unknown): number | undefined => {
  const n = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};
const seconds = (value: unknown): number | undefined => (num(value) ? num(value)! * 1000 : undefined);
const titleCase = (slug: string): string =>
  slug.replace(/[-_]+/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Provider messages can repeat part of the key or of the page, so they are shortened and redacted. */
function detailOf(body: string, key: string): string {
  let json: Json;
  try {
    json = JSON.parse(body);
  } catch {
    return "";
  }
  const raw = json?.error?.message ?? json?.message ?? json?.detail;
  if (typeof raw !== "string") return "";
  return redactSensitiveText(raw.replaceAll(key, "[key]")).replace(/\s+/g, " ").slice(0, 220);
}

export function toProviderError(name: string, status: number, body: string, key = ""): ProviderError {
  const detail = detailOf(body, key || "\0");
  const because = detail ? ` ${name} says: "${detail}"` : "";
  if (status === 401 || /API_KEY_INVALID/.test(body)) {
    return new ProviderError("invalid-key", `${name} did not accept this API key. Check it, or create a new one.${because}`);
  }
  if (
    status === 402 ||
    /credit_balance_exhausted|insufficient_quota|(spend|usage)_limit_exceeded|credit balance is too low/i.test(body)
  ) {
    return new ProviderError("no-credit", `Your ${name} account has not enough credit or reached its spending limit.${because}`);
  }
  if (status === 429) {
    return new ProviderError("rate-limit", `${name} limits how often you can ask. Wait a moment, or pick another model.${because}`);
  }
  if (status === 403) {
    return new ProviderError("no-access", `Your ${name} account may not use this.${because}`);
  }
  if (status === 404) {
    return new ProviderError("model-gone", `${name} no longer offers this model to your account. Pick another one in Settings.${because}`);
  }
  if (status === 408 || status >= 500) {
    return new ProviderError("unavailable", `${name} is busy or down right now (HTTP ${status}). Try again shortly.${because}`);
  }
  return new ProviderError("bad-request", `${name} refused the request (HTTP ${status}).${because}`);
}

async function send(
  adapter: ProviderAdapter,
  key: string,
  url: string,
  init: { body?: unknown; signal?: AbortSignal } = {},
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.body === undefined ? "GET" : "POST",
      headers: {
        ...adapter.headers(key),
        ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      // A redirect would carry the key to an address the user never agreed to
      redirect: "error",
    });
  } catch (err) {
    if (init.signal?.aborted) throw abortError(adapter, init.signal);
    throw new ProviderError(
      "network",
      `Could not reach ${adapter.name}. Check your internet connection.${err instanceof TypeError ? "" : ` (${String(err)})`}`,
    );
  }
  if (!res.ok) throw toProviderError(adapter.name, res.status, await res.text().catch(() => ""), key);
  return res;
}

function abortError(adapter: ProviderAdapter, signal: AbortSignal): ProviderError {
  return signal.reason === "timeout" || signal.reason?.name === "TimeoutError"
    ? new ProviderError(
        "timeout",
        `${adapter.name} stopped answering. ${adapter.name} may still charge for this request, so it was not sent again.`,
      )
    : new ProviderError("cancelled", "Stopped.");
}

/** Reading a list costs nothing, so one retry after a short wait is safe here. */
async function getJson(adapter: ProviderAdapter, key: string, url: string, signal?: AbortSignal): Promise<Json> {
  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(20_000);
    try {
      const res = await send(adapter, key, url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      return await res.json().catch(() => {
        throw new ProviderError("bad-response", `${adapter.name} sent a model list that could not be read.`);
      });
    } catch (err) {
      const passing = err instanceof ProviderError && ["network", "unavailable", "rate-limit"].includes(err.code);
      if (timeout.aborted && !signal?.aborted) {
        throw new ProviderError("timeout", `${adapter.name} did not answer in time. Try again.`);
      }
      if (attempt > 0 || !passing || signal?.aborted) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

/** Follows a cursor until the list ends, or a page repeats. */
async function getPages(
  adapter: ProviderAdapter,
  key: string,
  firstUrl: string,
  next: (page: Json) => [param: string, cursor: unknown],
  signal?: AbortSignal,
): Promise<Json[]> {
  const pages: Json[] = [];
  const seen = new Set<string>();
  let url: string | null = firstUrl;
  while (url && pages.length < MAX_LIST_PAGES) {
    const page = await getJson(adapter, key, url, signal);
    pages.push(page);
    const [param, cursor] = next(page);
    if (typeof cursor !== "string" || !cursor || seen.has(cursor)) break;
    seen.add(cursor);
    const nextUrl: URL = new URL(firstUrl);
    nextUrl.searchParams.set(param, cursor);
    url = nextUrl.href;
  }
  return pages;
}

const asList = (value: unknown): Json[] => (Array.isArray(value) ? value : []);

/** Drops broken, repeated and too small entries, newest first inside each group. */
function tidy(models: Array<ProviderModel | null>): ProviderModel[] {
  const byId = new Map<string, ProviderModel>();
  for (const model of models) {
    if (!model || typeof model.id !== "string" || !model.id || byId.has(model.id)) continue;
    if (model.kind === "text" && model.contextTokens !== undefined && model.contextTokens < MIN_CONTEXT_TOKENS) continue;
    byId.set(model.id, model);
  }
  return [...byId.values()].sort(
    (a, b) => a.group.localeCompare(b.group) || (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.name.localeCompare(b.name),
  );
}

const NOT_FOR_CHAT = /whisper|tts|speech|audio|realtime|transcri|embed|moderation|guard|orpheus|ocr|rerank/i;

// --- OpenAI-style APIs -------------------------------------------------------------------------

function openAIStyle(options: {
  id: ProviderId;
  name: string;
  api: string;
  keyPage: string;
  pricingPage: string;
  outputField: "max_tokens" | "max_completion_tokens";
  /** Extra request fields, for example JSON mode where the provider documents it. */
  extras?: (model: ProviderModel) => Record<string, unknown>;
  toModel: (raw: Json) => ProviderModel | null;
  checkKey?: (adapter: ProviderAdapter, key: string, signal?: AbortSignal) => Promise<AccountInfo>;
}): ProviderAdapter {
  const adapter: ProviderAdapter = {
    id: options.id,
    name: options.name,
    origin: `${new URL(options.api).origin}/*`,
    keyPage: options.keyPage,
    pricingPage: options.pricingPage,
    headers: (key) => ({ Authorization: `Bearer ${key}` }),
    checkKey: options.checkKey && ((key, signal) => options.checkKey!(adapter, key, signal)),
    listModels: async (key, signal) => {
      const pages = await getPages(
        adapter,
        key,
        `${options.api}/models`,
        (page) => ["after", page?.has_more ? page.last_id : null],
        signal,
      );
      return tidy(pages.flatMap((page) => asList(Array.isArray(page) ? page : page?.data)).map(options.toModel));
    },
    textRequest: ({ model, system, prompt, images = [], maxOutputTokens = MAX_OUTPUT_TOKENS }) => ({
      url: `${options.api}/chat/completions`,
      body: {
        model: model.id,
        stream: true,
        [options.outputField]: Math.min(maxOutputTokens, model.maxOutputTokens ?? maxOutputTokens),
        ...options.extras?.(model),
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: images.length
              ? [
                  { type: "text", text: prompt },
                  ...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mimeType};base64,${i.data}` } })),
                ]
              : prompt,
          },
        ],
      },
    }),
    readEvent: (event, state) => {
      const choice = event?.choices?.[0];
      if (typeof choice?.delta?.content === "string") state.text += choice.delta.content;
      if (choice?.finish_reason) {
        state.finish = { stop: "ok", length: "truncated", content_filter: "refused" }[choice.finish_reason as string] ?? "ok";
      }
      const usage = event?.usage ?? event?.x_groq?.usage;
      if (usage) {
        state.usage = {
          inputTokens: num(usage.prompt_tokens) ?? 0,
          outputTokens: num(usage.completion_tokens) ?? 0,
          costUsd: num(usage.cost),
        };
      }
    },
  };
  return adapter;
}

const openrouter = openAIStyle({
  id: "openrouter",
  name: "OpenRouter",
  api: "https://openrouter.ai/api/v1",
  keyPage: "https://openrouter.ai/settings/keys",
  pricingPage: "https://openrouter.ai/models",
  outputField: "max_tokens",
  extras: (model) => ({
    ...(model.structuredOutput ? { response_format: { type: "json_object" } } : {}),
    ...(model.lowEffort ? { reasoning: { effort: "low" } } : {}),
  }),
  // The model list is public, so it cannot tell whether a key is real
  checkKey: async (adapter, key, signal) => {
    const { data } = await getJson(adapter, key, "https://openrouter.ai/api/v1/key", signal);
    return {
      freeTier: typeof data?.is_free_tier === "boolean" ? data.is_free_tier : undefined,
      usedUsd: num(data?.usage),
      limitRemainingUsd: data?.limit_remaining === null ? null : num(data?.limit_remaining),
    };
  },
  toModel: (m) => {
    const outputs = asList(m?.architecture?.output_modalities);
    const inputs = asList(m?.architecture?.input_modalities);
    const id = String(m?.id ?? "");
    if (!inputs.includes("text") || !outputs.includes("text") || outputs.some((o) => o === "audio" || o === "video")) return null;
    // ":batch" only works in the Batch API. "~name" and routers (price -1) can switch to a dearer model by themselves.
    if (id.endsWith(":batch") || id.startsWith("~")) return null;
    const prices = Object.values(m?.pricing ?? {}).map(num).filter((p) => p !== undefined);
    if (prices.some((p) => p < 0)) return null;
    const input = num(m?.pricing?.prompt);
    const output = num(m?.pricing?.completion);
    // Some models have free tokens but charge per request or per picture
    const hiddenCost = input === 0 && output === 0 && prices.some((p) => p > 0);
    const params = asList(m?.supported_parameters);
    const [company, name] = String(m?.name ?? id).split(/:\s+(.+)/);
    return {
      id,
      name: name ?? company ?? id,
      group: name && company ? company : titleCase(id.split("/")[0] ?? "Other"),
      kind: "text",
      createdAt: seconds(m?.created),
      contextTokens: num(m?.context_length),
      maxOutputTokens: num(m?.top_provider?.max_completion_tokens),
      pricing:
        input === undefined || output === undefined || hiddenCost
          ? undefined
          : { input: Number((input * 1e6).toPrecision(6)), output: Number((output * 1e6).toPrecision(6)) },
      vision: inputs.includes("image"),
      reasoning: params.includes("reasoning"),
      structuredOutput: params.includes("response_format"),
      lowEffort: asList(m?.reasoning?.supported_efforts).includes("low"),
      retiresOn: typeof m?.expiration_date === "string" ? m.expiration_date : undefined,
    };
  },
});

const openai = openAIStyle({
  id: "openai",
  name: "OpenAI",
  api: "https://api.openai.com/v1",
  keyPage: "https://platform.openai.com/settings/organization/api-keys",
  pricingPage: "https://openai.com/api/pricing/",
  outputField: "max_completion_tokens",
  extras: () => ({ response_format: { type: "json_object" }, stream_options: { include_usage: true } }),
  toModel: (m) => {
    const id = String(m?.id ?? "");
    // OpenAI lists only ids, so what a model can do has to be read from its name.
    // "-pro", codex and deep-research models do not answer on the chat endpoint.
    if (!/^(ft:)?(gpt-|chatgpt-|o\d)/.test(id) || NOT_FOR_CHAT.test(id)) return null;
    if (/image|instruct|search|codex|computer-use|deep-research|-pro(-|$)/.test(id)) return null;
    const family = /^(?:ft:)?(gpt-\d+(?:\.\d+)?|chatgpt|o\d)/.exec(id)?.[1] ?? "Other";
    return {
      id,
      name: id,
      group: id.startsWith("ft:") ? "Fine-tuned" : family.replace(/^gpt/, "GPT").replace(/^chatgpt/, "ChatGPT"),
      kind: "text",
      createdAt: seconds(m?.created),
      retiresOn: typeof m?.shutdown_date === "string" ? m.shutdown_date : undefined,
    };
  },
});

const deepseek = openAIStyle({
  id: "deepseek",
  name: "DeepSeek",
  api: "https://api.deepseek.com",
  keyPage: "https://platform.deepseek.com/api_keys",
  pricingPage: "https://api-docs.deepseek.com/quick_start/pricing",
  outputField: "max_tokens",
  extras: () => ({ response_format: { type: "json_object" }, stream_options: { include_usage: true } }),
  toModel: (m) => {
    const outputs = asList(m?.output_modalities);
    if (outputs.length && !outputs.includes("text")) return null;
    const id = String(m?.id ?? "");
    return {
      id,
      name: String(m?.name ?? id),
      group: "DeepSeek",
      kind: "text",
      contextTokens: num(m?.context_window),
      maxOutputTokens: num(m?.max_output_tokens),
      vision: m?.input_modalities ? asList(m.input_modalities).includes("image") : undefined,
      reasoning: m?.effort ? true : undefined,
    };
  },
});

const groq = openAIStyle({
  id: "groq",
  name: "Groq",
  api: "https://api.groq.com/openai/v1",
  keyPage: "https://console.groq.com/keys",
  pricingPage: "https://groq.com/pricing",
  outputField: "max_completion_tokens",
  toModel: (m) => {
    const id = String(m?.id ?? "");
    // "compound" is an agent that searches the web by itself, not a plain model
    if (m?.active === false || NOT_FOR_CHAT.test(id) || /compound/.test(id)) return null;
    return {
      id,
      name: titleCase(id.split("/").pop() ?? id),
      group: String(m?.owned_by ?? "Groq"),
      kind: "text",
      createdAt: seconds(m?.created),
      contextTokens: num(m?.context_window),
      maxOutputTokens: num(m?.max_completion_tokens),
    };
  },
});

const mistral = openAIStyle({
  id: "mistral",
  name: "Mistral",
  api: "https://api.mistral.ai/v1",
  keyPage: "https://console.mistral.ai/api-keys",
  pricingPage: "https://mistral.ai/pricing",
  outputField: "max_tokens",
  extras: () => ({ response_format: { type: "json_object" } }),
  toModel: (m) => {
    const id = String(m?.id ?? "");
    if (m?.capabilities?.completion_chat !== true || NOT_FOR_CHAT.test(id)) return null;
    return {
      id,
      name: titleCase(id),
      group: titleCase(id.split("-")[0] ?? "Mistral"),
      kind: "text",
      createdAt: seconds(m?.created),
      contextTokens: num(m?.max_context_length),
      vision: m.capabilities.vision,
      reasoning: m.capabilities.reasoning,
      retiresOn: typeof m?.deprecation === "string" ? m.deprecation : undefined,
    };
  },
});

// --- Anthropic ---------------------------------------------------------------------------------

const anthropic: ProviderAdapter = {
  id: "anthropic",
  name: "Anthropic",
  origin: "https://api.anthropic.com/*",
  keyPage: "https://platform.claude.com/settings/keys",
  pricingPage: "https://platform.claude.com/docs/en/about-claude/pricing",
  headers: (key) => ({
    "x-api-key": key,
    "anthropic-version": "2023-06-01",
    // Anthropic requires this for calls that do not come from a server
    "anthropic-dangerous-direct-browser-access": "true",
  }),
  listModels: async (key, signal) => {
    const pages = await getPages(
      anthropic,
      key,
      "https://api.anthropic.com/v1/models?limit=1000",
      (page) => ["after_id", page?.has_more ? page.last_id : null],
      signal,
    );
    return tidy(
      pages.flatMap((page) => asList(page?.data)).map((m) => {
        if (m?.lifecycle === "retired") return null;
        const can = m?.capabilities;
        const id = String(m?.id ?? "");
        return {
          id,
          name: String(m?.display_name ?? id),
          group: m?.line ? `Claude ${titleCase(String(m.line))}` : "Claude",
          kind: "text",
          createdAt: Date.parse(m?.created_at) || undefined,
          contextTokens: num(m?.max_input_tokens),
          maxOutputTokens: num(m?.max_tokens),
          vision: can?.image_input?.supported,
          reasoning: can?.thinking?.supported,
          structuredOutput: can?.structured_outputs?.supported,
          lowEffort: can?.effort?.low?.supported === true,
          retiresOn: typeof m?.retires_at === "string" ? m.retires_at : undefined,
        };
      }),
    );
  },
  textRequest: ({ model, system, prompt, images = [], maxOutputTokens = MAX_OUTPUT_TOKENS }) => ({
    url: "https://api.anthropic.com/v1/messages",
    body: {
      model: model.id,
      stream: true,
      // Thinking counts against this too. No temperature: current Claude models reject it.
      max_tokens: Math.min(maxOutputTokens, model.maxOutputTokens ?? maxOutputTokens),
      ...(model.lowEffort ? { output_config: { effort: "low" } } : {}),
      system,
      messages: [
        {
          role: "user",
          content: [
            ...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mimeType, data: i.data } })),
            { type: "text", text: prompt },
          ],
        },
      ],
    },
  }),
  readEvent: (event, state) => {
    if (event?.type === "content_block_delta" && event.delta?.type === "text_delta") state.text += event.delta.text;
    if (event?.type === "message_start") {
      const usage = event.message?.usage;
      state.usage = {
        inputTokens:
          (num(usage?.input_tokens) ?? 0) + (num(usage?.cache_read_input_tokens) ?? 0) + (num(usage?.cache_creation_input_tokens) ?? 0),
        outputTokens: num(usage?.output_tokens) ?? 0,
      };
    }
    if (event?.type === "message_delta") {
      if (state.usage) state.usage.outputTokens = num(event.usage?.output_tokens) ?? state.usage.outputTokens;
      const reason = event.delta?.stop_reason;
      if (reason) {
        state.finish = { max_tokens: "truncated", model_context_window_exceeded: "truncated", refusal: "refused" }[reason as string] ?? "ok";
      }
    }
  },
};

// --- Gemini ------------------------------------------------------------------------------------

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";
const GEMINI_IMAGE = /-image|nano-banana/;
/** Models that answer on generateContent but not with a plain text plan. */
const GEMINI_SPECIAL = /lyria|omni|robotics|computer-use|antigravity|deep-research|customtools|live|aqa/;

const gemini: ProviderAdapter = {
  id: "gemini",
  name: "Google Gemini",
  origin: "https://generativelanguage.googleapis.com/*",
  keyPage: "https://aistudio.google.com/apikey",
  pricingPage: "https://ai.google.dev/gemini-api/docs/pricing",
  headers: (key) => ({ "x-goog-api-key": key }),
  listModels: async (key, signal) => {
    const pages = await getPages(
      gemini,
      key,
      `${GEMINI_API}/models?pageSize=1000`,
      (page) => ["pageToken", page?.nextPageToken],
      signal,
    );
    return tidy(
      pages.flatMap((page) => asList(page?.models)).map((m) => {
        const id = String(m?.name ?? "").replace(/^models\//, "");
        if (!asList(m?.supportedGenerationMethods).includes("generateContent")) return null;
        if (NOT_FOR_CHAT.test(id) || GEMINI_SPECIAL.test(id)) return null;
        const image = GEMINI_IMAGE.test(id);
        return {
          id,
          name: String(m?.displayName ?? id),
          group: image ? "Image models" : titleCase(/^gemini-\d+(\.\d+)?|^[a-z]+/.exec(id)?.[0] ?? "Other"),
          kind: image ? "image" : "text",
          contextTokens: num(m?.inputTokenLimit),
          maxOutputTokens: num(m?.outputTokenLimit),
          reasoning: typeof m?.thinking === "boolean" ? m.thinking : undefined,
          // Gemini 2.x and Gemma reject thinkingLevel
          lowEffort: m?.thinking === true && /^gemini-(?!2)/.test(id),
        };
      }),
    );
  },
  textRequest: ({ model, system, prompt, images = [], maxOutputTokens = MAX_OUTPUT_TOKENS }) => ({
    url: `${GEMINI_API}/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`,
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }, ...images.map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.data } }))],
        },
      ],
      generationConfig: {
        maxOutputTokens: Math.min(maxOutputTokens, model.maxOutputTokens ?? maxOutputTokens),
        ...(model.id.startsWith("gemma") ? {} : { responseMimeType: "application/json" }),
        ...(model.lowEffort ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
      },
    },
  }),
  readEvent: (event, state) => {
    const candidate = event?.candidates?.[0];
    for (const part of asList(candidate?.content?.parts)) {
      if (typeof part?.text === "string" && !part.thought) state.text += part.text;
    }
    if (event?.promptFeedback?.blockReason) state.finish = "refused";
    if (candidate?.finishReason) {
      state.finish = { STOP: "ok", MAX_TOKENS: "truncated" }[candidate.finishReason as string] ?? "refused";
    }
    const usage = event?.usageMetadata;
    if (usage) {
      state.usage = {
        inputTokens: num(usage.promptTokenCount) ?? 0,
        outputTokens: (num(usage.candidatesTokenCount) ?? 0) + (num(usage.thoughtsTokenCount) ?? 0),
      };
    }
  },
};

export const PROVIDERS: Record<ProviderId, ProviderAdapter> = {
  openrouter,
  anthropic,
  gemini,
  openai,
  deepseek,
  groq,
  mistral,
};

/** Checks a key and reads the models it can see. Costs nothing. */
export async function connectProvider(
  id: ProviderId,
  key: string,
  signal?: AbortSignal,
): Promise<{ account?: AccountInfo; models: ProviderModel[] }> {
  const adapter = PROVIDERS[id];
  const account = await adapter.checkKey?.(key, signal);
  const models = await adapter.listModels(key, signal);
  if (!models.some((m) => m.kind === "text")) {
    throw new ProviderError("no-access", `The key works, but ${adapter.name} offers it no model that can edit pages.`);
  }
  return { account, models };
}

async function* sseEvents(body: ReadableStream<Uint8Array>, onChunk: () => void): AsyncGenerator<Json> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      onChunk();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        const data = line.startsWith("data:") ? line.slice(5).trim() : "";
        if (!data || data === "[DONE]") continue;
        try {
          yield JSON.parse(data);
        } catch {
          // a line that is not JSON carries no text
        }
      }
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

/** One paid request. It is never repeated automatically, whatever goes wrong. */
export async function generateText(id: ProviderId, key: string, req: TextRequest): Promise<TextResult> {
  const adapter = PROVIDERS[id];
  const stuck = new AbortController();
  const signal = req.signal ? AbortSignal.any([req.signal, stuck.signal]) : stuck.signal;
  const total = setTimeout(() => stuck.abort("timeout"), TOTAL_MS);
  let silence = setTimeout(() => stuck.abort("timeout"), SILENCE_MS);
  const heard = () => {
    clearTimeout(silence);
    silence = setTimeout(() => stuck.abort("timeout"), SILENCE_MS);
  };

  try {
    const { url, body } = adapter.textRequest(req);
    const res = await send(adapter, key, url, { body, signal });
    if (!res.body) throw new ProviderError("bad-response", `${adapter.name} sent an empty answer.`);
    const state: StreamState = { text: "" };
    for await (const event of sseEvents(res.body, heard)) {
      // Errors can also arrive in the middle of a stream that started well
      if (event?.error) {
        const status = num(event.error.code) ?? (event.error.type === "rate_limit_error" ? 429 : 500);
        throw toProviderError(adapter.name, status, JSON.stringify(event), key);
      }
      const before = state.text.length;
      adapter.readEvent(event, state);
      if (state.text.length > before) req.onText?.(state.text);
    }
    if (state.finish === "refused") {
      throw new ProviderError("refused", `${adapter.name} declined to answer this request.`);
    }
    if (state.finish === "truncated") {
      throw new ProviderError("truncated", "The answer was cut off. Select a smaller part of the page, or ask for less at once.");
    }
    if (!state.finish) {
      throw new ProviderError("network", `The connection to ${adapter.name} was cut before the answer was complete.`);
    }
    return { text: state.text, usage: state.usage };
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (signal.aborted) throw abortError(adapter, signal);
    throw new ProviderError("network", `The connection to ${adapter.name} was cut before the answer was complete.`);
  } finally {
    clearTimeout(total);
    clearTimeout(silence);
  }
}

/** The smallest real request, to find out whether this account may use this model. */
export async function testModel(id: ProviderId, key: string, model: ProviderModel, signal?: AbortSignal): Promise<TextResult> {
  return generateText(id, key, {
    model,
    system: "Answer with JSON only.",
    prompt: 'Reply with exactly this JSON: {"ok":true}',
    maxOutputTokens: 2000,
    signal,
  });
}

/** Only Gemini: the other providers' picture APIs are not wired up. */
export async function generateGeminiImage(
  key: string,
  request: { modelId: string; prompt: string; aspectRatio: string },
  signal?: AbortSignal,
): Promise<string> {
  const res = await send(gemini, key, `${GEMINI_API}/models/${encodeURIComponent(request.modelId)}:generateContent`, {
    signal: signal ?? AbortSignal.timeout(120_000),
    body: {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `${request.prompt}\nProfessional, natural-looking website image. No text, captions, logos or watermarks unless explicitly requested.`,
            },
          ],
        },
      ],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: request.aspectRatio } },
    },
  });
  const json: Json = await res.json().catch(() => null);
  const image = asList(json?.candidates?.[0]?.content?.parts).find((p) => p?.inlineData?.data)?.inlineData;
  if (!image) throw new ProviderError("refused", "Gemini returned no image. Try describing it differently.");
  return `data:${image.mimeType ?? "image/png"};base64,${image.data}`;
}
