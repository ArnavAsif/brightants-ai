import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  ApplySourcePatchRequestSchema,
  EditOperationSchema,
  type BridgeProject,
  type SourceFilePatch,
} from "@webmorph/shared-schema";
import { isPathWithinRoot } from "@webmorph/security-engine";
import {
  detectProjectFramework,
  findSourceCandidates,
  generateSourcePatchProposal,
} from "@webmorph/source-mapper";
import { createId, stableHash } from "@webmorph/utils";

export interface LocalBridgeOptions {
  initialAllowedRoots?: string[];
  tokenTtlMs?: number;
  pairingSecret?: string;
}

interface StoredPatch extends SourceFilePatch {
  approvalToken: string;
  appliedBackupContent?: string;
  appliedAt?: number;
}

interface ConnectedTabSnapshot {
  tabId: string;
  url: string;
  title: string;
  updatedAt: number;
  selectedElement?: unknown;
  designSystem?: unknown;
  pendingChanges?: unknown[];
  changeHistory?: unknown[];
}

const ALLOWED_VALIDATION_SCRIPTS = new Set(["typecheck", "lint", "test", "build"]);

function hasUncommittedGitChanges(rootPath: string): { hasGit: boolean; hasUncommittedChanges: boolean } {
  const gitDir = path.join(rootPath, ".git");
  if (!fs.existsSync(gitDir)) return { hasGit: false, hasUncommittedChanges: false };
  try {
    const out = execFileSync("git", ["status", "--porcelain"], {
      cwd: rootPath,
      encoding: "utf8",
      timeout: 5000,
    });
    return { hasGit: true, hasUncommittedChanges: out.trim().length > 0 };
  } catch {
    return { hasGit: true, hasUncommittedChanges: false };
  }
}

