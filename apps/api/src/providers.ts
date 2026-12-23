import { setTimeout as delay } from "node:timers/promises";
import type {
  AIModelConfig,
  AIRequestPayload,
  AIProviderCapabilities,
  AIProviderType,
} from "@webmorph/shared-schema";
import { buildSystemPromptForStructuredEdits } from "@webmorph/ai-engine";

export const PROVIDER_CAPABILITIES: Record<AIProviderType, AIProviderCapabilities> = {
  openai: {
    streaming: true,
    structuredOutputs: true,
    vision: true,
    toolCalling: true,
    promptCaching: true,
    maxContextTokens: 128_000,
  },
  anthropic: {
    streaming: true,
    structuredOutputs: true,
    vision: true,
    toolCalling: true,
    promptCaching: true,
    maxContextTokens: 200_000,
  },
  gemini: {
    streaming: true,
    structuredOutputs: true,
    vision: true,
    toolCalling: true,
    promptCaching: true,
    maxContextTokens: 1_000_000,
  },
  "openai-compatible": {
    streaming: true,
    structuredOutputs: false,
    vision: false,
    toolCalling: false,
    promptCaching: false,
    maxContextTokens: 32_000,
  },
  ollama: {
    streaming: true,
    structuredOutputs: false,
    vision: false,
    toolCalling: false,
    promptCaching: false,
    maxContextTokens: 16_000,
  },
};

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";

export const DEFAULT_GEMINI_FALLBACK_CHAIN: readonly string[] = [
  "gemini-4-hydrogen",
  "gemini-helium",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
];

/** A model still silent after this long keeps running, but the next one starts beside it. */
const GEMINI_HEDGE_MS = 12_000;

const SAFE_MODEL_ID_RE = /^[a-zA-Z0-9._:/-]{1,100}$/;

function assertValidModelId(model: string): string {
  const trimmed = model.trim();
  if (!SAFE_MODEL_ID_RE.test(trimmed) || trimmed.includes("..")) {
    throw new Error("Invalid AI model identifier.");
  }
  return trimmed;
}

export function resolveGeminiModelChain(
  requestedModel: string,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const configuredFallback = env["GEMINI_FALLBACK_MODELS"]
    ? env["GEMINI_FALLBACK_MODELS"]
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean)
    : [...DEFAULT_GEMINI_FALLBACK_CHAIN];

  const envDefault = env["DEFAULT_GEMINI_MODEL"]?.trim();
  const baseChain = [
    ...(envDefault ? [envDefault] : []),
    ...configuredFallback,
    ...DEFAULT_GEMINI_FALLBACK_CHAIN,
  ];

  const requested = requestedModel.trim();
  const rawList =
    !requested || requested.toLowerCase() === "auto" ? baseChain : [requested, ...baseChain];

  const deduped: string[] = [];
  for (const candidate of rawList) {
    const valid = assertValidModelId(candidate);
    if (!deduped.includes(valid)) {
      deduped.push(valid);
    }
  }
  return deduped;
}

/**
 * Validates server-configured base URLs (never accepts untrusted client baseUrl
 * overrides on the cloud gateway to prevent SSRF).
 */
function validateServerBaseUrl(rawUrl: string, allowLocalhost: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Server provider base URL is misconfigured.");
  }
  const isLocal = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (parsed.protocol !== "https:" && !(allowLocalhost && parsed.protocol === "http:" && isLocal)) {
    throw new Error("Provider base URL must use HTTPS.");
  }
  return parsed.toString().replace(/\/$/, "");
}

function summarizeProviderError(provider: string, status: number): string {
  if (status === 401 || status === 403) {
    return `${provider} authentication failed (HTTP ${status}). Verify the provider API key in server environment variables.`;
  }
  if (status === 429) {
    return `${provider} rate limit exceeded (HTTP 429). Please retry shortly.`;
  }
  if (status === 404) {
    return `${provider} model was not found (HTTP 404). Check the configured model name.`;
  }
  if (status >= 500) {
    return `${provider} service is temporarily unavailable (HTTP ${status}).`;
  }
  return `${provider} request failed (HTTP ${status}).`;
}

