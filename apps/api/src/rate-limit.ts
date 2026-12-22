export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  mode: "distributed" | "isolate";
}

export interface RateLimiter {
  readonly mode: "distributed" | "isolate";
  check(key: string): Promise<RateLimitResult>;
}

/**
 * Distributed fixed-window rate limiter backed by Upstash Redis REST API.
 * Uses zero extra npm dependencies and works across Vercel serverless isolates.
 */
export class UpstashRestRateLimiter implements RateLimiter {
  readonly mode = "distributed" as const;
  private readonly url: string;
  private readonly token: string;
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly fallback: EphemeralIsolateRateLimiter;

  constructor(options: {
    url: string;
    token: string;
    limit: number;
    windowMs?: number;
  }) {
    this.url = options.url.replace(/\/$/, "");
    this.token = options.token;
    this.limit = options.limit;
    this.windowMs = options.windowMs ?? 60_000;
    this.fallback = new EphemeralIsolateRateLimiter({
      limit: options.limit,
      windowMs: this.windowMs,
    });
  }

  async check(key: string): Promise<RateLimitResult> {
    const windowId = Math.floor(Date.now() / this.windowMs);
    const redisKey = `ba:rl:${key}:${windowId}`;
    const resetAt = (windowId + 1) * this.windowMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2_000);

    try {
      const res = await fetch(`${this.url}/pipeline`, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["PEXPIRE", redisKey, this.windowMs, "NX"],
        ]),
      });

      if (!res.ok) {
        return this.fallback.check(key);
      }

      const data = (await res.json()) as Array<{ result?: number; error?: string }>;
      const count = Number(data?.[0]?.result ?? 1);
      return {
        allowed: count <= this.limit,
        limit: this.limit,
        remaining: Math.max(0, this.limit - count),
        resetAt,
        mode: "distributed",
      };
    } catch {
      // Fail gracefully to bounded per-isolate limiter if Redis is transiently unreachable
      return this.fallback.check(key);
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Bounded per-isolate rate limiter used for local development or as a fallback
 * when no distributed Redis store is configured. Automatically prunes expired keys.
 */
export class EphemeralIsolateRateLimiter implements RateLimiter {
  readonly mode = "isolate" as const;
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(options: { limit: number; windowMs?: number; maxKeys?: number }) {
    this.limit = options.limit;
    this.windowMs = options.windowMs ?? 60_000;
    this.maxKeys = options.maxKeys ?? 2_000;
  }

  async check(key: string): Promise<RateLimitResult> {
    const now = Date.now();
    if (this.buckets.size >= this.maxKeys) {
      for (const [k, v] of this.buckets.entries()) {
        if (now >= v.resetAt) this.buckets.delete(k);
      }
      if (this.buckets.size >= this.maxKeys) {
        const oldest = this.buckets.keys().next().value;
        if (oldest) this.buckets.delete(oldest);
      }
    }

    const existing = this.buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      const resetAt = now + this.windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: true,
        limit: this.limit,
        remaining: Math.max(0, this.limit - 1),
        resetAt,
        mode: "isolate",
      };
    }

    existing.count += 1;
    return {
      allowed: existing.count <= this.limit,
      limit: this.limit,
      remaining: Math.max(0, this.limit - existing.count),
      resetAt: existing.resetAt,
      mode: "isolate",
    };
  }
}

export function createRateLimiter(options: {
  limitPerMinute: number;
  upstashUrl?: string;
  upstashToken?: string;
}): RateLimiter {
  const upstashUrl = options.upstashUrl ?? process.env["UPSTASH_REDIS_REST_URL"];
  const upstashToken = options.upstashToken ?? process.env["UPSTASH_REDIS_REST_TOKEN"];
  if (upstashUrl && upstashToken) {
    return new UpstashRestRateLimiter({
      url: upstashUrl,
      token: upstashToken,
      limit: options.limitPerMinute,
    });
  }
  return new EphemeralIsolateRateLimiter({ limit: options.limitPerMinute });
}

/**
 * Extracts a client rate-limit key preferring Vercel's trusted edge IP headers
 * over raw X-Forwarded-For, optionally scoped by a hashed bearer token.
 */
export function extractClientRateLimitKey(
  getHeader: (name: string) => string | undefined,
  tokenFingerprint?: string,
): string {
  const vercelIp = getHeader("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  const realIp = getHeader("x-real-ip")?.trim();
  const forwardedIp = getHeader("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = vercelIp || realIp || forwardedIp || "local";
  return tokenFingerprint ? `${ip}:${tokenFingerprint}` : ip;
}
