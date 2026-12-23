import type {
  ContextScope,
  DesignSystemProfile,
  ElementInspection,
  PatchTransaction,
  PrivacySettings,
} from "@webmorph/shared-schema";
import {
  detectPromptInjectionSignals,
  fenceUntrustedContent,
  isSensitiveInputElement,
  redactSensitiveText,
} from "@webmorph/security-engine";
import { detectFrameworks, inspectElement } from "@webmorph/dom-engine";
import { ElementIdentityRegistry, isExtensionElement } from "@webmorph/selector-engine";
import { DesignSystemEngine } from "@webmorph/design-system-engine";

/** One element the AI can address directly through `ref`. */
export interface OutlineNode {
  ref: string;
  name: string;
  depth: number;
  /** "WIDTHxHEIGHT@LEFT,TOP" in viewport pixels. */
  box: string;
  text?: string;
  css: Record<string, string>;
}

export interface CollectedAIContext {
  scope: ContextScope;
  url: string;
  viewport: { width: number; height: number };
  selectedElement?: ElementInspection;
  selectedElements?: ElementInspection[];
  /** Containers around the scope root, nearest first (for judging background and layout). */
  ancestors: OutlineNode[];
  elementOutline: OutlineNode[];
  sanitizedHtmlFenced: string;
  siblingSummary: Array<{ tag: string; selector: string; textPreview: string }>;
  designSystem: DesignSystemProfile;
  frameworks: Array<{ name: string; confidence: number }>;
  recentHistorySummaries: string[];
  estimatedTokens: number;
  tokenBudget: number;
  truncated: boolean;
  promptInjectionSignals: string[];
  redactionsApplied: boolean;
}

export function estimateTokenCount(text: string): number {
  return Math.ceil(text.length / 4);
}

const MAX_OUTLINE_NODES = 80;
const INHERITED_STYLES = ["color", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-align"];
const OWN_STYLES = [
  "display",
  "position",
  "flex-direction",
  "justify-content",
  "align-items",
  "grid-template-columns",
  "gap",
  "padding",
  "margin",
  "max-width",
  "background-color",
  "background-image",
  "border",
  "border-radius",
  "box-shadow",
];
const DEFAULT_STYLE_RE = /^(none|normal|auto|static|block|inline|row|0px|0px none .*|rgba\(0, 0, 0, 0\)|transparent)$/;

function describeElement(
  el: Element,
  depth: number,
  registry: ElementIdentityRegistry,
  options: { root: boolean; redactEmailsAndPhones: boolean },
): OutlineNode {
  const win = el.ownerDocument.defaultView;
  const cs = win?.getComputedStyle(el);
  const parentCs = !options.root && el.parentElement ? win?.getComputedStyle(el.parentElement) : null;
  const css: Record<string, string> = {};
  for (const prop of OWN_STYLES) {
    const val = cs?.getPropertyValue(prop).trim();
    if (val && !DEFAULT_STYLE_RE.test(val)) css[prop] = val.slice(0, 160);
  }
  for (const prop of INHERITED_STYLES) {
    const val = cs?.getPropertyValue(prop).trim();
    if (val && val !== parentCs?.getPropertyValue(prop).trim()) css[prop] = val.slice(0, 160);
  }
  const ownText = /^(input|textarea|select)$/i.test(el.tagName)
    ? ""
    : Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
  const text = redactSensitiveText(ownText, {
    redactEmailsAndPhones: options.redactEmailsAndPhones,
  }).slice(0, 80);
  const rect = el.getBoundingClientRect();
  const classes = Array.from(el.classList).slice(0, 2);
  return {
    ref: registry.getOrAssignId(el),
    name: [el.tagName.toLowerCase(), ...classes].join("."),
    depth,
    box: `${Math.round(rect.width)}x${Math.round(rect.height)}@${Math.round(rect.left)},${Math.round(rect.top)}`,
    ...(text ? { text } : {}),
    css,
  };
}

/** An uploaded image lives in `src` as a data URL of several hundred KB; the model never needs it. */
function inspectForAI(el: Element, registry: ElementIdentityRegistry): ElementInspection {
  const info = inspectElement(el, registry);
  const shorten = (values: Record<string, string>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.slice(0, 500)]));
  return {
    ...info,
    attributes: shorten(info.attributes),
    computedStyles: shorten(info.computedStyles),
    inlineStyles: shorten(info.inlineStyles),
  };
}

