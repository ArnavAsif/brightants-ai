import crypto from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import {
  AIRequestPayloadSchema,
  FeedbackCommentSchema,
  ProjectRecordSchema,
  RevisionRecordSchema,
  type FeedbackComment,
  type ProjectRecord,
  type RevisionRecord,
} from "@webmorph/shared-schema";
import { validateAIEditPlanSecurity } from "@webmorph/security-engine";
import { extractJsonPlanFromText, tryDeterministicLocalPlan } from "@webmorph/ai-engine";
import type { CollectedAIContext } from "@webmorph/context-engine";
import { createId } from "@webmorph/utils";
import {
  DEFAULT_GEMINI_MODEL,
  getConfiguredProviders,
  invokeAIProvider,
  resolveGeminiModelChain,
} from "./providers.js";
import { SupabaseRepository } from "./db/supabase.js";
import {
  createRateLimiter,
  extractClientRateLimitKey,
  type RateLimiter,
} from "./rate-limit.js";

export interface ApiAppOptions {
  apiToken?: string;
  requireAuth?: boolean;
  rateLimitPerMinute?: number;
  rateLimiter?: RateLimiter;
  supabaseUrl?: string;
  supabaseKey?: string;
  disableSupabase?: boolean;
  allowedExtensionIds?: string[];
  allowedOrigins?: string[];
  isProduction?: boolean;
  stateless?: boolean;
  aiTimeoutMs?: number;
}

const CHROME_EXT_ORIGIN_RE = /^chrome-extension:\/\/[a-p]{32}$/;
const LOCALHOST_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

function parseCsvEnv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

function timingSafeTokenEquals(provided: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256Buffer(provided), sha256Buffer(expected));
}

function resolveAllowedOrigin(
  origin: string | undefined,
  options: {
    allowedExtensionIds: Set<string>;
    allowedOrigins: Set<string>;
    isProduction: boolean;
  },
): string | null {
  if (!origin || origin === "null") return null;

  // Chrome extension origins return parsed.origin === "null" in WHATWG URL, so validate strictly
  if (CHROME_EXT_ORIGIN_RE.test(origin)) {
    const extId = origin.slice("chrome-extension://".length);
    if (options.allowedExtensionIds.size > 0) {
      return options.allowedExtensionIds.has(extId) ? origin : null;
    }
    return origin;
  }

  let normalized: string;
  try {
    const parsed = new URL(origin);
    if (parsed.origin === "null" || parsed.username || parsed.password) return null;
    normalized = parsed.origin;
  } catch {
    return null;
  }

  if (options.allowedOrigins.has(normalized)) {
    return normalized;
  }

  if (!options.isProduction && LOCALHOST_ORIGIN_RE.test(normalized)) {
    return normalized;
  }

  return null;
}

