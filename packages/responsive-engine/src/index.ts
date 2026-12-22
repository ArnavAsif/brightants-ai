import type { BreakpointName } from "@webmorph/shared-schema";
import { validateCssDeclaration } from "@webmorph/security-engine";
import { detectLayoutAnomalies, type LayoutAnomaly } from "@webmorph/layout-engine";
import { camelToKebab } from "@webmorph/utils";

export interface ViewportPreset {
  id: BreakpointName;
  label: string;
  width: number | null;
  height: number | null;
  mediaQuery: string | null;
}

export const VIEWPORT_PRESETS: ViewportPreset[] = [
  { id: "global", label: "Current Viewport", width: null, height: null, mediaQuery: null },
  { id: "desktop-1920", label: "Desktop 1920px", width: 1920, height: 1080, mediaQuery: "(min-width: 1536px)" },
  { id: "desktop-1440", label: "Desktop 1440px", width: 1440, height: 900, mediaQuery: "(max-width: 1440px)" },
  { id: "laptop-1280", label: "Laptop 1280px", width: 1280, height: 800, mediaQuery: "(max-width: 1280px)" },
  { id: "tablet-1024", label: "Tablet 1024px", width: 1024, height: 768, mediaQuery: "(max-width: 1024px)" },
  { id: "tablet-768", label: "Tablet 768px", width: 768, height: 1024, mediaQuery: "(max-width: 768px)" },
  { id: "mobile-430", label: "Mobile 430px", width: 430, height: 932, mediaQuery: "(max-width: 430px)" },
  { id: "mobile-390", label: "Mobile 390px", width: 390, height: 844, mediaQuery: "(max-width: 390px)" },
  { id: "mobile-375", label: "Mobile 375px", width: 375, height: 812, mediaQuery: "(max-width: 375px)" },
  { id: "custom", label: "Custom Viewport", width: null, height: null, mediaQuery: null },
];

export interface ResponsiveRuleEntry {
  id: string;
  selector: string;
  breakpoint: BreakpointName;
  mediaQuery: string | null;
  containerQuery: string | null;
  properties: Record<string, string>;
}

export class ResponsiveEngine {
  private sheetId = "webmorph-ai-responsive-styles";
  private rules: ResponsiveRuleEntry[] = [];

  getMediaQueryForBreakpoint(breakpoint: BreakpointName, customMediaQuery?: string): string | null {
    if (customMediaQuery) return customMediaQuery;
    const preset = VIEWPORT_PRESETS.find((p) => p.id === breakpoint);
    return preset?.mediaQuery ?? null;
  }

  addRule(
    doc: Document,
    entry: Omit<ResponsiveRuleEntry, "id" | "mediaQuery" | "containerQuery"> & {
      mediaQuery?: string;
      containerQuery?: string;
    },
  ): { entry?: ResponsiveRuleEntry; errors: string[] } {
    const errors: string[] = [];
    const safeProps: Record<string, string> = {};

    for (const [k, v] of Object.entries(entry.properties)) {
      const prop = camelToKebab(k.trim());
      const check = validateCssDeclaration(prop, v);
      if (!check.valid) {
        errors.push(check.reason ?? `Invalid responsive property ${prop}`);
      } else {
        safeProps[prop] = v.trim();
      }
    }

    if (errors.length > 0) {
      return { errors };
    }

    const mediaQuery = this.getMediaQueryForBreakpoint(entry.breakpoint, entry.mediaQuery);
    const containerQuery = entry.containerQuery ?? null;
    const id = `${entry.breakpoint}::${mediaQuery ?? "all"}::${containerQuery ?? "none"}::${entry.selector}`;

    const existing = this.rules.find((r) => r.id === id);
    if (existing) {
      existing.properties = { ...existing.properties, ...safeProps };
      this.flush(doc);
      return { entry: existing, errors: [] };
    }

    const created: ResponsiveRuleEntry = {
      id,
      selector: entry.selector,
      breakpoint: entry.breakpoint,
      mediaQuery,
      containerQuery,
      properties: safeProps,
    };
    this.rules.push(created);
    this.flush(doc);
    return { entry: created, errors: [] };
  }

  removeRule(doc: Document, id: string): boolean {
    const idx = this.rules.findIndex((r) => r.id === id);
    if (idx < 0) return false;
    this.rules.splice(idx, 1);
    this.flush(doc);
    return true;
  }

  getRules(): ResponsiveRuleEntry[] {
    return this.rules.map((r) => ({ ...r, properties: { ...r.properties } }));
  }

  getInheritanceForSelector(selector: string): Array<{
    breakpoint: BreakpointName;
    mediaQuery: string | null;
    properties: Record<string, string>;
  }> {
    return this.rules
      .filter((r) => r.selector === selector)
      .map((r) => ({
        breakpoint: r.breakpoint,
        mediaQuery: r.mediaQuery,
        properties: { ...r.properties },
      }));
  }

  /** `important` is for the live page, where the editor's inline styles would otherwise always win. */
  generateCss(options: { important?: boolean } = {}): string {
    const suffix = options.important ? " !important" : "";
    const blocks: string[] = [];
    for (const rule of this.rules) {
      const decls = Object.entries(rule.properties)
        .map(([k, v]) => `    ${k}: ${v}${suffix};`)
        .join("\n");
      const inner = `  ${rule.selector} {\n${decls}\n  }`;
      if (rule.containerQuery) {
        blocks.push(`@container ${rule.containerQuery} {\n${inner}\n}`);
      } else if (rule.mediaQuery) {
        blocks.push(`@media ${rule.mediaQuery} {\n${inner}\n}`);
      } else {
        blocks.push(`${rule.selector} {\n${Object.entries(rule.properties)
          .map(([k, v]) => `  ${k}: ${v}${suffix};`)
          .join("\n")}\n}`);
      }
    }
    return blocks.join("\n\n");
  }

  flush(doc: Document): void {
    let styleEl = doc.getElementById(this.sheetId) as HTMLStyleElement | null;
    const css = this.generateCss({ important: true });
    if (!css) {
      styleEl?.remove();
      return;
    }
    if (!styleEl) {
      styleEl = doc.createElement("style");
      styleEl.id = this.sheetId;
      styleEl.setAttribute("data-webmorph-ui", "true");
      (doc.head ?? doc.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = css;
  }

  clear(doc: Document): void {
    this.rules = [];
    doc.getElementById(this.sheetId)?.remove();
  }

  detectExistingBreakpoints(doc: Document): number[] {
    const found = new Set<number>();
    try {
      for (const sheet of Array.from(doc.styleSheets)) {
        let cssRules: CSSRuleList | null = null;
        try {
          cssRules = sheet.cssRules;
        } catch {
          continue;
        }
        if (!cssRules) continue;
        for (const rule of Array.from(cssRules)) {
          if (typeof CSSMediaRule !== "undefined" && rule instanceof CSSMediaRule) {
            const matches = rule.conditionText.matchAll(/(?:min|max)-width:\s*(\d+)px/gi);
            for (const m of matches) {
              if (m[1]) found.add(Number.parseInt(m[1], 10));
            }
          }
        }
      }
    } catch {
      // ignore cross-origin stylesheet errors
    }
    if (found.size === 0) {
      return [640, 768, 1024, 1280, 1536];
    }
    return Array.from(found).sort((a, b) => a - b);
  }

  auditResponsiveIssues(doc: Document, viewportWidth?: number): LayoutAnomaly[] {
    return detectLayoutAnomalies(doc, viewportWidth);
  }
}
