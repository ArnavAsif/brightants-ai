import { validateCssDeclaration } from "@webmorph/security-engine";
import { camelToKebab } from "@webmorph/utils";

export interface OriginalStyleSnapshot {
  inlineValues: Record<string, { value: string; priority: string }>;
  computedValues: Record<string, string>;
}

type InlineValues = Record<string, { value: string; priority: string }>;

function readInlineStyles(style: CSSStyleDeclaration): InlineValues {
  const out: InlineValues = {};
  for (let i = 0; i < style.length; i++) {
    const prop = style.item(i);
    out[prop] = { value: style.getPropertyValue(prop), priority: style.getPropertyPriority(prop) };
  }
  return out;
}

export class StyleEngine {
  private originals = new WeakMap<Element, OriginalStyleSnapshot>();
  private managedSheetId = "webmorph-ai-managed-styles";
  private rules = new Map<string, Map<string, string>>();

  snapshotOriginal(el: Element, properties: string[]): OriginalStyleSnapshot {
    let snap = this.originals.get(el);
    if (!snap) {
      snap = { inlineValues: {}, computedValues: {} };
      this.originals.set(el, snap);
    }
    const win = el.ownerDocument.defaultView;
    const computed = win?.getComputedStyle(el);
    const style = (el as HTMLElement).style;

    for (const rawProp of properties) {
      const prop = camelToKebab(rawProp);
      if (!(prop in snap.inlineValues)) {
        snap.inlineValues[prop] = {
          value: style ? style.getPropertyValue(prop) : "",
          priority: style ? style.getPropertyPriority(prop) : "",
        };
      }
      if (!(prop in snap.computedValues) && computed) {
        snap.computedValues[prop] = computed.getPropertyValue(prop).trim();
      }
    }
    return snap;
  }

  getOriginalValue(el: Element, property: string): { inline: string; computed: string } {
    const prop = camelToKebab(property);
    const snap = this.originals.get(el);
    const win = el.ownerDocument.defaultView;
    return {
      inline: snap?.inlineValues[prop]?.value ?? "",
      computed: snap?.computedValues[prop] ?? win?.getComputedStyle(el).getPropertyValue(prop).trim() ?? "",
    };
  }

  applyStyles(
    el: Element,
    properties: Record<string, string>,
    options: { important?: boolean } = {},
  ): {
    applied: Record<string, string>;
    previous: Record<string, { value: string; priority: string }>;
    errors: string[];
  } {
    const applied: Record<string, string> = {};
    const previous: Record<string, { value: string; priority: string }> = {};
    const errors: string[] = [];

    if (!(el instanceof HTMLElement || el instanceof SVGElement)) {
      return { applied, previous, errors: ["Element does not support inline CSS styling"] };
    }

    const propNames = Object.keys(properties).map(camelToKebab);
    this.snapshotOriginal(el, propNames);
    const before = readInlineStyles(el.style);

    for (const [rawProp, rawVal] of Object.entries(properties)) {
      const prop = camelToKebab(rawProp.trim());
      const val = rawVal.trim();
      const validation = validateCssDeclaration(prop, val);
      if (!validation.valid) {
        errors.push(validation.reason ?? `Invalid CSS property ${prop}`);
        continue;
      }

      // The browser ignores unsupported values silently; report them instead of claiming success
      if (val && typeof CSS !== "undefined" && CSS.supports?.(prop, val) === false) {
        errors.push(`Browser does not support "${prop}: ${val}"`);
        continue;
      }

      previous[prop] = {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      };

      // Avoid !important unless explicitly requested
      el.style.setProperty(prop, val, options.important ? "important" : "");
      // Keep the browser's own serialization (#fff -> rgb(...)) so later integrity checks compare equal
      applied[prop] = el.style.getPropertyValue(prop) || val;
    }

    if (!options.important) this.overrideImportantStylesheetRules(el, applied);

    // A shorthand also replaces inline longhands; record them so undo brings them back
    const after = readInlineStyles(el.style);
    for (const [prop, prev] of Object.entries(before)) {
      if (!(prop in previous) && after[prop]?.value !== prev.value) previous[prop] = prev;
    }

    return { applied, previous, errors };
  }