export function createLocalBridgeApp(options: LocalBridgeOptions = {}) {
  const app = new Hono();
  const tokenTtlMs = options.tokenTtlMs ?? 30 * 60 * 1000;
  const pairingSecret = options.pairingSecret ?? crypto.randomBytes(16).toString("hex");
  const activeTokens = new Map<string, { expiresAt: number; clientName: string }>();
  const projects = new Map<string, BridgeProject>();
  const patches = new Map<string, StoredPatch>();
  const connectedTabs = new Map<string, ConnectedTabSnapshot>();
  const queuedTabCommands: Array<{ id: string; tabId: string; command: unknown; createdAt: number }> = [];

  function registerProjectRoot(rootPath: string, customName?: string): BridgeProject {
    const resolved = fs.realpathSync(path.resolve(rootPath));
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      throw new Error("Project root must be an existing directory.");
    }
    const existing = Array.from(projects.values()).find((p) => p.rootPath === resolved);
    if (existing) return existing;

    const fw = detectProjectFramework(resolved);
    const git = hasUncommittedGitChanges(resolved);
    const proj: BridgeProject = {
      id: createId("lproj"),
      name: customName?.trim() || path.basename(resolved),
      rootPath: resolved,
      framework: fw.framework,
      frameworkConfidence: fw.confidence,
      packageManager: fw.packageManager,
      hasGit: git.hasGit,
      hasUncommittedChanges: git.hasUncommittedChanges,
    };
    projects.set(proj.id, proj);
    return proj;
  }

  for (const r of options.initialAllowedRoots ?? []) {
    if (fs.existsSync(r)) registerProjectRoot(r);
  }

  function issueToken(clientName: string): { token: string; expiresAt: number } {
    const token = crypto.randomBytes(24).toString("hex");
    const expiresAt = Date.now() + tokenTtlMs;
    activeTokens.set(token, { expiresAt, clientName });
    return { token, expiresAt };
  }

  app.use(
    "*",
    cors({
      origin: (origin) => {
        if (!origin) return "";
        if (
          origin.startsWith("chrome-extension://") ||
          origin.startsWith("http://127.0.0.1:") ||
          origin.startsWith("http://localhost:")
        ) {
          return origin;
        }
        return "";
      },
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
    }),
  );

  app.get("/health", (c) =>
    c.json({
      ok: true,
      service: "webmorph-local-bridge",
      version: "0.5.11",
      projectCount: projects.size,
      connectedTabs: connectedTabs.size,
    }),
  );

  app.post("/pair", async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      clientName?: string;
      pairingSecret?: string;
    } | null;
    if (!body?.clientName || body.pairingSecret !== pairingSecret) {
      return c.json({ error: "Invalid pairing secret or clientName" }, 401);
    }
    const issued = issueToken(body.clientName);
    return c.json({ ok: true, ...issued });
  });

  // Require valid non-expired bearer token on all bridge API routes
  app.use("/api/*", async (c, next) => {
    const header = c.req.header("authorization") ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const session = activeTokens.get(token);
    if (!session || Date.now() > session.expiresAt) {
      if (session) activeTokens.delete(token);
      return c.json({ error: "Unauthorized or expired local bridge token" }, 401);
    }
    await next();
  });

  app.get("/api/projects", (c) => c.json({ projects: Array.from(projects.values()) }));

  app.post("/api/projects/register", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { rootPath?: string; name?: string } | null;
    if (!body?.rootPath) return c.json({ error: "rootPath is required" }, 400);
    try {
      const proj = registerProjectRoot(body.rootPath, body.name);
      return c.json({ project: proj }, 201);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.post("/api/source/read", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { projectId?: string; relativePath?: string } | null;
    const proj = body?.projectId ? projects.get(body.projectId) : undefined;
    if (!proj || !body?.relativePath) return c.json({ error: "Unknown projectId or missing relativePath" }, 400);

    const targetPath = path.resolve(proj.rootPath, body.relativePath);
    const guard = isPathWithinRoot(proj.rootPath, targetPath);
    if (!guard.allowed) {
      return c.json({ error: guard.reason ?? "Unauthorized file access blocked" }, 403);
    }
    if (!fs.existsSync(targetPath)) return c.json({ error: "File not found" }, 404);

    // Realpath symlink escape check
    const realTarget = fs.realpathSync(targetPath);
    const realGuard = isPathWithinRoot(proj.rootPath, realTarget);
    if (!realGuard.allowed) {
      return c.json({ error: "Symlink escape outside authorized project root blocked" }, 403);
    }

    const content = fs.readFileSync(realTarget, "utf8");
    return c.json({ relativePath: body.relativePath, content, hash: stableHash(content) });
  });

  app.post("/api/source/find", async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      projectId?: string;
      fingerprint?: Record<string, unknown>;
    } | null;
    const proj = body?.projectId ? projects.get(body.projectId) : undefined;
    if (!proj) return c.json({ error: "Project not registered or not authorized" }, 404);

    const candidates = findSourceCandidates(proj.rootPath, (body?.fingerprint ?? {}) as never);
    return c.json({
      projectId: proj.id,
      candidates,
      requiresConfirmation: candidates.length !== 1 || (candidates[0]?.confidence ?? 0) < 0.75,
    });
  });

  app.post("/api/source/propose-patch", async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      projectId?: string;
      relativePath?: string;
      operations?: unknown[];
      originalTextHint?: string;
      confidence?: number;
    } | null;
    const proj = body?.projectId ? projects.get(body.projectId) : undefined;
    if (!proj || !body?.relativePath || !Array.isArray(body.operations)) {
      return c.json({ error: "projectId, relativePath, and operations[] are required" }, 400);
    }

    const parsedOps = body.operations.map((o) => EditOperationSchema.safeParse(o));
    const invalid = parsedOps.find((p) => !p.success);
    if (invalid && !invalid.success) {
      return c.json({ error: "Invalid edit operation", issues: invalid.error.issues }, 400);
    }

    const guard = isPathWithinRoot(proj.rootPath, path.resolve(proj.rootPath, body.relativePath));
    if (!guard.allowed) {
      return c.json({ error: guard.reason ?? "Path outside authorized project root" }, 403);
    }

    try {
      const proposal = generateSourcePatchProposal({
        projectId: proj.id,
        rootDir: proj.rootPath,
        relativePath: body.relativePath,
        operations: parsedOps.map((p) => (p as { success: true; data: never }).data),
        originalTextHint: body.originalTextHint,
        confidence: body.confidence,
      });

      const approvalToken = crypto.randomBytes(16).toString("hex");
      const stored: StoredPatch = { ...proposal, approvalToken };
      patches.set(stored.patchId, stored);

      return c.json({
        patch: proposal,
        approvalToken,
        gitStatus: hasUncommittedGitChanges(proj.rootPath),
      });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.post("/api/source/apply-patch", async (c) => {
    const raw = await c.req.json().catch(() => null);
    const parsed = ApplySourcePatchRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: "Invalid apply-patch request", issues: parsed.error.issues }, 400);
    }

    const req = parsed.data;
    const proj = projects.get(req.projectId);
    const stored = patches.get(req.patchId);
    if (!proj || !stored || stored.projectId !== proj.id) {
      return c.json({ error: "Patch or authorized project not found" }, 404);
    }
    if (req.explicitApprovalToken !== stored.approvalToken) {
      return c.json({ error: "Explicit developer approval token mismatch; patch rejected" }, 403);
    }

    const targetPath = path.resolve(proj.rootPath, stored.relativePath);
    const guard = isPathWithinRoot(proj.rootPath, targetPath);
    if (!guard.allowed) return c.json({ error: guard.reason ?? "Path traversal blocked" }, 403);

    const realTarget = fs.realpathSync(targetPath);
    if (!isPathWithinRoot(proj.rootPath, realTarget).allowed) {
      return c.json({ error: "Symlink escape blocked" }, 403);
    }

    const currentContent = fs.readFileSync(realTarget, "utf8");
    if (stableHash(currentContent) !== stored.originalContentHash) {
      return c.json(
        {
          error:
            "File has changed on disk since diff preview was generated. Regenerate the diff to preserve uncommitted changes.",
        },
        409,
      );
    }

    stored.appliedBackupContent = currentContent;
    stored.appliedAt = Date.now();
    stored.approved = true;
    fs.writeFileSync(realTarget, stored.proposedContent, "utf8");

    return c.json({
      applied: true,
      patchId: stored.patchId,
      relativePath: stored.relativePath,
      rollbackAvailable: true,
    });
  });

  app.post("/api/source/rollback", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { patchId?: string } | null;
    const stored = body?.patchId ? patches.get(body.patchId) : undefined;
    if (!stored || stored.appliedBackupContent === undefined) {
      return c.json({ error: "No applied backup found for this patchId" }, 404);
    }
    const proj = projects.get(stored.projectId);
    if (!proj) return c.json({ error: "Authorized project not found" }, 404);

    const targetPath = path.resolve(proj.rootPath, stored.relativePath);
    if (!isPathWithinRoot(proj.rootPath, targetPath).allowed) {
      return c.json({ error: "Path outside project root" }, 403);
    }
    fs.writeFileSync(targetPath, stored.appliedBackupContent, "utf8");
    return c.json({ rolledBack: true, patchId: stored.patchId, relativePath: stored.relativePath });
  });

  app.post("/api/project/validate", async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      projectId?: string;
      scripts?: string[];
      authorizeValidationCommand?: boolean;
    } | null;
    if (!body?.authorizeValidationCommand) {
      return c.json(
        { error: "Separate explicit authorization (authorizeValidationCommand: true) is required to run validation commands." },
        403,
      );
    }
    const proj = body.projectId ? projects.get(body.projectId) : undefined;
    if (!proj) return c.json({ error: "Authorized project not found" }, 404);

    const requested = (body.scripts ?? ["typecheck"]).filter((s) => ALLOWED_VALIDATION_SCRIPTS.has(s));
    if (requested.length === 0) {
      return c.json({ error: "No allowlisted validation scripts requested (allowed: typecheck, lint, test, build)" }, 400);
    }

    const pkgPath = path.join(proj.rootPath, "package.json");
    if (!fs.existsSync(pkgPath)) {
      return c.json({ error: "No package.json found in project root" }, 400);
    }
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { scripts?: Record<string, string> };
    const runner = proj.packageManager === "pnpm" ? "pnpm" : "npm";
    const results: Array<{ command: string; exitCode: number; durationMs: number; outputPreview: string }> = [];

    for (const scriptName of requested) {
      if (!pkg.scripts?.[scriptName]) continue;
      const t0 = Date.now();
      try {
        const out = execFileSync(
          process.platform === "win32" ? `${runner}.cmd` : runner,
          ["run", scriptName],
          { cwd: proj.rootPath, encoding: "utf8", timeout: 30_000 },
        );
        results.push({
          command: `${runner} run ${scriptName}`,
          exitCode: 0,
          durationMs: Date.now() - t0,
          outputPreview: out.slice(-500),
        });
      } catch (err) {
        const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
        results.push({
          command: `${runner} run ${scriptName}`,
          exitCode: e.status ?? 1,
          durationMs: Date.now() - t0,
          outputPreview: `${e.stdout ?? ""}\n${e.stderr ?? e.message ?? ""}`.slice(-500),
        });
      }
    }

    return c.json({
      projectId: proj.id,
      commandsRun: results,
      passed: results.length > 0 && results.every((r) => r.exitCode === 0),
    });
  });

  // Extension <-> MCP live tab relay endpoints
  app.post("/api/relay/tab", async (c) => {
    const body = (await c.req.json().catch(() => null)) as ConnectedTabSnapshot | null;
    if (!body?.tabId) return c.json({ error: "tabId required" }, 400);
    connectedTabs.set(body.tabId, { ...body, updatedAt: Date.now() });
    return c.json({ ok: true });
  });

  app.get("/api/relay/tabs", (c) => c.json({ tabs: Array.from(connectedTabs.values()) }));

  app.post("/api/relay/command", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { tabId?: string; command?: unknown } | null;
    if (!body?.tabId || !body?.command) return c.json({ error: "tabId and command required" }, 400);
    const entry = { id: createId("cmd"), tabId: body.tabId, command: body.command, createdAt: Date.now() };
    queuedTabCommands.push(entry);
    return c.json({ queued: true, commandId: entry.id });
  });

  app.get("/api/relay/commands/:tabId", (c) => {
    const tabId = c.req.param("tabId");
    const matching = queuedTabCommands.filter((x) => x.tabId === tabId);
    for (const m of matching) {
      const idx = queuedTabCommands.indexOf(m);
      if (idx >= 0) queuedTabCommands.splice(idx, 1);
    }
    return c.json({ commands: matching });
  });

  return { app, pairingSecret, issueToken, registerProjectRoot };
}
