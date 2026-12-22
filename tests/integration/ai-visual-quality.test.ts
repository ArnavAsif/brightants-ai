import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PatchEngine } from "@webmorph/patch-engine";
import { ContextEngine } from "@webmorph/context-engine";
import { StyleEngine } from "@webmorph/style-engine";
import { buildModelContextJson } from "@webmorph/ai-engine";
import { salvageAIEditPlan } from "@webmorph/security-engine";
import type { EditOperation } from "@webmorph/shared-schema";
import { createApiApp } from "../../apps/api/src/app.js";

const setStyle = (target: string, properties: Record<string, string>): EditOperation => ({
  type: "setStyle",
  target,
  properties,
  important: false,
});

describe("AI visual edit quality", () => {
  let engine: PatchEngine;
  const title = () => document.getElementById("title") as HTMLElement;

  beforeEach(() => {
    document.body.innerHTML = `
      <section id="hero" style="background-color:#111111">
        <h1 id="title" style="font-size:32px">Fresh coffee</h1>
        <div class="grid"><div class="card"><h3>One</h3></div><div class="card"><h3>Two</h3></div></div>
        <svg><path d="M5 12h14"/></svg>
      </section>`;
    engine = new PatchEngine({ doc: document });
    engine.setSelection(document.getElementById("hero"));
  });
  afterEach(() => {
    engine.destroy();
    vi.restoreAllMocks();
  });

  it("stacks a follow-up preview on the previous one, and rejecting only drops the newest", () => {
    const preview = { label: "p", source: "ai" as const, previewOnly: true };
    engine.executeTransaction([setStyle("#title", { "font-size": "60px" })], preview);
    engine.executeTransaction([setStyle("#title", { "font-size": "72px" })], preview);
    expect(title().style.fontSize).toBe("72px");
    engine.rejectPreview();
    expect(title().style.fontSize).toBe("60px");
    engine.history.undo();
    expect(title().style.fontSize).toBe("32px");
  });

  it("keeps the valid part of a non-atomic plan and leaves it undoable", () => {
    const tx = engine.executeTransaction(
      [setStyle("#missing", { color: "red" }), setStyle("#title", { "font-size": "70px" })],
      { label: "p", source: "ai", previewOnly: true, atomic: false },
    );
    expect(tx.status).toBe("partial-failure");
    expect(title().style.fontSize).toBe("70px");
    expect(engine.rejectPreview()).toBe(true);
    expect(title().style.fontSize).toBe("32px");
  });

  it("restores longhand inline styles after undoing a shorthand", () => {
    const hero = document.getElementById("hero") as HTMLElement;
    const styles = new StyleEngine();
    const { previous } = styles.applyStyles(hero, { background: "#ffffff" });
    styles.restoreStyles(hero, previous);
    expect(hero.style.backgroundColor).toBe("#111111");
  });

  it("does not bring an older value back when the page changes after a follow-up edit", () => {
    const opts = { label: "p", source: "ai" as const };
    engine.executeTransaction([setStyle("#title", { "font-size": "60px", color: "red" })], opts);
    engine.executeTransaction([setStyle("#title", { "font-size": "72px" })], opts);
    title().style.color = "blue"; // host page overwrites only the color
    for (let i = 0; i < 4; i++) engine.reconciler.reconcileNow();
    expect(title().style.fontSize).toBe("72px");
    expect(title().style.color).toBe("red");
    expect(engine.reconciler.getPausedConflicts()).toEqual([]);
  });

  it("gives the model a targetable outline of the selected subtree within the size limit", () => {
    const ctx = new ContextEngine().collect({
      doc: document,
      registry: engine.registry,
      scope: "selected-element",
      selectedElement: document.getElementById("hero"),
    });
    const cards = ctx.elementOutline.filter((n) => n.name === "div.card");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.ref).not.toBe(cards[1]!.ref);
    expect(engine.registry.getById(cards[1]!.ref)).toBe(document.querySelectorAll(".card")[1]);
    expect(ctx.sanitizedHtmlFenced).not.toContain("M5 12h14");

    const json = buildModelContextJson({ ...ctx, sanitizedHtmlFenced: "x".repeat(90_000) }, 20_000);
    expect(json.length).toBeLessThanOrEqual(20_000);
    const parsed = JSON.parse(json) as { outline: unknown[]; designSystem: unknown };
    expect(parsed.outline.length).toBe(ctx.elementOutline.length);
    expect(parsed.designSystem).toBeTruthy();
  });

  it("drops only the invalid or unsafe operations of an AI plan", () => {
    const res = salvageAIEditPlan({
      summary: "Redesign",
      operations: [
        setStyle("#title", { color: "#fff" }),
        { type: "addAnimation", target: "#title", preset: "fade-in-up" },
        { type: "setAttribute", target: "#title", attributes: { onclick: "alert(1)" } },
      ],
    });
    expect(res.plan?.operations.map((o) => o.type)).toEqual(["setStyle"]);
    expect(res.plan?.warnings).toHaveLength(2);
    expect(
      salvageAIEditPlan({ summary: "x", operations: [{ type: "runScript", code: "1" }] }).valid,
    ).toBe(false);
  });

  it("api: sends design requests and the screenshot to the model instead of the keyword solver", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key-placeholder");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({ summary: "Redesigned", operations: [setStyle("el_1", { gap: "24px" })] }),
            },
          },
        ],
      }),
    );
    const res = await createApiApp({ disableSupabase: true, requireAuth: false }).request("/api/ai/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: "r",
        prompt: "redesign this card, better spacing and typography",
        modelConfig: { provider: "openai", model: "gpt-4.1-mini" },
        context: { scope: "selected-element" },
        attachments: [
          { kind: "screenshot", mimeType: "image/jpeg", dataUrl: "data:image/jpeg;base64,AAAA" },
        ],
        stream: false,
      }),
    });
    vi.unstubAllEnvs();
    expect(((await res.json()) as { plan: { summary: string } }).plan.summary).toBe("Redesigned");
    expect(String(fetchSpy.mock.calls[0]?.[1]?.body)).toContain("data:image/jpeg;base64,AAAA");
  });
});