  /** Escalates to !important only when a site rule marked !important is hiding the edit. */
  private overrideImportantStylesheetRules(
    el: HTMLElement | SVGElement,
    applied: Record<string, string>,
  ): void {
    const computed = el.ownerDocument.defaultView?.getComputedStyle(el);
    const props = Object.keys(applied);
    if (!computed || props.length === 0) return;
    const read = () => props.map((p) => computed.getPropertyValue(p)).join("|");
    const write = (priority: string) => {
      for (const p of props) el.style.setProperty(p, applied[p]!, priority);
    };
    const normal = read();
    write("important");
    if (read() === normal) write("");
  }

  removeStyles(
    el: Element,
    properties: string[],
  ): { previous: Record<string, { value: string; priority: string }> } {
    const previous: Record<string, { value: string; priority: string }> = {};
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) return { previous };

    for (const rawProp of properties) {
      const prop = camelToKebab(rawProp.trim());
      previous[prop] = {
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop),
      };
      el.style.removeProperty(prop);
    }
    return { previous };
  }

  restoreStyles(
    el: Element,
    previous: Record<string, { value: string; priority: string }>,
  ): void {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) return;
    for (const [prop, prev] of Object.entries(previous)) {
      if (!prev.value) {
        el.style.removeProperty(prop);
      } else {
        el.style.setProperty(prop, prev.value, prev.priority);
      }
    }
  }

  resetProperty(el: Element, property: string): void {
    if (!(el instanceof HTMLElement || el instanceof SVGElement)) return;
    const prop = camelToKebab(property);
    const snap = this.originals.get(el);
    const orig = snap?.inlineValues[prop];
    if (!orig || !orig.value) {
      el.style.removeProperty(prop);
    } else {
      el.style.setProperty(prop, orig.value, orig.priority);
    }
  }

  resetElement(el: Element): void {
    const snap = this.originals.get(el);
    if (!snap) return;
    this.restoreStyles(el, snap.inlineValues);
  }

  upsertScopedRule(doc: Document, selector: string, properties: Record<string, string>): string[] {
    const errors: string[] = [];
    let map = this.rules.get(selector);
    if (!map) {
      map = new Map();
      this.rules.set(selector, map);
    }
    for (const [rawProp, rawVal] of Object.entries(properties)) {
      const prop = camelToKebab(rawProp);
      const check = validateCssDeclaration(prop, rawVal);
      if (!check.valid) {
        errors.push(check.reason ?? `Invalid CSS ${prop}`);
        continue;
      }
      map.set(prop, rawVal.trim());
    }
    this.flushManagedStylesheet(doc);
    return errors;
  }

  flushManagedStylesheet(doc: Document): void {
    let styleEl = doc.getElementById(this.managedSheetId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = doc.createElement("style");
      styleEl.id = this.managedSheetId;
      styleEl.setAttribute("data-webmorph-ui", "true");
      (doc.head ?? doc.documentElement).appendChild(styleEl);
    }
    const lines: string[] = [];
    for (const [selector, props] of this.rules.entries()) {
      const decls = Array.from(props.entries())
        .map(([k, v]) => `  ${k}: ${v};`)
        .join("\n");
      lines.push(`${selector} {\n${decls}\n}`);
    }
    styleEl.textContent = lines.join("\n\n");
  }

  clearManagedStylesheet(doc: Document): void {
    this.rules.clear();
    doc.getElementById(this.managedSheetId)?.remove();
  }

  extractCssVariables(doc: Document): Record<string, string> {
    const vars: Record<string, string> = {};
    const rootStyle = doc.defaultView?.getComputedStyle(doc.documentElement);
    if (!rootStyle) return vars;
    try {
      for (const sheet of Array.from(doc.styleSheets)) {
        let cssRules: CSSRuleList | null = null;
        try {
          cssRules = sheet.cssRules;
        } catch {
          continue; // cross-origin stylesheet
        }
        if (!cssRules) continue;
        for (const rule of Array.from(cssRules)) {
          if (rule instanceof CSSStyleRule && (rule.selectorText === ":root" || rule.selectorText === "html")) {
            for (let i = 0; i < rule.style.length; i++) {
              const prop = rule.style.item(i);
              if (prop.startsWith("--")) {
                vars[prop] = rootStyle.getPropertyValue(prop).trim() || rule.style.getPropertyValue(prop).trim();
              }
            }
          }
        }
      }
    } catch {
      // ignore stylesheet access limitations
    }
    return vars;
  }
}
