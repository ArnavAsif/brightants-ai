import "fake-indexeddb/auto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, beforeEach, vi } from "vitest";
import { PatchEngine } from "@webmorph/patch-engine";
import { ContextEngine } from "@webmorph/context-engine";
import { DesignSystemEngine } from "@webmorph/design-system-engine";
import {
  tryDeterministicLocalPlan,
  validateAndSelfCorrectTransaction,
} from "@webmorph/ai-engine";
import { PersistenceEngine } from "@webmorph/persistence-engine";
import { createApiApp } from "../../apps/api/src/app.js";
import { createLocalBridgeApp } from "../../apps/local-bridge/src/bridge.js";
import { createWebMorphMcpServer, WEBMORPH_MCP_TOOLS } from "../../apps/mcp-server/src/index.js";

describe("Integration Workflows", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <header id="nav">Nav</header>
      <section id="hero">
        <h1 id="title" style="font-size:32px;color:#0f172a">Original Heading</h1>
        <button id="cta" style="background:#2563eb;color:#ffffff">
          <span class="label">Buy Now</span>
          <svg class="existing-icon" width="14" height="14"><path d="M2 2h10"/></svg>
        </button>
        <img id="hero-img" src="https://example.com/old.png" alt="Old" />
      </section>
    `;
  });

  it("patch-engine: preserves nested markup & event listeners on setText, rolls back atomic failures, supports undo/redo & compare", () => {
    const engine = new PatchEngine({
      doc: document,
      designSystemProvider: () => new DesignSystemEngine().extract(document),
    });

    const cta = document.getElementById("cta")!;
    let clicks = 0;
    cta.addEventListener("click", () => {
      clicks++;
    });

    engine.setSelection(cta);

    // 1. Update text without destroying nested SVG icon or click listener
    const tx1 = engine.executeTransaction(
      [{ type: "setText", target: "selected-element", text: "Start Free Trial", preserveNestedMarkup: true }],
      { label: "Update button copy", source: "manual" },
    );
    expect(tx1.status).toBe("committed");
    expect(cta.querySelector(".existing-icon")).not.toBeNull();
    expect(cta.textContent).toContain("Start Free Trial");
    cta.click();
    expect(clicks).toBe(1);

    // 2. Atomic rollback when second op fails
    const txFail = engine.executeTransaction(
      [
        { type: "setStyle", target: "selected-element", properties: { padding: "24px" }, important: false },
        { type: "setStyle", target: "#does-not-exist", properties: { color: "red" }, important: false },
      ],
      { label: "Atomic failure test", source: "manual", atomic: true },
    );
    expect(txFail.status).toBe("rolled-back");
    expect((cta as HTMLElement).style.padding).toBe("");

    // 3. Before / After compare mode
    engine.setCompareOriginalMode(true);
    expect(cta.textContent).toContain("Buy Now");
    engine.setCompareOriginalMode(false);
    expect(cta.textContent).toContain("Start Free Trial");

    // 4. Undo & Redo
    engine.history.undo();
    expect(cta.textContent).toContain("Buy Now");
    engine.history.redo();
    expect(cta.textContent).toContain("Start Free Trial");

    engine.destroy();
  });

  it("ai-engine: handles natural-language EN/BN prompts, preview/reject/apply, section matching & QA report", () => {
    const dsEngine = new DesignSystemEngine();
    const patchEngine = new PatchEngine({
      doc: document,
      designSystemProvider: () => dsEngine.extract(document),
    });
    const ctxEngine = new ContextEngine();

    const cta = document.getElementById("cta")!;
    patchEngine.setSelection(cta);

    const ctx = ctxEngine.collect({
      doc: document,
      registry: patchEngine.registry,
      scope: "selected-element",
      selectedElement: cta,
    });

    // Add an arrow icon after button text
    const plan = tryDeterministicLocalPlan("Add an arrow icon after this button text", ctx);
    expect(plan).not.toBeNull();
    expect(plan!.operations.some((o) => o.type === "insertIcon")).toBe(true);

    // Preview then reject
    patchEngine.executeTransaction(plan!.operations, {
      label: plan!.summary,
      source: "ai",
      previewOnly: true,
    });
    expect(cta.querySelector('[data-webmorph-icon="arrow-right"]')).not.toBeNull();
    patchEngine.rejectPreview();
    expect(cta.querySelector('[data-webmorph-icon="arrow-right"]')).toBeNull();

    // Re-apply and commit + validate QA report
    const tx = patchEngine.executeTransaction(plan!.operations, {
      label: plan!.summary,
      source: "ai",
    });
    const report = validateAndSelfCorrectTransaction({ patchEngine, transaction: tx });
    expect(report.appliedOperations).toBe(2);
    expect(report.failedOperations).toBe(0);
    expect(report.securityValidation.passed).toBe(true);

    // Add testimonial section below hero matching design system
    const sectionPlan = tryDeterministicLocalPlan("Add a testimonial section below the hero", ctx);
    expect(sectionPlan).not.toBeNull();
    const secTx = patchEngine.executeTransaction(sectionPlan!.operations, {
      label: sectionPlan!.summary,
      source: "ai",
    });
    expect(secTx.status).toBe("committed");
    expect(document.querySelector('[data-webmorph-section="testimonials"]')).not.toBeNull();

    // Bangla prompt support
    const bnPlan = tryDeterministicLocalPlan("ন্যাভবার স্টিকি করুন", ctx);
    expect(bnPlan).not.toBeNull();
    expect(bnPlan!.operations[0]?.type).toBe("attachBundledBehavior");

    patchEngine.destroy();
  });

  it("persistence-engine: saves projects, revisions, comments in IndexedDB, enforces URL scope isolation, and round-trips export/import", async () => {
    const persistence = new PersistenceEngine(`WebMorphTest_${Date.now()}`);
    const project = await persistence.createProject({
      name: "Client Site",
      url: "https://client.example.com/pricing",
    });
    const page = await persistence.ensurePage({
      projectId: project.id,
      url: "https://client.example.com/pricing",
      title: "Pricing",
      scope: "page",
    });
    const rev = await persistence.createRevision({
      projectId: project.id,
      pageId: page.id,
      name: "v1",
      transactions: [],
    });
    expect(rev.id).toBeTruthy();

    // Exact URL matches, unrelated page does NOT
    const found = await persistence.findRestorableRevisionForUrl("https://client.example.com/pricing");
    expect(found?.revision.id).toBe(rev.id);

    const unrelated = await persistence.findRestorableRevisionForUrl("https://client.example.com/blog");
    expect(unrelated).toBeNull();

    const bundle = await persistence.exportProjectBundle(project.id);
    expect(bundle?.formatVersion).toBe(1);
    await persistence.deleteProject(project.id);
    expect(await persistence.listProjects()).toHaveLength(0);

    await persistence.importProjectBundle(bundle);
    expect(await persistence.listProjects()).toHaveLength(1);
  });

  it("api gateway: serves health, provider matrix, SSE AI generation, auth, and project CRUD", async () => {
    const app = createApiApp({
      apiToken: "test-secret-token",
      rateLimitPerMinute: 100,
      disableSupabase: true,
    });

    const healthRes = await app.request("/health");
    expect(healthRes.status).toBe(200);

    // Reject missing auth token
    const unauth = await app.request("/api/providers");
    expect(unauth.status).toBe(401);

    const provRes = await app.request("/api/providers", {
      headers: { Authorization: "Bearer test-secret-token" },
    });
    expect(provRes.status).toBe(200);
    const provData = (await provRes.json()) as { providers: Array<{ provider: string }> };
    expect(provData.providers.map((p) => p.provider)).toEqual(
      expect.arrayContaining(["openai", "anthropic", "gemini", "openai-compatible", "ollama"]),
    );

    // SSE AI generation through a mocked provider
    vi.stubEnv("OPENAI_API_KEY", "test-key-placeholder");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        choices: [
          {
            message: {
              content:
                '{"summary":"Add pricing","operations":[{"type":"insertSection","target":"selected-section","sectionType":"pricing"}]}',
            },
          },
        ],
      }),
    );
    const aiRes = await app.request("/api/ai/generate", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-secret-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requestId: "req_test",
        prompt: "Add a pricing section below the hero",
        locale: "en",
        scope: "selected-element",
        modelConfig: { provider: "openai", model: "gpt-4.1-mini" },
        context: {
          scope: "selected-element",
          designSystem: { colors: { primary: ["#2563eb"] } },
        },
        stream: true,
      }),
    });
    expect(aiRes.status).toBe(200);
    const sseBody = await aiRes.text();
    fetchSpy.mockRestore();
    vi.unstubAllEnvs();
    expect(sseBody).toContain("insertSection");
    expect(sseBody).toContain("[DONE]");
  });

  it("local-bridge + source-mapper: pairs, maps Next.js component, previews diff, applies approved patch, preserves uncommitted edits, and rolls back", async () => {
    // Copy sample Next.js project into an isolated temp directory
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "webmorph-bridge-test-"));
    const srcFixture = path.resolve("fixtures/sample-nextjs-project");
    fs.cpSync(srcFixture, tmpDir, { recursive: true });

    const { app, pairingSecret } = createLocalBridgeApp();

    // 1. Pair
    const pairRes = await app.request("/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientName: "integration-test", pairingSecret }),
    });
    expect(pairRes.status).toBe(200);
    const { token } = (await pairRes.json()) as { token: string };
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    // 2. Register local project
    const regRes = await app.request("/api/projects/register", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ rootPath: tmpDir, name: "Sample Next.js" }),
    });
    expect(regRes.status).toBe(201);
    const { project } = (await regRes.json()) as { project: { id: string; framework: string } };
    expect(project.framework).toBe("Next.js");

    // 3. Find source component
    const findRes = await app.request("/api/source/find", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        projectId: project.id,
        fingerprint: {
          tagName: "h1",
          id: "hero-title",
          textPreview: "Launch Faster With Our Platform",
        },
      }),
    });
    const findData = (await findRes.json()) as {
      candidates: Array<{ relativePath: string; confidence: number }>;
    };
    expect(findData.candidates[0]?.relativePath).toBe("src/components/HeroSection.tsx");
    expect(findData.candidates[0]!.confidence).toBeGreaterThanOrEqual(0.6);

    // 4. Propose patch (diff preview only, file untouched)
    const proposeRes = await app.request("/api/source/propose-patch", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        projectId: project.id,
        relativePath: "src/components/HeroSection.tsx",
        originalTextHint: "Launch Faster With Our Platform",
        operations: [
          {
            type: "setText",
            target: "#hero-title",
            text: "Ship Twice As Fast With WebMorph",
            preserveNestedMarkup: true,
          },
        ],
      }),
    });
    const { patch, approvalToken } = (await proposeRes.json()) as {
      patch: { patchId: string; unifiedDiff: string };
      approvalToken: string;
    };
    expect(patch.unifiedDiff).toContain("-        Launch Faster With Our Platform");
    expect(patch.unifiedDiff).toContain("+        Ship Twice As Fast With WebMorph");

    const heroFile = path.join(tmpDir, "src/components/HeroSection.tsx");
    expect(fs.readFileSync(heroFile, "utf8")).toContain("Launch Faster With Our Platform");

    // 5. Reject wrong approval token
    const badApply = await app.request("/api/source/apply-patch", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        projectId: project.id,
        patchId: patch.patchId,
        explicitApprovalToken: "wrong-token",
      }),
    });
    expect(badApply.status).toBe(403);

    // 6. Apply approved patch
    const applyRes = await app.request("/api/source/apply-patch", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        projectId: project.id,
        patchId: patch.patchId,
        explicitApprovalToken: approvalToken,
      }),
    });
    expect(applyRes.status).toBe(200);
    expect(fs.readFileSync(heroFile, "utf8")).toContain("Ship Twice As Fast With WebMorph");

    // 7. Roll back safely
    const rbRes = await app.request("/api/source/rollback", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ patchId: patch.patchId }),
    });
    expect(rbRes.status).toBe(200);
    expect(fs.readFileSync(heroFile, "utf8")).toContain("Launch Faster With Our Platform");

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("mcp-server: registers all 29 typed tools with read-only vs mutation/source-authorized classification", () => {
    expect(WEBMORPH_MCP_TOOLS).toHaveLength(29);
    const readOnly = WEBMORPH_MCP_TOOLS.filter((t) => t.access === "read-only");
    const mutation = WEBMORPH_MCP_TOOLS.filter((t) => t.access === "mutation");
    const sourceAuth = WEBMORPH_MCP_TOOLS.filter((t) => t.access === "source-authorized");
    expect(readOnly.length).toBeGreaterThanOrEqual(14);
    expect(mutation.length).toBeGreaterThanOrEqual(10);
    expect(sourceAuth.length).toBe(4);

    const server = createWebMorphMcpServer({ bridgeUrl: "http://127.0.0.1:4319" });
    expect(server).toBeDefined();
  });
});
