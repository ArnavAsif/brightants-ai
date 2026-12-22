import { describe, expect, it } from "vitest";
import { ElementIdentityRegistry } from "@webmorph/selector-engine";
import { buildLayerTree, inspectElement } from "@webmorph/dom-engine";
import { DesignSystemEngine } from "@webmorph/design-system-engine";
import { ContextEngine } from "@webmorph/context-engine";
import { PatchEngine } from "@webmorph/patch-engine";

describe("Performance & Resource Cleanup Benchmarks", () => {
  it("handles 1,500-node DOM inspection, layer tree, design system, context, and patching within strict budgets", () => {
    const items = Array.from({ length: 500 }, (_, i) =>
      `<article class="card" data-testid="item-${i}"><h3>Card ${i}</h3><p>Description ${i}</p></article>`,
    ).join("");
    document.body.innerHTML = `<main id="perf-root">${items}</main>`;

    const registry = new ElementIdentityRegistry();
    const target = document.querySelector('[data-testid="item-250"]')!;

    const tInspect0 = performance.now();
    const inspected = inspectElement(target, registry);
    const inspectMs = performance.now() - tInspect0;
    expect(inspected.tagName).toBe("article");
    expect(inspectMs).toBeLessThan(150);

    const tTree0 = performance.now();
    const tree = buildLayerTree(document.body, registry, { maxDepth: 4, maxNodes: 800 });
    const treeMs = performance.now() - tTree0;
    expect(tree.hasChildren).toBe(true);
    expect(treeMs).toBeLessThan(350);

    const tDs0 = performance.now();
    const ds = new DesignSystemEngine().extract(document, { forceRefresh: true });
    const dsMs = performance.now() - tDs0;
    expect(ds.extractedAt).toBeGreaterThan(0);
    expect(dsMs).toBeLessThan(500);

    const tCtx0 = performance.now();
    const ctx = new ContextEngine().collect({
      doc: document,
      registry,
      scope: "selected-element",
      selectedElement: target,
    });
    const ctxMs = performance.now() - tCtx0;
    expect(ctx.estimatedTokens).toBeLessThanOrEqual(ctx.tokenBudget + 500);
    expect(ctxMs).toBeLessThan(400);

    // Patch latency & repeated activation/deactivation cleanup
    const engine = new PatchEngine({ doc: document, registry });
    for (let cycle = 0; cycle < 10; cycle++) {
      engine.startReconciliation();
      engine.setSelection(target);
      const tPatch0 = performance.now();
      const tx = engine.executeTransaction(
        [{ type: "setStyle", target: "selected-element", properties: { padding: `${12 + cycle}px` }, important: false }],
        { label: `Cycle ${cycle}`, source: "manual" },
      );
      const patchMs = performance.now() - tPatch0;
      expect(tx.status).toBe("committed");
      expect(patchMs).toBeLessThan(100);
      engine.reconciler.stop();
    }

    engine.destroy();
    expect(engine.reconciler.getActiveBindingCount()).toBe(0);
    expect(document.getElementById("webmorph-ai-animations")).toBeNull();
  });
});
