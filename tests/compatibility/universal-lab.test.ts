import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, beforeEach } from "vitest";
import {
  detectElementCapability,
  generateCapabilityReport,
} from "@webmorph/dom-engine";
import { PatchEngine } from "@webmorph/patch-engine";
import { DesignSystemEngine } from "@webmorph/design-system-engine";
import { detectExistingAnimations } from "@webmorph/animation-engine";
import { createElementFingerprint, resolveElementByFingerprint } from "@webmorph/selector-engine";

const fixtureHtml = fs.readFileSync(path.resolve("fixtures/universal-lab.html"), "utf8");

describe("Universal Website Compatibility Test Laboratory", () => {
  beforeEach(() => {
    document.open();
    document.write(fixtureHtml);
    document.close();

    // Ensure Open Shadow DOM is attached deterministically in happy-dom
    const host = document.getElementById("open-shadow-host");
    if (host && !host.shadowRoot && host.attachShadow) {
      const sr = host.attachShadow({ mode: "open" });
      sr.innerHTML = '<div class="shadow-card"><h4 id="shadow-title">Open Shadow Heading</h4></div>';
    }
  });

  it("detects frameworks, capabilities (Shadow DOM, SVG, Canvas), and existing animations (AOS, Framer Motion)", () => {
    const cap = generateCapabilityReport(document, "https://lab.webmorph.test");
    expect(cap.isRestrictedPage).toBe(false);
    expect(cap.supported).toEqual(expect.arrayContaining(["standard-dom", "svg", "open-shadow-dom"]));
    expect(cap.limited.some((l) => l.kind === "canvas")).toBe(true);

    const names = cap.detectedFrameworks.map((f) => f.name);
    expect(names).toEqual(expect.arrayContaining(["Next.js", "React", "Shopify", "WordPress"]));

    const anims = detectExistingAnimations(document);
    expect(anims.hasAosElements).toBe(true);
    expect(anims.librariesDetected.some((l) => l.name === "Framer Motion")).toBe(true);

    const canvas = document.getElementById("chart-canvas")!;
    expect(detectElementCapability(canvas)).toBe("canvas");
    const svg = document.getElementById("complex-svg")!;
    expect(detectElementCapability(svg)).toBe("svg");
  });

  it("edits Open Shadow DOM, RTL/Arabic & Bangla text, and preserves existing cart click interactions", () => {
    const engine = new PatchEngine({
      doc: document,
      designSystemProvider: () => new DesignSystemEngine().extract(document),
    });

    // Attach host app interactive event listener
    let cartItems = 0;
    const cartBtn = document.getElementById("cart-btn")!;
    const cartCount = document.getElementById("cart-count")!;
    cartBtn.addEventListener("click", () => {
      cartItems += 1;
      cartCount.textContent = String(cartItems);
    });

    // Edit cart button text & style without breaking click listener or count badge
    engine.setSelection(cartBtn);
    engine.executeTransaction(
      [
        { type: "setText", target: "selected-element", text: "Bag", preserveNestedMarkup: true },
        { type: "setStyle", target: "selected-element", properties: { "border-radius": "9999px" }, important: false },
      ],
      { label: "Customize cart button", source: "manual" },
    );
    cartBtn.click();
    expect(cartCount.textContent).toBe("1");
    expect(cartBtn.textContent).toContain("Bag");

    // Open Shadow DOM element resolution & editing
    const host = document.getElementById("open-shadow-host")!;
    const shadowTitle = host.shadowRoot!.getElementById("shadow-title")!;
    const fp = createElementFingerprint(shadowTitle, engine.registry);
    engine.registry.clear();
    const resolved = resolveElementByFingerprint(document, fp, engine.registry);
    expect(resolved.element).toBe(shadowTitle);
    expect(resolved.result.found).toBe(true);

    // RTL & Bangla edits
    const rtl = document.getElementById("rtl-copy")!;
    engine.setSelection(rtl);
    engine.executeTransaction(
      [{ type: "setStyle", target: "selected-element", properties: { "font-size": "20px" }, important: false }],
      { label: "RTL typography tweak", source: "manual" },
    );
    expect((rtl as HTMLElement).style.fontSize).toBe("20px");

    engine.destroy();
  });

  it("reconciles dynamic DOM re-renders and pauses conflicting patches safely without infinite mutation loops", () => {
    const conflicts: string[] = [];
    const engine = new PatchEngine({
      doc: document,
      onConflict: (notice) => conflicts.push(notice.reason),
    });

    const banner = document.getElementById("dynamic-counter-banner")!;
    engine.setSelection(banner);
    engine.executeTransaction(
      [{ type: "setStyle", target: "selected-element", properties: { color: "rgb(37, 99, 235)" }, important: false }],
      { label: "Highlight dynamic banner", source: "manual" },
    );

    // Simulate framework overwriting style 3 times rapidly
    for (let i = 0; i < 3; i++) {
      (banner as HTMLElement).style.color = "rgb(0, 0, 0)";
      engine.reconciler.reconcileNow();
    }

    // 1st and 2nd reconcile re-applied; 3rd detects conflict loop and pauses safely
    expect(conflicts.length).toBe(1);
    expect(engine.reconciler.getPausedConflicts()).toHaveLength(1);

    engine.destroy();
  });
});
