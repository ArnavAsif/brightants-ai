// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApiApp } from "../../apps/api/src/app.js";
import { invokeAIProvider, resolveGeminiModelChain } from "../../apps/api/src/providers.js";

describe("Vercel Serverless API Security & Readiness Suite", () => {
  it("enforces strict Chrome Extension CORS, preflight OPTIONS, fail-closed auth, headers, rate limits, DB-less mode, and SSRF defense", async () => {
    const allowedExtId = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const blockedExtId = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    // 1. Fail closed when requireAuth is enabled without a server token
    const misconfigured = createApiApp({
      apiToken: "",
      requireAuth: true,
      isProduction: true,
      stateless: true,
      disableSupabase: true,
    });
    expect((await misconfigured.request("/api/providers")).status).toBe(503);

    // 2. Production serverless app running without DATABASE_URL / Supabase
    const app = createApiApp({
      apiToken: "prod-bearer-secret-123456",
      requireAuth: true,
      rateLimitPerMinute: 3,
      isProduction: true,
      stateless: true,
      disableSupabase: true,
      allowedExtensionIds: [allowedExtId],
    });

    // Public health check works without DB and sets baseline security headers
    const healthRes = await app.request("/health", {
      headers: { Origin: `chrome-extension://${allowedExtId}` },
    });
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("access-control-allow-origin")).toBe(
      `chrome-extension://${allowedExtId}`,
    );
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(healthRes.headers.get("x-frame-options")).toBe("DENY");
    expect(healthRes.headers.get("strict-transport-security")).toContain("max-age=");
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    const healthJson = (await healthRes.json()) as {
      ok: boolean;
      databaseMode: string;
      cloudSyncEnabled: boolean;
    };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.databaseMode).toBe("disabled");
    expect(healthJson.cloudSyncEnabled).toBe(false);

    // Preflight OPTIONS passes without auth for authorized extension
    const preflightRes = await app.request("/api/ai/generate", {
      method: "OPTIONS",
      headers: {
        Origin: `chrome-extension://${allowedExtId}`,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type, Authorization",
      },
    });
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get("access-control-allow-origin")).toBe(
      `chrome-extension://${allowedExtId}`,
    );

    // Strict CORS rejects unauthorized extension IDs, Origin: null, localhost in prod, and random websites
    for (const badOrigin of [
      `chrome-extension://${blockedExtId}`,
      "https://evil.example.com",
      "http://localhost:4320",
      "null",
    ]) {
      const res = await app.request("/health", { headers: { Origin: badOrigin } });
      expect(res.headers.get("access-control-allow-origin")).toBeNull();
    }

    // Rejects missing or wrong Bearer token
    expect((await app.request("/api/providers")).status).toBe(401);
    expect(
      (
        await app.request("/api/providers", {
          headers: { Authorization: "Bearer wrong-token" },
        })
      ).status,
    ).toBe(401);

    const authHeaders = {
      Authorization: "Bearer prod-bearer-secret-123456",
      "Content-Type": "application/json",
    };

    // 1st authed request: stateless cloud sync does not pretend ephemeral memory persists
    const createProj = await app.request("/api/projects", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        name: "Test",
        origin: "https://example.com",
        baseUrl: "https://example.com",
      }),
    });
    expect(createProj.status).toBe(503);

    // 2nd authed request: SSE AI generation works cleanly in stateless DB-less mode
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key-placeholder");
    const planText =
      '{"summary":"Add pricing","operations":[{"type":"insertSection","target":"selected-section","sectionType":"pricing"}]}';
    const geminiSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () =>
        Response.json({ candidates: [{ content: { parts: [{ text: planText }] } }] }),
      );
    const sseRes = await app.request("/api/ai/generate", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        requestId: "req_sse_stateless",
        prompt: "Add a pricing section below the hero",
        locale: "en",
        scope: "selected-element",
        modelConfig: { provider: "gemini", model: "gemini-3-flash-preview" },
        context: { scope: "selected-element", designSystem: { colors: { primary: ["#2563eb"] } } },
        stream: true,
      }),
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("x-accel-buffering")).toBe("no");
    const sseBody = await sseRes.text();
    geminiSpy.mockRestore();
    vi.unstubAllEnvs();
    expect(sseBody).toContain("insertSection");
    expect(sseBody).toContain("[DONE]");

    // 3rd authed request: SSRF defense ignores client-supplied baseUrl override
    const ssrfRes = await app.request("/api/ai/generate", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        requestId: "req_ssrf",
        prompt: "Redesign the entire homepage in dark luxury style",
        locale: "en",
        scope: "selected-element",
        modelConfig: {
          provider: "openai-compatible",
          model: "gpt-4.1-mini",
          baseUrl: "http://169.254.169.254/latest/meta-data",
        },
        context: { scope: "selected-element", designSystem: {} },
        stream: false,
      }),
    });
    expect(ssrfRes.status).toBe(502);
    const ssrfBody = (await ssrfRes.json()) as { error: string };
    expect(ssrfBody.error).toContain("OPENAI_COMPAT_BASE_URL is not configured");

    // 4th authed request: exceeds rateLimitPerMinute=3 -> 429 with Retry-After
    const rlRes = await app.request("/api/providers", { headers: authHeaders });
    expect(rlRes.status).toBe(429);
    expect(rlRes.headers.get("retry-after")).toBeTruthy();
    expect(rlRes.headers.get("x-ratelimit-limit")).toBe("3");
    expect(rlRes.headers.get("x-ratelimit-remaining")).toBe("0");
  });

  it("verifies built Chrome Extension bundle contains no server secrets or API keys", () => {
    const extOut = path.resolve("apps/extension/.output/chrome-mv3");
    expect(fs.existsSync(extOut)).toBe(true);

    const secretPatterns = [
      /AIzaSy[0-9A-Za-z_-]{20,}/,
      /sk-proj-[0-9A-Za-z_-]{20,}/,
      /sk-ant-[0-9A-Za-z_-]{20,}/,
      /SUPABASE_SERVICE_ROLE_KEY/,
      /GEMINI_API_KEY/,
      /OPENAI_API_KEY/,
      /ANTHROPIC_API_KEY/,
    ];

    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) return walk(full);
        return /\.(js|mjs|html|json|css)$/.test(ent.name) ? [full] : [];
      });

    const files = walk(extOut);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const rx of secretPatterns) {
        expect(rx.test(content), `Potential secret leak matching ${rx} in ${file}`).toBe(false);
      }
    }
  });

  it("auto-falls back across Gemini models on 429/503/404 when model is auto or rate-limited", async () => {
    const autoChain = resolveGeminiModelChain("auto", {});
    expect(autoChain.slice(0, 5)).toEqual([
      "gemini-4-hydrogen",
      "gemini-helium",
      "gemini-3.8-flash",
      "gemini-3.5-flash-lite",
      "gemini-3.1-flash-lite",
    ]);

    const prevKey = process.env["GEMINI_API_KEY"];
    process.env["GEMINI_API_KEY"] = "test-gemini-key-placeholder";
    const calledModels: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      const match = url.match(/\/models\/([^:]+):generateContent/);
      const model = match ? decodeURIComponent(match[1]!) : "";
      calledModels.push(model);
      if (model === "gemini-4-hydrogen") {
        return new Response(JSON.stringify({ error: "quota" }), { status: 429 });
      }
      if (model === "gemini-helium") {
        // Simulate thinking-model truncation (MAX_TOKENS -> incomplete JSON)
        return new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "MAX_TOKENS",
                content: {
                  parts: [
                    { thought: true, text: "thinking about layout..." },
                    { text: '{"summary":"Truncated' },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  { thought: true, text: "internal reasoning" },
                  { text: '{"summary":"Styled","operations":[]}' },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    try {
      const result = await invokeAIProvider({
        modelConfig: {
          provider: "gemini",
          model: "auto",
          maxTokens: 1024,
          temperature: 0.2,
          taskTier: "small",
        },
        prompt: "Make the card look modern",
        contextJson: "{}",
      });
      expect(calledModels).toEqual(["gemini-4-hydrogen", "gemini-helium", "gemini-3.8-flash"]);
      expect(result.resolvedModel).toBe("gemini-3.8-flash");
      expect(result.rawText).toContain("Styled");
    } finally {
      fetchSpy.mockRestore();
      if (prevKey === undefined) delete process.env["GEMINI_API_KEY"];
      else process.env["GEMINI_API_KEY"] = prevKey;
    }
  });

  it("starts the next Gemini model beside a silent one, keeps the first answer, and stops when the request is aborted", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key-placeholder");
    const calledModels: string[] = [];
    const abortedModels: string[] = [];
    let answersAfterMs: Record<string, number> = { "gemini-helium": 0 };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const model = String(input).match(/\/models\/([^:]+):/)![1]!;
      calledModels.push(model);
      return new Promise((resolve, reject) => {
        init!.signal!.addEventListener("abort", () => {
          abortedModels.push(model);
          reject(init!.signal!.reason);
        });
        if (model in answersAfterMs) {
          const body = { candidates: [{ content: { parts: [{ text: '{"operations":[]}' }] } }] };
          setTimeout(() => resolve(Response.json(body)), answersAfterMs[model]);
        }
      });
    });
    const request = {
      modelConfig: {
        provider: "gemini" as const,
        model: "auto",
        maxTokens: 1024,
        temperature: 0.2,
        taskTier: "small" as const,
      },
      prompt: "Make the card stand out",
      contextJson: "{}",
    };

    try {
      const result = await invokeAIProvider({ ...request, geminiHedgeMs: 20 });
      expect(result.resolvedModel).toBe("gemini-helium");
      expect(calledModels).toEqual(["gemini-4-hydrogen", "gemini-helium"]);
      expect(abortedModels).toContain("gemini-4-hydrogen");

      // A slow first model still wins when it answers before its fallbacks
      answersAfterMs = { "gemini-4-hydrogen": 60 };
      const slow = await invokeAIProvider({ ...request, geminiHedgeMs: 20 });
      expect(slow.resolvedModel).toBe("gemini-4-hydrogen");

      calledModels.length = 0;
      const controller = new AbortController();
      const pending = invokeAIProvider({ ...request, signal: controller.signal });
      controller.abort(new Error("Client cancelled request"));
      await expect(pending).rejects.toThrow("Client cancelled request");
      expect(calledModels).toEqual(["gemini-4-hydrogen"]);
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("sends Claude only settings current models accept and reads the answer after a thinking block", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    let stopReason = "end_turn";
    const bodies: Array<Record<string, unknown>> = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      bodies.push(JSON.parse(String(init!.body)));
      return Response.json({
        stop_reason: stopReason,
        content: [
          { type: "thinking", thinking: "" },
          { type: "text", text: '{"operations":[]}' },
        ],
      });
    });
    const ask = (model: string) =>
      invokeAIProvider({
        modelConfig: { provider: "anthropic", model, maxTokens: 1024, temperature: 0.2, taskTier: "small" },
        prompt: "Make the card stand out",
        contextJson: "{}",
      });

    try {
      expect((await ask("claude-sonnet-5-6")).rawText).toBe('{"operations":[]}');
      expect(bodies[0]).not.toHaveProperty("temperature");
      expect(bodies[0]).toMatchObject({ max_tokens: 16_000, output_config: { effort: "low" } });
      await ask("claude-haiku-4-5");
      expect(bodies[1]).not.toHaveProperty("output_config");
      stopReason = "max_tokens";
      await expect(ask("claude-sonnet-5-6")).rejects.toThrow("cut off");
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("generates images behind auth, falls back to the next model, and explains the free-plan limit", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-key");
    vi.stubEnv("GEMINI_IMAGE_MODEL", "");
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const app = createApiApp({
      apiToken: "prod-bearer-secret-123456",
      requireAuth: true,
      isProduction: true,
      stateless: true,
      disableSupabase: true,
    });
    const post = (body: unknown, token = "prod-bearer-secret-123456") =>
      app.request("/api/ai/image", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });

    try {
      expect((await post({ prompt: "beans" }, "wrong")).status).toBe(401);
      expect((await post({ prompt: "  " })).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();

      fetchMock
        .mockResolvedValueOnce(new Response("busy", { status: 503 }))
        .mockResolvedValueOnce(
          Response.json({
            candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "QUJD" } }] } }],
          }),
        );
      const ok = await post({ prompt: "beans", aspectRatio: "4:3" });
      expect(await ok.json()).toEqual({ dataUrl: "data:image/png;base64,QUJD" });
      expect(fetchMock).toHaveBeenCalledTimes(2);

      fetchMock.mockImplementation(
        async () => new Response("Quota exceeded: generate_content_free_tier_requests, limit: 0", { status: 429 }),
      );
      const blocked = await post({ prompt: "beans" });
      expect(blocked.status).toBe(502);
      expect(((await blocked.json()) as { error: string }).error).toContain("Enable billing");
    } finally {
      fetchMock.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