function buildOutline(root: Element, registry: ElementIdentityRegistry, redactEmailsAndPhones: boolean): OutlineNode[] {
  const nodes: OutlineNode[] = [];
  const win = root.ownerDocument.defaultView;
  const visit = (el: Element, depth: number): void => {
    if (nodes.length >= MAX_OUTLINE_NODES || isExtensionElement(el)) return;
    if (/^(script|style|noscript|template|link|meta)$/i.test(el.tagName)) return;
    if (win?.getComputedStyle(el).display === "none") return;
    nodes.push(describeElement(el, depth, registry, { root: depth === 0, redactEmailsAndPhones }));
    if (el.tagName.toLowerCase() === "svg") return;
    for (const child of Array.from(el.children)) visit(child, depth + 1);
  };
  visit(root, 0);
  return nodes;
}

/** Query strings and fragments carry search words, session ids and reset tokens, never design. */
const withoutQuery = (url: string): string => (url.startsWith("#") ? url : url.replace(/[?#].*$/s, ""));
/** A picture often needs its query to load, so only signed or private ones lose it. */
const withoutSecretQuery = (url: string): string =>
  /[?&#][^=&]*(sig|token|key|auth|secret|session|credential|expires|policy)/i.test(url) ? withoutQuery(url) : url;

function serializeRedactedSubtree(
  el: Element,
  privacy: PrivacySettings,
  maxChars: number,
): { html: string; truncated: boolean; redacted: boolean } {
  const clone = el.cloneNode(true) as Element;
  let redacted = false;

  // Remove extension UI nodes and scripts/styles
  for (const node of Array.from(clone.querySelectorAll('[data-webmorph-ui="true"], script, style, noscript'))) {
    node.remove();
  }

  // Vector paths, embedded images and srcsets burn the budget without telling the model anything
  for (const svg of Array.from(clone.querySelectorAll("svg"))) svg.replaceChildren();
  for (const node of Array.from(clone.querySelectorAll("[srcset], [src^='data:']"))) {
    node.removeAttribute("srcset");
    if (node.getAttribute("src")?.startsWith("data:")) node.removeAttribute("src");
  }

  // Redact sensitive inputs & form values
  for (const input of Array.from(clone.querySelectorAll("input, textarea, select"))) {
    const htmlInput = input as HTMLInputElement;
    if (
      isSensitiveInputElement({
        tagName: htmlInput.tagName,
        type: htmlInput.type,
        name: htmlInput.name,
        id: htmlInput.id,
        autocomplete: htmlInput.getAttribute("autocomplete") ?? undefined,
      })
    ) {
      htmlInput.setAttribute("value", "[REDACTED]");
      htmlInput.textContent = "";
      redacted = true;
    } else if (htmlInput.value) {
      htmlInput.setAttribute("value", "[USER_INPUT_REDACTED]");
      redacted = true;
    }
  }

  // Strip HTML comments (common vector for prompt injection)
  const walker = el.ownerDocument.createTreeWalker(clone, 128 /* NodeFilter.SHOW_COMMENT */);
  const comments: Node[] = [];
  let c = walker.nextNode();
  while (c) {
    comments.push(c);
    c = walker.nextNode();
  }
  for (const comment of comments) comment.parentNode?.removeChild(comment);

  for (const node of [clone, ...Array.from(clone.querySelectorAll("[style*='data:']"))]) {
    const style = node.getAttribute("style");
    if (style?.includes("data:")) node.setAttribute("style", style.replace(/url\((["']?)data:[^)]*\)/g, "url(embedded-image)"));
  }

  for (const node of [clone, ...Array.from(clone.querySelectorAll("[href], [src], [action], [formaction], [poster]"))]) {
    for (const name of ["href", "src", "action", "formaction", "poster"]) {
      const value = node.getAttribute(name);
      if (value) node.setAttribute(name, name === "src" || name === "poster" ? withoutSecretQuery(value) : withoutQuery(value));
    }
  }

  let html = clone.outerHTML.replace(/\s{2,}/g, " ").trim();
  const afterRedact = redactSensitiveText(html, {
    redactEmailsAndPhones: privacy.redactEmailsAndPhones,
  });
  if (afterRedact !== html) redacted = true;
  html = afterRedact;

  let truncated = false;
  if (html.length > maxChars) {
    html = `${html.slice(0, maxChars)}…<!-- truncated for token budget -->`;
    truncated = true;
  }

  return { html, truncated, redacted };
}

export class ContextEngine {
  private designSystemEngine = new DesignSystemEngine();

  collect(options: {
    doc: Document;
    registry: ElementIdentityRegistry;
    scope: ContextScope;
    selectedElement?: Element | null;
    selectedElements?: Element[];
    recentTransactions?: PatchTransaction[];
    privacy?: Partial<PrivacySettings>;
  }): CollectedAIContext {
    const privacy: PrivacySettings = {
      localOnlyMode: false,
      allowScreenshotSharing: false,
      redactEmailsAndPhones: true,
      maxContextTokens: 4000,
      ...options.privacy,
    };

    const { doc, registry, scope } = options;
    const win = doc.defaultView;
    const viewport = {
      width: win?.innerWidth ?? 1280,
      height: win?.innerHeight ?? 720,
    };

    const designSystem = this.designSystemEngine.extract(doc);
    const frameworks = detectFrameworks(doc).map((f) => ({
      name: f.name,
      confidence: f.confidence,
    }));

    const selectedEl = options.selectedElement && !isExtensionElement(options.selectedElement)
      ? options.selectedElement
      : null;

    const selectedInspection = selectedEl ? inspectForAI(selectedEl, registry) : undefined;
    const selectedInspections = options.selectedElements
      ?.filter((e) => !isExtensionElement(e))
      .slice(0, 8)
      .map((e) => inspectForAI(e, registry));

    let scopeRoot: Element = doc.body ?? doc.documentElement;
    if (scope === "selected-element" && selectedEl) {
      scopeRoot = selectedEl;
    } else if (scope === "current-section" && selectedEl) {
      scopeRoot = selectedEl.closest("section, main, article, header, footer, aside") ?? selectedEl;
    }

    // Reserve roughly 55% of token budget for HTML snapshot
    const maxHtmlChars = Math.max(800, Math.floor(privacy.maxContextTokens * 4 * 0.55));
    const serialized = serializeRedactedSubtree(scopeRoot, privacy, maxHtmlChars);
    const injectionSignals = detectPromptInjectionSignals(serialized.html);
    const fencedHtml = fenceUntrustedContent(`DOM:${scope}`, serialized.html);

    const elementOutline = buildOutline(scopeRoot, registry, privacy.redactEmailsAndPhones);
    const ancestors: OutlineNode[] = [];
    for (let a = scopeRoot.parentElement; a && ancestors.length < 3; a = a.parentElement) {
      const { text: _text, ...node } = describeElement(a, 0, registry, {
        root: true,
        redactEmailsAndPhones: privacy.redactEmailsAndPhones,
      });
      ancestors.push(node);
    }

    const siblingSummary: CollectedAIContext["siblingSummary"] = [];
    if (selectedEl?.parentElement) {
      for (const sib of Array.from(selectedEl.parentElement.children).slice(0, 8)) {
        if (sib === selectedEl || isExtensionElement(sib)) continue;
        siblingSummary.push({
          tag: sib.tagName.toLowerCase(),
          selector: sib.id ? `#${sib.id}` : sib.tagName.toLowerCase(),
          textPreview: redactSensitiveText((sib.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60)),
        });
      }
    }

    const recentHistorySummaries = (options.recentTransactions ?? [])
      .slice(-6)
      .map((tx) => `${tx.label} (${tx.operations.length} op${tx.operations.length === 1 ? "" : "s"})`);

    const approxPayload = JSON.stringify({
      fencedHtml,
      elementOutline,
      selectedInspection: selectedInspection
        ? {
            selector: selectedInspection.selector,
            computedStyles: selectedInspection.computedStyles,
            layoutContext: selectedInspection.layoutContext,
          }
        : undefined,
      colors: designSystem.colors,
      typography: designSystem.typography.bodyFont,
      recentHistorySummaries,
    });

    return {
      scope,
      url: redactSensitiveText(withoutQuery(doc.location?.href ?? "")),
      viewport,
      selectedElement: selectedInspection,
      selectedElements: selectedInspections,
      ancestors,
      elementOutline,
      sanitizedHtmlFenced: fencedHtml,
      siblingSummary,
      designSystem,
      frameworks,
      recentHistorySummaries,
      estimatedTokens: estimateTokenCount(approxPayload),
      tokenBudget: privacy.maxContextTokens,
      truncated: serialized.truncated,
      promptInjectionSignals: injectionSignals,
      redactionsApplied: serialized.redacted,
    };
  }
}
