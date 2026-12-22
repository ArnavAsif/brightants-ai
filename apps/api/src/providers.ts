import type {
  AIModelConfig,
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

export async function invokeAIProvider(options: {
  modelConfig: AIModelConfig;
  prompt: string;
  contextJson: string;
  signal?: AbortSignal;
}): Promise<{ rawText: string; resolvedModel?: string }> {
  const { modelConfig, prompt, contextJson, signal } = options;
  const modelId = assertValidModelId(modelConfig.model);
  const systemPrompt = buildSystemPromptForStructuredEdits();
  const userMessage = `User Request: ${prompt}\n\nContext JSON:\n${contextJson}`;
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
            { role: "user", content: userMessage },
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
          max_tokens: modelConfig.maxTokens,
          temperature: modelConfig.temperature,
          system: systemPrompt,
          messages: [{ role: "user", content: userMessage }],
        }),
      });
      if (!res.ok) {
        console.error(`[brightants-api] anthropic error HTTP ${res.status}`);
        throw new Error(summarizeProviderError("Anthropic", res.status));
      }
      const json = (await res.json()) as { content?: Array<{ text?: string }> };
      return { rawText: json.content?.[0]?.text ?? "" };
    }

    case "gemini": {
      const apiKey = process.env["GEMINI_API_KEY"];
      if (!apiKey) throw new Error("GEMINI_API_KEY is not configured on the backend gateway.");
      const callGemini = async (targetModel: string) =>
        fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent`,
          {
            method: "POST",
            signal,
            headers: {
              "Content-Type": "application/json",
              // Pass API key via header rather than query string to avoid URL log leaks
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userMessage }] }],
              generationConfig: {
                temperature: modelConfig.temperature,
                maxOutputTokens: modelConfig.maxTokens,
                responseMimeType: "application/json",
              },
            }),
          },
        );

      const candidates = resolveGeminiModelChain(modelId);
      let lastStatus = 500;
      let res: Response | null = null;
      let usedModel = candidates[0] ?? DEFAULT_GEMINI_MODEL;

      for (const candidate of candidates) {
        if (signal?.aborted) {
          throw signal.reason instanceof Error ? signal.reason : new Error("Request aborted");
        }
        usedModel = candidate;
        res = await callGemini(candidate);
        if (res.ok) {
          break;
        }
        lastStatus = res.status;
        // Auto-fallback on rate-limit (429), overloaded (503), or unavailable model (404)
        if (res.status === 429 || res.status === 503 || res.status === 404) {
          console.warn(
            `[brightants-api] gemini model "${candidate}" returned HTTP ${res.status}; trying next fallback`,
          );
          continue;
        }
        break;
      }

      if (!res || !res.ok) {
        console.error(`[brightants-api] gemini error HTTP ${lastStatus}`);
        throw new Error(summarizeProviderError("Gemini", lastStatus));
      }
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      return {
        rawText: json.candidates?.[0]?.content?.parts?.[0]?.text ?? "",
        resolvedModel: usedModel,
      };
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