export function createApiApp(options: ApiAppOptions = {}): Hono {
  const app = new Hono();

  const isVercel = process.env["VERCEL"] === "1";
  const isProduction =
    options.isProduction ?? (isVercel || process.env["NODE_ENV"] === "production");
  // In serverless environments (Vercel), never pretend ephemeral in-memory maps persist across requests
  const stateless = options.stateless ?? isVercel;

  const apiToken =
    options.apiToken ??
    process.env["BRIGHTANTS_API_TOKEN"] ??
    process.env["WEBMORPH_API_TOKEN"];
  const requireAuth = options.requireAuth ?? process.env["REQUIRE_API_AUTH"] === "true";

  const rateLimitMax =
    options.rateLimitPerMinute ??
    Math.max(1, Number(process.env["RATE_LIMIT_PER_MINUTE"] ?? 60) || 60);
  const rateLimiter =
    options.rateLimiter ?? createRateLimiter({ limitPerMinute: rateLimitMax });

  const cloudSyncDisabled =
    options.disableSupabase || process.env["CLOUD_SYNC_ENABLED"] === "false";
  const supabase = cloudSyncDisabled
    ? new SupabaseRepository({ url: "", key: "" })
    : new SupabaseRepository({ url: options.supabaseUrl, key: options.supabaseKey });

  // Bound execution timeout cleanly inside Vercel's serverless maxDuration (60s)
  const configuredTimeout =
    options.aiTimeoutMs ?? Number(process.env["AI_TIMEOUT_MS"] ?? 45_000);
  const aiTimeoutMs = Math.min(55_000, Math.max(5_000, configuredTimeout || 45_000));

  const allowedExtensionIds = new Set(
    (options.allowedExtensionIds ?? parseCsvEnv(process.env["ALLOWED_EXTENSION_IDS"])).map((id) =>
      id.replace(/^chrome-extension:\/\//, "").replace(/\/$/, ""),
    ),
  );
  const allowedOrigins = new Set(
    (options.allowedOrigins ?? parseCsvEnv(process.env["ALLOWED_ORIGINS"])).map((o) =>
      o.replace(/\/$/, ""),
    ),
  );

  // Local non-serverless fallback store (never relied on for persistence in Vercel serverless mode)
  const projects = new Map<string, ProjectRecord>();
  const revisions = new Map<string, RevisionRecord>();
  const comments = new Map<string, FeedbackComment>();

  // Global error handler: keep internal errors opaque to callers
  app.onError((err, c) => {
    console.error("[brightants-api] unhandled error:", err instanceof Error ? err.message : String(err));
    return c.json({ error: "Internal server error" }, 500);
  });

  // Baseline security headers & request ID
  app.use("*", async (c, next) => {
    const reqId = c.req.header("x-request-id") ?? createId("req");
    await next();
    c.header("X-Request-Id", reqId);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
    if (!c.res.headers.has("Cache-Control")) {
      c.header("Cache-Control", "no-store");
    }
    if (isProduction || c.req.header("x-forwarded-proto") === "https") {
      c.header("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
    }
  });

  // Strict CORS for authorized Chrome Extension and allowlisted Dashboard origins
  app.use(
    "*",
    cors({
      origin: (origin) =>
        resolveAllowedOrigin(origin, {
          allowedExtensionIds,
          allowedOrigins,
          isProduction,
        }) ?? "",
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
      exposeHeaders: [
        "X-Request-Id",
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
        "X-RateLimit-Mode",
        "Retry-After",
      ],
      maxAge: 600,
    }),
  );

  // Auth & serverless-compatible rate limiting middleware for /api/*
  app.use("/api/*", async (c, next) => {
    if (c.req.method === "OPTIONS") {
      await next();
      return;
    }

    if (requireAuth && !apiToken) {
      return c.json(
        { error: "Server authentication is misconfigured. Set BRIGHTANTS_API_TOKEN." },
        503,
      );
    }

    let tokenFingerprint: string | undefined;
    if (apiToken) {
      const authHeader = c.req.header("authorization") ?? "";
      const prefix = "Bearer ";
      if (!authHeader.startsWith(prefix)) {
        return c.json({ error: "Unauthorized: valid Bearer token required" }, 401);
      }
      const providedToken = authHeader.slice(prefix.length).trim();
      if (!providedToken || !timingSafeTokenEquals(providedToken, apiToken)) {
        return c.json({ error: "Unauthorized: valid Bearer token required" }, 401);
      }
      tokenFingerprint = sha256Buffer(providedToken).toString("hex").slice(0, 12);
    }

    const clientKey = extractClientRateLimitKey(
      (name) => c.req.header(name),
      tokenFingerprint,
    );
    const rl = await rateLimiter.check(clientKey);
    c.header("X-RateLimit-Limit", String(rl.limit));
    c.header("X-RateLimit-Remaining", String(rl.remaining));
    c.header("X-RateLimit-Reset", String(Math.ceil(rl.resetAt / 1000)));
    c.header("X-RateLimit-Mode", rl.mode);

    if (!rl.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
      c.header("Retry-After", String(retryAfterSec));
      return c.json({ error: "Rate limit exceeded. Retry shortly." }, 429);
    }

    await next();
  });

  app.get("/", (c) =>
    c.json({
      ok: true,
      service: "brightants-ai-api",
      version: "0.1.0",
      health: "/health",
    }),
  );

  app.get("/health", async (c) => {
    const dbStatus = await supabase.checkStatus();
    const databaseMode = !dbStatus.configured
      ? stateless
        ? "disabled"
        : "in-memory"
      : dbStatus.tablesReady
        ? "supabase"
        : "supabase-pending-migration";

    return c.json({
      ok: true,
      service: "brightants-ai-api",
      version: "0.1.0",
      runtime: isVercel ? "vercel-serverless" : "node",
      databaseMode,
      cloudSyncEnabled: dbStatus.configured && dbStatus.tablesReady,
      authRequired: Boolean(apiToken) || requireAuth,
      rateLimitMode: rateLimiter.mode,
      supabase: {
        configured: dbStatus.configured,
        tablesReady: dbStatus.tablesReady,
        // Keep detailed DB/URL messages out of public production health responses
        message: isProduction
          ? dbStatus.tablesReady
            ? "Cloud sync connected."
            : dbStatus.configured
              ? "Cloud sync configured; database schema migration pending."
              : "Cloud sync disabled (running in stateless AI gateway mode)."
          : dbStatus.message,
      },
      defaultProvider: process.env["DEFAULT_AI_PROVIDER"] ?? "gemini",
      defaultModel: process.env["DEFAULT_GEMINI_MODEL"] ?? DEFAULT_GEMINI_MODEL,
    });
  });

  app.get("/api/providers", (c) =>
    c.json({
      providers: getConfiguredProviders(),
      defaultProvider: process.env["DEFAULT_AI_PROVIDER"] ?? "gemini",
      defaultModel: process.env["DEFAULT_GEMINI_MODEL"] ?? DEFAULT_GEMINI_MODEL,
      geminiFallbackChain: resolveGeminiModelChain("auto"),
    }),
  );

  app.post("/api/ai/generate", async (c) => {
    const start = Date.now();
    const body = await c.req.json().catch(() => null);
    const parsed = AIRequestPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Invalid AI request payload", issues: parsed.error.issues },
        400,
      );
    }

    const req = parsed.data;
    const context = req.context as unknown as CollectedAIContext;

    // 1. Local deterministic fast-path saves cost & latency
    const deterministicPlan = tryDeterministicLocalPlan(req.prompt, context);
    if (deterministicPlan) {
      const sec = validateAIEditPlanSecurity(deterministicPlan);
      void supabase.logAiUsage({
        id: createId("use"),
        provider: "local-deterministic",
        model: "built-in",
        durationMs: Date.now() - start,
        status: sec.valid ? "ok" : "blocked",
        createdAt: Date.now(),
      });

      if (!sec.valid || !sec.plan) {
        return c.json({ error: `Security check failed: ${sec.errors.join("; ")}` }, 422);
      }
      if (req.stream) {
        c.header("Cache-Control", "no-cache, no-transform");
        c.header("X-Accel-Buffering", "no");
        return streamSSE(c, async (stream) => {
          await stream.writeSSE({ data: JSON.stringify({ delta: sec.plan!.summary }) });
          await stream.writeSSE({ data: JSON.stringify({ plan: sec.plan }) });
          await stream.writeSSE({ data: "[DONE]" });
        });
      }
      return c.json({ plan: sec.plan, source: "deterministic" });
    }

    // 2. Remote AI provider invocation with client-abort propagation & Vercel timeout guard
    const controller = new AbortController();
    const onClientAbort = () => controller.abort(new Error("Client cancelled request"));
    if (c.req.raw.signal.aborted) {
      return c.json({ error: "Request cancelled by client" }, 499 as 400);
    }
    c.req.raw.signal.addEventListener("abort", onClientAbort, { once: true });

    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort(new Error("AI generation timed out"));
    }, aiTimeoutMs);

    const cleanupSignals = () => {
      clearTimeout(timeout);
      c.req.raw.signal.removeEventListener("abort", onClientAbort);
    };

    const runGeneration = async () => {
      const { rawText, resolvedModel } = await invokeAIProvider({
        modelConfig: req.modelConfig,
        prompt: req.prompt,
        contextJson: JSON.stringify(req.context).slice(0, 20_000),
        conversationHistory: req.conversationHistory,
        signal: controller.signal,
      });

      const parsedJson = extractJsonPlanFromText(rawText);
      const sec = validateAIEditPlanSecurity(parsedJson);
      void supabase.logAiUsage({
        id: createId("use"),
        provider: req.modelConfig.provider,
        model: resolvedModel ?? req.modelConfig.model,
        durationMs: Date.now() - start,
        status: sec.valid ? "ok" : "blocked",
        createdAt: Date.now(),
      });
      return { rawText, sec, resolvedModel };
    };

    if (req.stream) {
      c.header("Cache-Control", "no-cache, no-transform");
      c.header("X-Accel-Buffering", "no");
      return streamSSE(c, async (stream) => {
        let aborted = false;
        stream.onAbort(() => {
          aborted = true;
          controller.abort(new Error("SSE client disconnected"));
        });

        // Flush initial progress chunk immediately so serverless streaming begins within milliseconds
        await stream.writeSSE({ data: JSON.stringify({ status: "generating" }) });

        const keepAlive = setInterval(() => {
          if (!aborted) {
            void stream.write(": keepalive\n\n").catch(() => {});
          }
        }, 5_000);

        try {
          const { sec } = await runGeneration();
          if (aborted) return;

          if (!sec.valid || !sec.plan) {
            await stream.writeSSE({
              data: JSON.stringify({
                error: `AI output blocked by security validator: ${sec.errors.join("; ")}`,
              }),
            });
            await stream.writeSSE({ data: "[DONE]" });
            return;
          }

          await stream.writeSSE({ data: JSON.stringify({ delta: sec.plan.summary }) });
          await stream.writeSSE({ data: JSON.stringify({ plan: sec.plan }) });
          await stream.writeSSE({ data: "[DONE]" });
        } catch (err) {
          void supabase.logAiUsage({
            id: createId("use"),
            provider: req.modelConfig.provider,
            model: req.modelConfig.model,
            durationMs: Date.now() - start,
            status: timedOut ? "timeout" : aborted ? "cancelled" : "error",
            createdAt: Date.now(),
          });
          if (!aborted) {
            const msg = timedOut
              ? "AI generation timed out before completing. Try a simpler prompt or faster model."
              : err instanceof Error
                ? err.message
                : "AI provider invocation failed";
            await stream.writeSSE({ data: JSON.stringify({ error: msg }) });
            await stream.writeSSE({ data: "[DONE]" });
          }
        } finally {
          clearInterval(keepAlive);
          cleanupSignals();
        }
      });
    }

    try {
      const { rawText, sec } = await runGeneration();
      if (!sec.valid || !sec.plan) {
        return c.json(
          { error: `AI output blocked by security validator: ${sec.errors.join("; ")}` },
          422,
        );
      }
      return c.json({ plan: sec.plan, rawText });
    } catch (err) {
      void supabase.logAiUsage({
        id: createId("use"),
        provider: req.modelConfig.provider,
        model: req.modelConfig.model,
        durationMs: Date.now() - start,
        status: timedOut ? "timeout" : "error",
        createdAt: Date.now(),
      });
      if (timedOut) {
        return c.json(
          { error: "AI generation timed out before completing. Try a simpler prompt or faster model." },
          504,
        );
      }
      if (c.req.raw.signal.aborted) {
        return c.json({ error: "Request cancelled by client" }, 499 as 400);
      }
      return c.json(
        { error: err instanceof Error ? err.message : "AI provider invocation failed" },
        502,
      );
    } finally {
      cleanupSignals();
    }
  });

  // Cloud Sync CRUD (Supabase-backed; disabled cleanly in stateless serverless mode without DB)
  app.get("/api/projects", async (c) => {
    const dbList = await supabase.listProjects();
    if (dbList !== null) return c.json({ projects: dbList, storage: "supabase" });
    if (stateless) {
      return c.json({ projects: [], storage: "disabled", cloudSyncEnabled: false });
    }
    return c.json({ projects: Array.from(projects.values()), storage: "memory-fallback" });
  });

  app.post("/api/projects", async (c) => {
    if (stateless && !supabase.isConfigured) {
      return c.json(
        {
          error:
            "Cloud synchronization is disabled on this deployment. Configure Supabase environment variables to enable cloud persistence.",
          cloudSyncEnabled: false,
        },
        503,
      );
    }
    const raw = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") {
      return c.json({ error: "Invalid project payload" }, 400);
    }
    const now = Date.now();
    // Explicitly allowlist client-mutable fields (prevent mass assignment of id/timestamps)
    const parsed = ProjectRecordSchema.safeParse({
      id: createId("proj"),
      name: raw["name"],
      origin: raw["origin"],
      baseUrl: raw["baseUrl"],
      archived: typeof raw["archived"] === "boolean" ? raw["archived"] : false,
      localProjectPath:
        typeof raw["localProjectPath"] === "string" ? raw["localProjectPath"] : undefined,
      createdAt: now,
      updatedAt: now,
    });
    if (!parsed.success) return c.json({ error: "Invalid project", issues: parsed.error.issues }, 400);
    const persisted = await supabase.upsertProject(parsed.data);
    if (stateless && !persisted) {
      return c.json({ error: "Cloud storage unavailable. Verify Supabase schema migration." }, 503);
    }
    if (!stateless) projects.set(parsed.data.id, parsed.data);
    return c.json({ project: parsed.data, storage: persisted ? "supabase" : "memory-fallback" }, 201);
  });

  app.delete("/api/projects/:id", async (c) => {
    if (stateless && !supabase.isConfigured) {
      return c.json(
        { error: "Cloud synchronization is disabled on this deployment.", cloudSyncEnabled: false },
        503,
      );
    }
    const id = c.req.param("id");
    const dbDeleted = await supabase.deleteProject(id);
    const memDeleted = stateless ? false : projects.delete(id);
    return c.json({ deleted: dbDeleted || memDeleted });
  });

  app.get("/api/projects/:projectId/revisions", async (c) => {
    const pid = c.req.param("projectId");
    const dbList = await supabase.listRevisions(pid);
    if (dbList !== null) return c.json({ revisions: dbList, storage: "supabase" });
    if (stateless) {
      return c.json({ revisions: [], storage: "disabled", cloudSyncEnabled: false });
    }
    const list = Array.from(revisions.values()).filter((r) => r.projectId === pid);
    return c.json({ revisions: list, storage: "memory-fallback" });
  });

  app.post("/api/revisions", async (c) => {
    if (stateless && !supabase.isConfigured) {
      return c.json(
        { error: "Cloud synchronization is disabled on this deployment.", cloudSyncEnabled: false },
        503,
      );
    }
    const raw = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") {
      return c.json({ error: "Invalid revision payload" }, 400);
    }
    const now = Date.now();
    const parsed = RevisionRecordSchema.safeParse({
      id: createId("rev"),
      projectId: raw["projectId"],
      pageId: raw["pageId"],
      name: raw["name"],
      notes: raw["notes"] ?? "",
      status: raw["status"] ?? "pending",
      transactions: raw["transactions"] ?? [],
      beforeScreenshotUrl: raw["beforeScreenshotUrl"],
      afterScreenshotUrl: raw["afterScreenshotUrl"],
      createdAt: now,
      updatedAt: now,
    });
    if (!parsed.success) return c.json({ error: "Invalid revision", issues: parsed.error.issues }, 400);
    const persisted = await supabase.upsertRevision(parsed.data);
    if (stateless && !persisted) {
      return c.json({ error: "Cloud storage unavailable. Verify Supabase schema migration." }, 503);
    }
    if (!stateless) revisions.set(parsed.data.id, parsed.data);
    return c.json({ revision: parsed.data, storage: persisted ? "supabase" : "memory-fallback" }, 201);
  });

  app.get("/api/projects/:projectId/comments", async (c) => {
    const pid = c.req.param("projectId");
    const dbList = await supabase.listComments(pid);
    if (dbList !== null) return c.json({ comments: dbList, storage: "supabase" });
    if (stateless) {
      return c.json({ comments: [], storage: "disabled", cloudSyncEnabled: false });
    }
    return c.json({
      comments: Array.from(comments.values()).filter((cm) => cm.projectId === pid),
      storage: "memory-fallback",
    });
  });

  app.post("/api/comments", async (c) => {
    if (stateless && !supabase.isConfigured) {
      return c.json(
        { error: "Cloud synchronization is disabled on this deployment.", cloudSyncEnabled: false },
        503,
      );
    }
    const raw = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object") {
      return c.json({ error: "Invalid comment payload" }, 400);
    }
    const now = Date.now();
    const parsed = FeedbackCommentSchema.safeParse({
      id: createId("cmt"),
      projectId: raw["projectId"],
      pageUrl: raw["pageUrl"],
      revisionId: raw["revisionId"],
      scope: raw["scope"],
      targetSelector: raw["targetSelector"],
      targetEditorId: raw["targetEditorId"],
      author: raw["author"],
      body: raw["body"],
      status: raw["status"] ?? "pending",
      screenshotDataUrl: raw["screenshotDataUrl"],
      annotations: raw["annotations"] ?? [],
      createdAt: now,
      updatedAt: now,
    });
    if (!parsed.success) return c.json({ error: "Invalid comment", issues: parsed.error.issues }, 400);
    const persisted = await supabase.upsertComment(parsed.data);
    if (stateless && !persisted) {
      return c.json({ error: "Cloud storage unavailable. Verify Supabase schema migration." }, 503);
    }
    if (!stateless) comments.set(parsed.data.id, parsed.data);
    return c.json({ comment: parsed.data, storage: persisted ? "supabase" : "memory-fallback" }, 201);
  });

  return app;
}

export const config = {
  maxDuration: 60,
};

// Default export for Vercel's native Hono runtime (which prioritizes src/app.ts)
export default createApiApp();
