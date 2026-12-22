import { describe, expect, it, beforeEach } from "vitest";
import {
  contrastRatio,
  isValidCssUnitValue,
  normalizeColorToHex,
  t,
} from "@webmorph/utils";
import {
  createElementFingerprint,
  ElementIdentityRegistry,
  resolveElementByFingerprint,
} from "@webmorph/selector-engine";
import {
  buildLayerTree,
  generateCapabilityReport,
  inspectElement,
  isRestrictedUrl,
  navigateRelativeElement,
} from "@webmorph/dom-engine";
import { StyleEngine } from "@webmorph/style-engine";
import {
  analyzeDragStrategy,
  computeResizeStyles,
  computeSnapAndGuides,
  validateHtmlNesting,
} from "@webmorph/layout-engine";
import { ResponsiveEngine } from "@webmorph/responsive-engine";
import { AnimationEngine, detectExistingAnimations } from "@webmorph/animation-engine";
import { DesignSystemEngine } from "@webmorph/design-system-engine";
import { exportChanges, type ExportFormat } from "@webmorph/code-exporter";
import { DiagnosticsCollector } from "@webmorph/diagnostics";

describe("Core Engine Unit Tests", () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <main id="app">
        <section id="hero" style="display:flex;gap:16px;padding:32px;background:#ffffff;color:#0f172a">
          <h1 id="headline" data-testid="main-title" style="font-size:36px;color:#0f172a">Build Visually</h1>
          <button id="cta" style="background:#2563eb;color:#ffffff;border-radius:8px;padding:10px 16px">
            <span>Start Now</span>
            <svg width="16" height="16"><path d="M5 12h14"/></svg>
          </button>
        </section>
      </main>
    `;
  });

  it("utils: normalizes colors, computes WCAG contrast, validates CSS units, and translates EN/BN", () => {
    expect(normalizeColorToHex("rgb(37, 99, 235)")).toBe("#2563eb");
    expect(contrastRatio("#0f172a", "#ffffff")).toBeGreaterThan(15);
    expect(isValidCssUnitValue("clamp(1rem, 2vw, 3rem)")).toBe(true);
    expect(isValidCssUnitValue("var(--brand-primary)")).toBe(true);
    expect(isValidCssUnitValue("100dvh")).toBe(true);
    expect(t("en", "app.name")).toBe("BrightAnts AI");
    expect(t("bn", "app.name")).toBe("ব্রাইটঅ্যান্টস এআই");
  });

  it("selector-engine: fingerprints elements and resolves across DOM changes with confidence scoring", () => {
    const registry = new ElementIdentityRegistry();
    const h1 = document.getElementById("headline")!;
    const fp = createElementFingerprint(h1, registry);
    expect(fp.id).toBe("headline");
    expect(fp.dataAttributes["data-testid"]).toBe("main-title");

    // Clear WeakMap registry to force multi-signal DOM resolution
    registry.clear();
    h1.removeAttribute("id");
    const match = resolveElementByFingerprint(document, fp, registry);
    expect(match.element).toBe(h1);
    expect(match.result.found).toBe(true);
    expect(match.result.confidence).toBeGreaterThanOrEqual(0.72);
  });

  it("dom-engine: detects restricted URLs, inspects elements, builds layer tree, and navigates hierarchy", () => {
    expect(isRestrictedUrl("chrome://extensions").restricted).toBe(true);
    expect(isRestrictedUrl("https://example.com").restricted).toBe(false);

    const registry = new ElementIdentityRegistry();
    const h1 = document.getElementById("headline")!;
    const info = inspectElement(h1, registry);
    expect(info.tagName).toBe("h1");
    expect(info.breadcrumbs.map((b) => b.tagName)).toContain("section");

    const parent = navigateRelativeElement(h1, "parent");
    expect(parent?.id).toBe("hero");
    expect(navigateRelativeElement(h1, "next-sibling")?.id).toBe("cta");

    const tree = buildLayerTree(document.body, registry);
    expect(tree.hasChildren).toBe(true);
    const cap = generateCapabilityReport(document, "https://example.com");
    expect(cap.isRestrictedPage).toBe(false);
    expect(cap.supported).toContain("standard-dom");
  });

  it("style-engine: preserves original inline values, avoids !important by default, and resets cleanly", () => {
    const styleEngine = new StyleEngine();
    const h1 = document.getElementById("headline")!;
    const applied = styleEngine.applyStyles(h1, { "font-size": "48px", "letter-spacing": "-0.02em" });
    expect(applied.errors).toHaveLength(0);
    expect(h1.style.getPropertyValue("font-size")).toBe("48px");
    expect(h1.style.getPropertyPriority("font-size")).toBe("");

    styleEngine.resetElement(h1);
    expect(h1.style.getPropertyValue("font-size")).toBe("36px");
    expect(h1.style.getPropertyValue("letter-spacing")).toBe("");
  });

  it("layout-engine: keeps flex/grid children responsive during drag, computes aspect-locked resize & guides, validates nesting", () => {
    const h1 = document.getElementById("headline")!;
    const strategy = analyzeDragStrategy(h1);
    expect(strategy.mode).toBe("reorder-siblings");
    expect(strategy.preservesResponsiveLayout).toBe(true);

    const resized = computeResizeStyles(
      { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 },
      100,
      10,
      { lockAspectRatio: true },
    );
    expect(resized).toEqual({ width: "300px", height: "150px" });

    const snap = computeSnapAndGuides(
      { x: 103, y: 50, left: 103, top: 50, right: 203, bottom: 100, width: 100, height: 50 },
      [{ x: 100, y: 200, left: 100, top: 200, right: 300, bottom: 250, width: 200, height: 50 }],
      { snapThreshold: 6 },
    );
    expect(snap.x).toBe(100);
    expect(snap.guides.length).toBeGreaterThan(0);

    expect(validateHtmlNesting("button", "a").valid).toBe(false);
    expect(validateHtmlNesting("p", "div").valid).toBe(false);
    expect(validateHtmlNesting("div", "section").valid).toBe(true);
  });

  it("responsive-engine: generates media & container rules and detects breakpoints", () => {
    const resp = new ResponsiveEngine();
    const res = resp.addRule(document, {
      selector: "#hero",
      breakpoint: "mobile-390",
      properties: { "flex-direction": "column", gap: "12px" },
    });
    expect(res.errors).toHaveLength(0);
    const css = resp.generateCss();
    expect(css).toContain("@media (max-width: 390px)");
    expect(css).toContain("flex-direction: column;");
    expect(document.getElementById("webmorph-ai-responsive-styles")).not.toBeNull();
  });

  it("animation-engine: attaches bundled CSP-safe accordion behavior and detects existing libraries", () => {
    const anim = new AnimationEngine();
    const wrap = document.createElement("div");
    wrap.innerHTML = `<div data-wm-accordion-item="true"><button data-wm-accordion-trigger="true" aria-expanded="false">Q</button><div data-wm-accordion-panel="true" hidden>A</div></div>`;
    document.body.appendChild(wrap);

    const cleanup = anim.attachBundledBehavior(wrap, "accordion");
    const trigger = wrap.querySelector("[data-wm-accordion-trigger]") as HTMLButtonElement;
    const panel = wrap.querySelector("[data-wm-accordion-panel]") as HTMLElement;
    trigger.click();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);

    cleanup();
    const info = detectExistingAnimations(document);
    expect(info.librariesDetected.some((l) => l.name === "CSS")).toBe(true);
    anim.destroy(document);
  });

  it("design-system-engine: extracts primary colors, typography, radii, and button styles", () => {
    const ds = new DesignSystemEngine().extract(document, { forceRefresh: true });
    expect(ds.colors.primary).toContain("#2563eb");
    expect(ds.typography.headingScale["h1"]?.fontSize).toBe("36px");
    expect(ds.buttonStyles.length).toBeGreaterThan(0);
  });

  it("code-exporter: exports all 12 formats with explicit provenance labels & valid Shopify Liquid schema", () => {
    const formats: ExportFormat[] = [
      "html", "css", "responsive-css", "json-patch", "react-jsx", "react-tsx",
      "nextjs", "tailwind", "shopify-liquid", "vue", "revision-report", "diff",
    ];
    for (const fmt of formats) {
      const artifact = exportChanges({
        format: fmt,
        componentName: "HeroBanner",
        pageUrl: "https://client.example.com",
        elementHtml: '<section class="hero"><h1>Hello</h1></section>',
        originalHtml: '<section class="hero"><h1>Old</h1></section>',
        transactions: [
          {
            transactionId: "tx_1",
            source: "manual",
            label: "Increase font size",
            url: "https://client.example.com",
            timestamp: Date.now(),
            status: "committed",
            operations: [
              {
                operationId: "op_1",
                transactionId: "tx_1",
                target: "#headline",
                resolvedSelector: "#headline",
                operation: {
                  type: "setStyle",
                  target: "#headline",
                  properties: { "font-size": "48px", display: "flex" },
                  important: false,
                },
                validationResult: { valid: true, errors: [], warnings: [] },
                timestamp: Date.now(),
                status: "applied",
              },
            ],
          },
        ],
      });
      expect(artifact.content.length).toBeGreaterThan(10);
      expect(artifact.provenanceLabel).toBe("inferred-reconstruction");
      if (fmt === "shopify-liquid") {
        expect(artifact.content).toContain("{% schema %}");
        expect(artifact.content).toContain('"presets"');
      }
      if (fmt === "nextjs") {
        expect(artifact.content).toContain('"use client";');
        expect(artifact.content).toContain("className=");
      }
    }
  });

  it("diagnostics: records metrics & redacts private data from exported reports", () => {
    const diag = new DiagnosticsCollector();
    diag.record("error", "ai-engine", "Failed with token sk-proj-1234567890abcdefghijklmnop", "INVALID_AI_CONFIG");
    diag.recordMetric("activationMs", 12.4);
    const report = diag.buildReport({
      extensionVersion: "0.1.0",
      activeTabStatus: "ready",
      contentScriptStatus: "connected",
      backendStatus: "connected",
      aiProviderStatus: { provider: "openai", model: "gpt-4.1-mini", ready: true },
      mcpStatus: "disconnected",
      localBridgeStatus: "connected",
      activeObservers: 1,
      appliedPatches: 2,
      failedOperations: 0,
    });
    expect(report.recentEvents[0]?.message).not.toContain("sk-proj-");
    expect(report.recentEvents[0]?.actionableHint).toBeTruthy();
  });
});
