import type { DesignSystemProfile } from "@webmorph/shared-schema";
import { isExtensionElement } from "@webmorph/selector-engine";
import { StyleEngine } from "@webmorph/style-engine";
import { ResponsiveEngine } from "@webmorph/responsive-engine";
import { normalizeColorToHex, parseColor } from "@webmorph/utils";

function increment(map: Map<string, number>, key: string | null | undefined, weight = 1): void {
  if (!key) return;
  const k = key.trim();
  if (!k || k === "none" || k === "normal" || k === "0px" || k === "auto") return;
  map.set(k, (map.get(k) ?? 0) + weight);
}

function topEntries(map: Map<string, number>, limit = 8): Array<{ value: string; count: number }> {
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }));
}

function isNeutralHex(hex: string): boolean {
  const c = parseColor(hex);
  if (!c) return true;
  const max = Math.max(c.r, c.g, c.b);
  const min = Math.min(c.r, c.g, c.b);
  return max - min < 22;
}

export class DesignSystemEngine {
  private cache = new Map<string, DesignSystemProfile>();
  private styleEngine = new StyleEngine();
  private responsiveEngine = new ResponsiveEngine();

  extract(doc: Document, options: { forceRefresh?: boolean; maxSample?: number } = {}): DesignSystemProfile {
    const url = doc.location?.href ?? "about:blank";
    if (!options.forceRefresh) {
      const cached = this.cache.get(url);
      if (cached && Date.now() - cached.extractedAt < 30_000) return cached;
    }

    const win = doc.defaultView;
    const elements = Array.from(doc.body?.querySelectorAll("*") ?? [])
      .filter((el) => !isExtensionElement(el))
      .slice(0, options.maxSample ?? 500);

    const accentColors = new Map<string, number>();
    const bgColors = new Map<string, number>();
    const textColors = new Map<string, number>();
    const borderColors = new Map<string, number>();
    const fontFamilies = new Map<string, number>();
    const fontWeights = new Set<string>();
    const spacingValues = new Map<string, number>();
    const containerWidths = new Map<string, number>();
    const borderRadii = new Map<string, number>();
    const shadows = new Map<string, number>();
    const gridPatterns = new Set<string>();
    const animationPatterns = new Set<string>();
    const buttonStyles: DesignSystemProfile["buttonStyles"] = [];
    const cardStyles: DesignSystemProfile["cardStyles"] = [];
    const headingScale: DesignSystemProfile["typography"]["headingScale"] = {};

    let svgCount = 0;
    let svgSizeTotal = 0;
    const strokeWidths = new Map<string, number>();

    for (const el of elements) {
      const tag = el.tagName.toLowerCase();
      const cs = win?.getComputedStyle(el);
      if (!cs) continue;

      const textHex = normalizeColorToHex(cs.color);
      const bgHex = normalizeColorToHex(cs.backgroundColor);
      const borderHex = normalizeColorToHex(cs.borderTopColor);

      if (textHex) increment(textColors, textHex);
      if (bgHex) {
        increment(bgColors, bgHex);
        if (!isNeutralHex(bgHex)) {
          const weight = tag === "button" || tag === "a" ? 4 : 1;
          increment(accentColors, bgHex, weight);
        }
      }
      if (borderHex && cs.borderTopWidth && cs.borderTopWidth !== "0px") {
        increment(borderColors, borderHex);
      }

      if (cs.fontFamily) increment(fontFamilies, cs.fontFamily);
      if (cs.fontWeight) fontWeights.add(cs.fontWeight);

      increment(spacingValues, cs.paddingTop);
      increment(spacingValues, cs.gap);
      increment(spacingValues, cs.marginBottom);

      if (cs.maxWidth && cs.maxWidth !== "none" && cs.maxWidth.endsWith("px")) {
        increment(containerWidths, cs.maxWidth);
      }
      if (cs.borderRadius && cs.borderRadius !== "0px") {
        increment(borderRadii, cs.borderRadius);
      }
      if (cs.boxShadow && cs.boxShadow !== "none") {
        increment(shadows, cs.boxShadow);
      }
      if (cs.display.includes("grid") && cs.gridTemplateColumns && cs.gridTemplateColumns !== "none") {
        gridPatterns.add(cs.gridTemplateColumns);
      }
      if (cs.transition && cs.transition !== "all 0s ease 0s" && cs.transition !== "none") {
        animationPatterns.add(cs.transition.slice(0, 80));
      }

      if (/^h[1-6]$/.test(tag) && !headingScale[tag]) {
        headingScale[tag] = {
          fontSize: cs.fontSize || "24px",
          fontWeight: cs.fontWeight || "700",
          lineHeight: cs.lineHeight || "1.2",
          fontFamily: cs.fontFamily || "system-ui",
        };
      }

      if (
        (tag === "button" || (tag === "a" && cs.backgroundColor && bgHex && !isNeutralHex(bgHex))) &&
        buttonStyles.length < 4
      ) {
        buttonStyles.push({
          backgroundColor: bgHex ?? cs.backgroundColor,
          color: textHex ?? cs.color,
          borderRadius: cs.borderRadius || "6px",
          padding: cs.padding || "10px 16px",
          border: cs.border || "none",
          fontWeight: cs.fontWeight || "600",
          fontSize: cs.fontSize || "14px",
        });
      }

      if (
        (tag === "article" || el.className.toString().toLowerCase().includes("card")) &&
        cardStyles.length < 4
      ) {
        cardStyles.push({
          backgroundColor: bgHex ?? "#ffffff",
          borderRadius: cs.borderRadius || "8px",
          border: cs.border || "1px solid #e2e8f0",
          boxShadow: cs.boxShadow || "none",
          padding: cs.padding || "16px",
        });
      }

      if (tag === "svg") {
        svgCount++;
        const w = Number.parseFloat(el.getAttribute("width") ?? cs.width ?? "16");
        if (!Number.isNaN(w) && w > 0 && w <= 96) svgSizeTotal += w;
        const sw = el.getAttribute("stroke-width");
        if (sw) increment(strokeWidths, sw);
      }
    }

    const bodyCs = doc.body ? win?.getComputedStyle(doc.body) : null;
    const rankedAccents = topEntries(accentColors, 6).map((x) => x.value);
    const rankedBgs = topEntries(bgColors, 6).map((x) => x.value);
    const rankedText = topEntries(textColors, 6).map((x) => x.value);
    const rankedBorders = topEntries(borderColors, 4).map((x) => x.value);

    const profile: DesignSystemProfile = {
      url,
      extractedAt: Date.now(),
      colors: {
        primary: rankedAccents.slice(0, 2),
        secondary: rankedAccents.slice(2, 4),
        accent: rankedAccents.slice(4, 6),
        backgrounds: rankedBgs,
        text: rankedText,
        borders: rankedBorders,
      },
      typography: {
        fontFamilies: topEntries(fontFamilies, 5),
        headingScale,
        bodyFont: {
          fontFamily: bodyCs?.fontFamily || topEntries(fontFamilies, 1)[0]?.value || "system-ui, sans-serif",
          fontSize: bodyCs?.fontSize || "16px",
          fontWeight: bodyCs?.fontWeight || "400",
          lineHeight: bodyCs?.lineHeight || "1.5",
          color: normalizeColorToHex(bodyCs?.color ?? "") ?? rankedText[0] ?? "#0f172a",
        },
        fontWeights: Array.from(fontWeights).slice(0, 8),
      },
      spacingScale: topEntries(spacingValues, 8).map((x) => x.value),
      containerWidths: topEntries(containerWidths, 4).map((x) => x.value),
      borderRadii: topEntries(borderRadii, 6),
      shadows: topEntries(shadows, 5),
      buttonStyles,
      cardStyles,
      gridPatterns: Array.from(gridPatterns).slice(0, 6),
      breakpoints: this.responsiveEngine.detectExistingBreakpoints(doc),
      cssVariables: this.styleEngine.extractCssVariables(doc),
      animationPatterns: Array.from(animationPatterns).slice(0, 6),
      iconStyle: {
        usesInlineSvg: svgCount > 0,
        averageSizePx: svgCount > 0 ? Math.round(svgSizeTotal / svgCount) : undefined,
        dominantStrokeWidth: topEntries(strokeWidths, 1)[0]?.value,
      },
    };

    this.cache.set(url, profile);
    return profile;
  }

  invalidate(url?: string): void {
    if (url) this.cache.delete(url);
    else this.cache.clear();
  }
}