export function getConfiguredProviders(): Array<{
  provider: AIProviderType;
  configured: boolean;
  capabilities: AIProviderCapabilities;
}> {
  const isServerless = Boolean(process.env["VERCEL"]);
  const configuredMap: Record<AIProviderType, boolean> = {
    openai: Boolean(process.env["OPENAI_API_KEY"]),
    anthropic: Boolean(process.env["ANTHROPIC_API_KEY"]),
    gemini: Boolean(process.env["GEMINI_API_KEY"]),
    "openai-compatible": Boolean(process.env["OPENAI_COMPAT_BASE_URL"]),
    ollama: !isServerless && Boolean(process.env["OLLAMA_BASE_URL"]),
  };

  return (Object.keys(PROVIDER_CAPABILITIES) as AIProviderType[]).map((provider) => ({
    provider,
    configured: configuredMap[provider],
    capabilities: PROVIDER_CAPABILITIES[provider],
  }));
}

export const DEFAULT_GEMINI_IMAGE_MODELS: readonly string[] = [
  "gemini-3.1-flash-image",
  "gemini-2.5-flash-image",
];

export async function generateImage(
  request: { prompt: string; aspectRatio: string; siteTitle?: string },
  signal?: AbortSignal,
): Promise<{ dataUrl: string }> {
  const apiKey = process.env["GEMINI_API_KEY"];
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured on the backend gateway.");
  const configured = process.env["GEMINI_IMAGE_MODEL"]?.trim();
  const models = configured ? [configured] : DEFAULT_GEMINI_IMAGE_MODELS;
  const text = [
    request.prompt,
    request.siteTitle ? `It will be used on the website "${request.siteTitle}".` : "",
    "Professional, natural-looking website image. No text, captions, logos or watermarks unless explicitly requested.",
  ]
    .filter(Boolean)
    .join("\n");

  let failure = "Gemini returned no image. Try describing it differently.";
  for (const model of models) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(assertValidModelId(model))}:generateContent`,
      {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text }] }],
          generationConfig: {
            responseModalities: ["IMAGE"],
            imageConfig: { aspectRatio: request.aspectRatio },
          },
        }),
      },
    );
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      failure =
        res.status === 429 && /free_tier[^\n]*limit: 0/.test(body)
          ? "Google does not include image generation in the free Gemini plan. Enable billing for this API key in Google AI Studio, or upload an image instead."
          : summarizeProviderError("Gemini image", res.status);
      if (res.status === 429 || res.status === 404 || res.status === 503) continue;
      break;
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>;
    };
    const image = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (image?.data) return { dataUrl: `data:${image.mimeType ?? "image/png"};base64,${image.data}` };
  }
  throw new Error(failure);
}

function readImageAttachments(
  provider: AIProviderType,
  attachments: AIRequestPayload["attachments"] = [],
): Array<{ mimeType: string; data: string; dataUrl: string }> {
  if (!PROVIDER_CAPABILITIES[provider].vision) return [];
  return attachments.flatMap(({ mimeType, dataUrl }) => {
    const prefix = `data:${mimeType};base64,`;
    return dataUrl.startsWith(prefix) ? [{ mimeType, dataUrl, data: dataUrl.slice(prefix.length) }] : [];
  });
}

export async function invokeAIProvider(options: {
  modelConfig: AIModelConfig;
  prompt: string;
  contextJson: string;
  conversationHistory?: Array<{ role: "user" | "assistant"; content: string }>;
  attachments?: AIRequestPayload["attachments"];
  signal?: AbortSignal;
  geminiHedgeMs?: number;
}): Promise<{ rawText: string; resolvedModel?: string }> {
  const { modelConfig, prompt, contextJson, conversationHistory, signal } = options;
  const modelId = assertValidModelId(modelConfig.model);
  const images = readImageAttachments(modelConfig.provider, options.attachments);
  const systemPrompt = buildSystemPromptForStructuredEdits();
  const recentHistory = (conversationHistory ?? [])
    .filter((m) => m.content && !/cannot reach|unexpected end|error/i.test(m.content))
    .slice(-6)
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content.slice(0, 400)}`)
    .join("\n");
  const historyBlock = recentHistory ? `Recent Conversation:\n${recentHistory}\n\n` : "";
  const userMessage = `${historyBlock}User Request: ${prompt}\n\nContext JSON:\n${contextJson}`;
  const isServerless = Boolean(process.env["VERCEL"]);

  switch (modelConfig.provider) {
    case "openai":
    case "openai-compatible": {
      const apiKey =
        modelConfig.provider === "openai"
          ? process.env["OPENAI_API_KEY"]
          : process.env["OPENAI_COMPAT_API_KEY"] ?? "";
      // Security: never allow untrusted client baseUrl overrides on the gateway (prevents SSRF)
      const rawBaseUrl =
        modelConfig.provider === "openai"
          ? "https://api.openai.com/v1"
          : process.env["OPENAI_COMPAT_BASE_URL"] ?? "";
      if (modelConfig.provider === "openai" && !apiKey) {
        throw new Error("OPENAI_API_KEY is not configured on the backend gateway.");
      }
      if (!rawBaseUrl) {
        throw new Error("OPENAI_COMPAT_BASE_URL is not configured on the backend gateway.");
      }
      const baseUrl = validateServerBaseUrl(rawBaseUrl, !isServerless);
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: modelId,
          temperature: modelConfig.temperature,
          max_tokens: modelConfig.maxTokens,
          response_format: PROVIDER_CAPABILITIES[modelConfig.provider].structuredOutputs
            ? { type: "json_object" }
            : undefined,
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content:
                images.length > 0
                  ? [
                      { type: "text", text: userMessage },
                      ...images.map((i) => ({ type: "image_url", image_url: { url: i.dataUrl } })),
                    ]
                  : userMessage,
            },
          ],
        }),
      });
      if (!res.ok) {
        console.error(`[brightants-api] ${modelConfig.provider} error HTTP ${res.status}`);
        throw new Error(summarizeProviderError(modelConfig.provider, res.status));
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return { rawText: json.choices?.[0]?.message?.content ?? "" };
    }

    case "anthropic": {
      const apiKey = process.env["ANTHROPIC_API_KEY"];
      if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not configured on the backend gateway.");
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: modelId,
          // Thinking counts against max_tokens. No temperature: current Claude models reject it.
          max_tokens: Math.max(modelConfig.maxTokens, 16_000),
          // Claude 3.x, Haiku 4.5 and Sonnet 4.5 reject effort
          ...(/claude-3|(haiku|sonnet)-4-5/.test(modelId) ? {} : { output_config: { effort: "low" } }),
          system: systemPrompt,
          messages: [
            {
              role: "user",
              content: [
                ...images.map((i) => ({
                  type: "image",
                  source: { type: "base64", media_type: i.mimeType, data: i.data },
                })),
                { type: "text", text: userMessage },
              ],
            },
          ],
        }),
      });
      if (!res.ok) {
        console.error(`[brightants-api] anthropic error HTTP ${res.status}`);
        throw new Error(summarizeProviderError("Anthropic", res.status));
      }
      const json = (await res.json()) as {
        stop_reason?: string;
        content?: Array<{ type: string; text?: string }>;
      };
      if (json.stop_reason === "refusal") throw new Error("Claude declined this request.");
      if (json.stop_reason === "max_tokens") {
        throw new Error("Claude's answer was cut off. Try a smaller section or a simpler request.");
      }
      // A thinking block can come before the answer
      return {
        rawText: (json.content ?? []).map((b) => (b.type === "text" ? b.text ?? "" : "")).join(""),
      };
    }

    case "gemini": {
      const apiKey = process.env["GEMINI_API_KEY"];
      if (!apiKey) throw new Error("GEMINI_API_KEY is not configured on the backend gateway.");
      // Thinking models count internal reasoning against maxOutputTokens; ensure generous headroom
      const geminiMaxTokens = Math.min(32_768, Math.max(modelConfig.maxTokens, 16_384));
      const stopOthers = new AbortController();
      const geminiSignal = signal ? AbortSignal.any([signal, stopOthers.signal]) : stopOthers.signal;
      const callGemini = async (targetModel: string) =>
        fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`,
          {
            method: "POST",
            signal: geminiSignal,
            headers: {
              "Content-Type": "application/json",
              // Pass API key via header rather than query string to avoid URL log leaks
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [
                {
                  role: "user",
                  parts: [
                    { text: userMessage },
                    ...images.map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.data } })),
                  ],
                },
              ],
              generationConfig: {
                temperature: modelConfig.temperature,
                maxOutputTokens: geminiMaxTokens,
                responseMimeType: "application/json",
                // Gemini 2.x rejects thinkingLevel
                ...(targetModel.startsWith("gemini-2") ? {} : { thinkingConfig: { thinkingLevel: "low" } }),
              },
            }),
          },
        );

      const candidates = resolveGeminiModelChain(modelId);
      let lastStatus = 500;
      let lastErrorMessage: string | null = null;

      /** Resolves to null when the next model should be tried. */
      const tryCandidate = async (candidate: string) => {
        const res = await callGemini(candidate);
        if (!res.ok) {
          lastStatus = res.status;
          // Auto-fallback on rate-limit (429), overloaded (503), or unavailable model (404)
          if (res.status === 429 || res.status === 503 || res.status === 404) {
            console.warn(
              `[brightants-api] gemini model "${candidate}" returned HTTP ${res.status}; trying next fallback`,
            );
            return null;
          }
          console.error(`[brightants-api] gemini error HTTP ${res.status}`);
          throw new Error(summarizeProviderError("Gemini", res.status));
        }

        const json = (await res.json()) as {
          candidates?: Array<{
            finishReason?: string;
            content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          }>;
        };
        const firstCandidate = json.candidates?.[0];
        const parts = firstCandidate?.content?.parts ?? [];
        // Exclude internal thought parts emitted by Gemini thinking models
        const answerParts = parts
          .filter((p) => !p.thought && typeof p.text === "string")
          .map((p) => p.text ?? "");
        const rawText = (
          answerParts.length > 0 ? answerParts : parts.map((p) => p.text ?? "")
        )
          .join("")
          .trim();

        // Validate that response looks like complete JSON; if truncated/empty, try next fallback model
        let isValidJson = false;
        if (rawText) {
          try {
            const stripped = rawText.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
            JSON.parse(stripped);
            isValidJson = true;
          } catch {
            isValidJson = false;
          }
        }

        if (isValidJson) {
          return { rawText, resolvedModel: candidate };
        }

        lastErrorMessage = `Gemini (${candidate}) returned an incomplete response (${firstCandidate?.finishReason ?? "empty"}).`;
        console.warn(`[brightants-api] ${lastErrorMessage} Trying next fallback.`);
        return null;
      };

      const running: Array<ReturnType<typeof tryCandidate>> = [];
      const never = new Promise<never>(() => {});
      try {
        for (const [i, candidate] of candidates.entries()) {
          if (signal?.aborted) {
            throw signal.reason instanceof Error ? signal.reason : new Error("Request aborted");
          }
          const current = tryCandidate(candidate);
          running.push(current);
          const moveOn =
            i === candidates.length - 1
              ? Promise.all(running).then((all) => all.find(Boolean) ?? null)
              : Promise.race([
                  current,
                  delay(options.geminiHedgeMs ?? GEMINI_HEDGE_MS, null, { ref: false }),
                ]);
          const answer = await Promise.race([
            ...running.map((run) => run.then((result) => result ?? never)),
            moveOn,
          ]);
          if (answer) return answer;
        }
      } finally {
        stopOthers.abort();
      }

      if (lastErrorMessage) {
        throw new Error(lastErrorMessage);
      }
      console.error(`[brightants-api] gemini error HTTP ${lastStatus}`);
      throw new Error(summarizeProviderError("Gemini", lastStatus));
    }

    case "ollama": {
      if (isServerless) {
        throw new Error("Local Ollama provider is not available on cloud serverless deployments.");
      }
      const rawBase = process.env["OLLAMA_BASE_URL"] ?? "http://127.0.0.1:11434";
      const base = validateServerBaseUrl(rawBase, true);
      const res = await fetch(`${base}/api/chat`, {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: modelId,
          stream: false,
          format: "json",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userMessage },
          ],
        }),
      });
      if (!res.ok) {
        console.error(`[brightants-api] ollama error HTTP ${res.status}`);
        throw new Error(summarizeProviderError("Ollama", res.status));
      }
      const json = (await res.json()) as { message?: { content?: string } };
      return { rawText: json.message?.content ?? "" };
    }
  }
}
