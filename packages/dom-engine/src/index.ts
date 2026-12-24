import type {
  BoundingBox,
  CapabilityKind,
  CapabilityReport,
  ElementInspection,
} from "@webmorph/shared-schema";
import {
  buildCssSelector,
  createElementFingerprint,
  ElementIdentityRegistry,
  isExtensionElement,
} from "@webmorph/selector-engine";
import { contrastRatio } from "@webmorph/utils";

export interface LayerTreeNode {
  editorId: string;
  tagName: string;
  label: string;
  selector: string;
  childCount: number;
  hasChildren: boolean;
  hidden: boolean;
  locked: boolean;
  capability: CapabilityKind;
  children: LayerTreeNode[];
}

const RESTRICTED_URL_PREFIXES = [
  "chrome://",
  "chrome-extension://",
  "edge://",
  "about:",
  "devtools://",
  "view-source:",
  "https://chromewebstore.google.com",
  "https://chrome.google.com/webstore",
];

export function isRestrictedUrl(url: string): { restricted: boolean; reason?: string } {
  const lower = url.toLowerCase();
  for (const prefix of RESTRICTED_URL_PREFIXES) {
    if (lower.startsWith(prefix)) {
      return {
        restricted: true,
        reason: `Browser restricts extension DOM access on ${prefix} pages`,
      };
    }
  }
  return { restricted: false };
}

export function detectElementCapability(el: Element): CapabilityKind {
  const tag = el.tagName.toLowerCase();
  if (tag === "canvas") {
    try {
      const ctxAttr = el.getAttribute("data-engine") ?? el.getAttribute("data-webgl");
      if (ctxAttr) return "webgl";
    } catch {
      // ignore
    }
    return "canvas";
  }
  if (el instanceof SVGElement || tag === "svg") {
    return "svg";
  }
  if (tag === "iframe") {
    try {
      const frame = el as HTMLIFrameElement;
      if (frame.contentDocument) return "same-origin-iframe";
      return "cross-origin-iframe";
    } catch {
      return "cross-origin-iframe";
    }
  }
  const root = el.getRootNode();
  if (typeof ShadowRoot !== "undefined" && root instanceof ShadowRoot) {
    return root.mode === "open" ? "open-shadow-dom" : "closed-shadow-dom";
  }
  return "standard-dom";
}

export function detectFrameworks(doc: Document): CapabilityReport["detectedFrameworks"] {
  const results: CapabilityReport["detectedFrameworks"] = [];
  const win = doc.defaultView as Record<string, unknown> | null;
  const html = doc.documentElement?.outerHTML.slice(0, 6000) ?? "";

  const pushIf = (name: string, signals: string[]) => {
    if (signals.length > 0) {
      results.push({
        name,
        confidence: Math.min(0.95, Number((0.45 + signals.length * 0.2).toFixed(2))),
        signals,
      });
    }
  };

  // Next.js
  const nextSignals: string[] = [];
  if (doc.getElementById("__next") || doc.getElementById("__NEXT_DATA__")) nextSignals.push("__next root");
  if (doc.querySelector('script[src*="/_next/"]')) nextSignals.push("/_next/ assets");
  pushIf("Next.js", nextSignals);

  // React
  const reactSignals: string[] = [];
  if (doc.querySelector("[data-reactroot]")) reactSignals.push("data-reactroot");
  if (win && "__REACT_DEVTOOLS_GLOBAL_HOOK__" in win) reactSignals.push("React DevTools hook");
  const rootEl = doc.getElementById("root") ?? doc.getElementById("__next");
  if (rootEl && Object.keys(rootEl).some((k) => k.startsWith("__react"))) {
    reactSignals.push("__react fiber key");
  }
  pushIf("React", reactSignals);

  // Vue / Nuxt
  const vueSignals: string[] = [];
  if (doc.querySelector("[data-v-app]") || /data-v-[a-f0-9]{6,}/.test(html)) vueSignals.push("data-v-* scoped attrs");
  if (win && "__VUE__" in win) vueSignals.push("__VUE__ global");
  pushIf("Vue", vueSignals);

  const nuxtSignals: string[] = [];
  if (doc.getElementById("__nuxt") || (win && "__NUXT__" in win)) nuxtSignals.push("__nuxt root");
  pushIf("Nuxt", nuxtSignals);

  // Angular
  const ngSignals: string[] = [];
  if (doc.querySelector("[ng-version]") || doc.querySelector("[_ngcontent]")) ngSignals.push("ng-version/_ngcontent");
  pushIf("Angular", ngSignals);

  // Svelte
  const svelteSignals: string[] = [];
  if (/svelte-[a-z0-9]+/.test(html)) svelteSignals.push("svelte-* class");
  pushIf("Svelte", svelteSignals);

  // Shopify
  const shopifySignals: string[] = [];
  if (doc.querySelector(".shopify-section, [data-shopify]") || (win && "Shopify" in win)) {
    shopifySignals.push("Shopify sections/global");
  }
  pushIf("Shopify", shopifySignals);

  // WordPress / WooCommerce
  const wpSignals: string[] = [];
  if (doc.querySelector('link[href*="wp-content"], script[src*="wp-includes"]') || doc.body?.className.includes("wp-")) {
    wpSignals.push("wp-content/wp-includes");
  }
  pushIf("WordPress", wpSignals);

  if (doc.querySelector(".woocommerce, .wc-block-grid")) {
    pushIf("WooCommerce", ["woocommerce classes"]);
  }

  // Webflow
  if (doc.documentElement?.hasAttribute("data-wf-site") || doc.querySelector(".w-nav, .w-container")) {
    pushIf("Webflow", ["data-wf-site / w-* classes"]);
  }

  // Wix
  if (doc.querySelector('[id^="comp-"], meta[name="generator"][content*="Wix"]')) {
    pushIf("Wix", ["Wix generator / comp-* IDs"]);
  }

  // Tailwind CSS hint
  if (doc.querySelector('[class*="flex "], [class*="grid-cols-"], [class*="px-"], [class*="text-"]')) {
    pushIf("Tailwind CSS", ["utility class tokens"]);
  }

  return results;
}

export function generateCapabilityReport(doc: Document, url?: string): CapabilityReport {
  const pageUrl = url ?? doc.location?.href ?? "about:blank";
  const restricted = isRestrictedUrl(pageUrl);
  const supported: CapabilityKind[] = ["standard-dom", "svg"];
  const limited: CapabilityReport["limited"] = [];

  if (restricted.restricted) {
    return {
      url: pageUrl,
      isRestrictedPage: true,
      restrictedReason: restricted.reason,
      supported: [],
      limited: [
        {
          kind: "restricted-page",
          count: 1,
          limitation: restricted.reason ?? "Restricted page",
        },
      ],
      detectedFrameworks: [],
    };
  }

  let openShadows = 0;
  let sameOriginIframes = 0;
  let crossOriginIframes = 0;
  let canvases = 0;

  for (const el of Array.from(doc.querySelectorAll("*"))) {
    if (isExtensionElement(el)) continue;
    if (el.shadowRoot) openShadows++;
    const tag = el.tagName.toLowerCase();
    if (tag === "canvas") canvases++;
    if (tag === "iframe") {
      try {
        const frame = el as HTMLIFrameElement;
        if (frame.contentDocument) sameOriginIframes++;
        else crossOriginIframes++;
      } catch {
        crossOriginIframes++;
      }
    }
  }

  if (openShadows > 0) supported.push("open-shadow-dom");
  if (sameOriginIframes > 0) supported.push("same-origin-iframe");
  if (crossOriginIframes > 0) {
    limited.push({
      kind: "cross-origin-iframe",
      count: crossOriginIframes,
      limitation:
        "Cross-origin iframes are isolated by browser same-origin policy; only container-level editing is supported.",
    });
  }
  if (canvases > 0) {
    limited.push({
      kind: "canvas",
      count: canvases,
      limitation:
        "Canvas/WebGL internal rendered objects are not DOM nodes; container dimensions, borders, and positioning are editable.",
    });
  }

  return {
    url: pageUrl,
    isRestrictedPage: false,
    supported,
    limited,
    detectedFrameworks: detectFrameworks(doc),
  };
}

export function getElementBoundingBox(el: Element): BoundingBox {
  const rect = el.getBoundingClientRect();
  return {
    x: Number(rect.x.toFixed(2)),
    y: Number(rect.y.toFixed(2)),
    width: Number(rect.width.toFixed(2)),
    height: Number(rect.height.toFixed(2)),
    top: Number(rect.top.toFixed(2)),
    left: Number(rect.left.toFixed(2)),
    right: Number(rect.right.toFixed(2)),
    bottom: Number(rect.bottom.toFixed(2)),
  };
}

const KEY_COMPUTED_PROPERTIES = [
  "display",
  "position",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "width",
  "height",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "box-sizing",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "flex-direction",
  "flex-wrap",
  "justify-content",
  "align-items",
  "align-self",
  "gap",
  "grid-template-columns",
  "grid-template-rows",
  "overflow",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "text-align",
  "text-decoration",
  "text-transform",
  "color",
  "background-color",
  "background-image",
  "border",
  "border-radius",
  "box-shadow",
  "text-shadow",
  "opacity",
  "filter",
  "backdrop-filter",
  "transform",
  "transform-origin",
  "transition",
  "animation",
];

/** Elements that are there to hold text; any other one counts as a container unless it has text of its own. */
const TEXT_TAGS = new Set(
  "h1 h2 h3 h4 h5 h6 p a button span li label td th dt dd strong em b i u s small mark q cite time code pre blockquote address figcaption caption summary legend option".split(" "),
);
/** What is inside these is not text on the page. */
const NOT_TEXT_TAGS = new Set(
  "svg script style noscript template select textarea iframe video audio canvas object".split(" "),
);
/** An element with more pieces than this is a part of the page, not a text. */
const MAX_TEXTS = 6;

function readTexts(el: Element, registry: ElementIdentityRegistry): ElementInspection["texts"] {
  const tag = el.tagName.toLowerCase();
  const isText = (node: Node) => node.nodeType === 3 && Boolean((node.textContent ?? "").trim());
  if (NOT_TEXT_TAGS.has(tag) || !(TEXT_TAGS.has(tag) || Array.from(el.childNodes).some(isText))) return [];

  const texts: ElementInspection["texts"] = [];
  const walk = (parent: Element) => {
    let index = 0;
    for (const node of Array.from(parent.childNodes)) {
      if (texts.length > MAX_TEXTS) return;
      if (isText(node)) {
        const text = (node.textContent ?? "").trim();
        texts.push({
          editorId: registry.getOrAssignId(parent),
          index: index++,
          text: parent.closest("pre") ? text : text.replace(/\s+/g, " "),
        });
      } else if (node.nodeType === 1) {
        const child = node as Element;
        if (!NOT_TEXT_TAGS.has(child.tagName.toLowerCase()) && !isExtensionElement(child)) walk(child);
      }
    }
  };
  walk(el);
  if (texts.length > MAX_TEXTS) return [];
  if (texts.length === 0 && el.children.length === 0) {
    return [{ editorId: registry.getOrAssignId(el), index: 0, text: "" }];
  }
  return texts;
}

export function inspectElement(
  el: Element,
  registry: ElementIdentityRegistry,
  customLabels?: Map<string, string>,
): ElementInspection {
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  const editorId = registry.getOrAssignId(el);
  const tagName = el.tagName.toLowerCase();
  const computed = win?.getComputedStyle(el);
  const parentComputed = el.parentElement ? win?.getComputedStyle(el.parentElement) : null;

  const computedStyles: Record<string, string> = {};
  if (computed) {
    for (const prop of KEY_COMPUTED_PROPERTIES) {
      const val = computed.getPropertyValue(prop);
      if (val) computedStyles[prop] = val.trim();
    }
  }

  const inlineStyles: Record<string, string> = {};
  if (el instanceof HTMLElement || el instanceof SVGElement) {
    const style = el.style;
    for (let i = 0; i < style.length; i++) {
      const prop = style.item(i);
      if (prop) inlineStyles[prop] = style.getPropertyValue(prop);
    }
  }

  const attributes: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    if (!attr.name.startsWith("data-webmorph-")) {
      attributes[attr.name] = attr.value;
    }
  }

  const parentDisplay = parentComputed?.getPropertyValue("display") || "block";
  const parentPosition = parentComputed?.getPropertyValue("position") || "static";
  const display = computedStyles["display"] ?? "block";
  const position = computedStyles["position"] ?? "static";
  const isFlexChild = parentDisplay.includes("flex");
  const isGridChild = parentDisplay.includes("grid");

  let canReorderSafely = Boolean(el.parentElement && el.parentElement.children.length > 1);
  let reorderLimitation: string | undefined;
  if (tagName === "html" || tagName === "body" || tagName === "head") {
    canReorderSafely = false;
    reorderLimitation = "Root document elements cannot be reordered.";
  } else if (position === "fixed") {
    reorderLimitation =
      "Element is position: fixed; DOM reordering will not change viewport coordinates without adjusting inset values.";
  }

  // Accessibility inspection
  const role = el.getAttribute("role") ?? undefined;
  const ariaLabel = el.getAttribute("aria-label") ?? undefined;
  const alt = el.getAttribute("alt") ?? undefined;
  const tabIndexAttr = el.getAttribute("tabindex");
  const tabIndex = tabIndexAttr !== null ? Number.parseInt(tabIndexAttr, 10) : null;
  const interactiveTags = new Set(["a", "button", "input", "select", "textarea", "summary"]);
  const focusable = interactiveTags.has(tagName) || (tabIndex !== null && tabIndex >= 0);
  const accessibleName =
    ariaLabel ||
    alt ||
    (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80) ||
    undefined;

  const a11yWarnings: string[] = [];
  if (tagName === "img" && !alt) {
    a11yWarnings.push("Image is missing descriptive alt text.");
  }
  if ((tagName === "button" || tagName === "a") && !accessibleName) {
    a11yWarnings.push(`Interactive <${tagName}> has no accessible text or aria-label.`);
  }
  const fg = computedStyles["color"];
  const bg = computedStyles["background-color"];
  if (fg && bg) {
    const ratio = contrastRatio(fg, bg);
    if (ratio !== null && ratio < 4.5 && (el.textContent ?? "").trim().length > 0) {
      a11yWarnings.push(`Low text contrast ratio (${ratio}:1 < 4.5:1 WCAG AA).`);
    }
  }

  // Breadcrumbs
  const breadcrumbs: ElementInspection["breadcrumbs"] = [];
  let curr: Element | null = el;
  while (curr && breadcrumbs.length < 10) {
    if (!isExtensionElement(curr)) {
      const cid = registry.getOrAssignId(curr);
      breadcrumbs.unshift({
        editorId: cid,
        tagName: curr.tagName.toLowerCase(),
        label: customLabels?.get(cid) ?? deriveElementLabel(curr),
        selector: buildCssSelector(curr, doc),
      });
    }
    if (curr.tagName.toLowerCase() === "body") break;
    curr = curr.parentElement;
  }

  const hasNestedMarkup = el.children.length > 0;
  const fingerprint = createElementFingerprint(el, registry);

  return {
    editorId,
    tagName,
    label: customLabels?.get(editorId) ?? deriveElementLabel(el),
    selector: fingerprint.cssSelector,
    fingerprint,
    boundingBox: getElementBoundingBox(el),
    computedStyles,
    inlineStyles,
    attributes,
    textContent: (el.textContent ?? "").trim(),
    texts: readTexts(el, registry),
    hasNestedMarkup,
    childCount: el.children.length,
    capability: detectElementCapability(el),
    layoutContext: {
      display,
      position,
      parentDisplay,
      parentPosition,
      isFlexChild,
      isGridChild,
      canReorderSafely,
      reorderLimitation,
    },
    accessibility: {
      role,
      ariaLabel,
      accessibleName,
      tabIndex: Number.isNaN(tabIndex) ? null : tabIndex,
      focusable,
      alt,
      warnings: a11yWarnings,
    },
    breadcrumbs,
  };
}

export function deriveElementLabel(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (el.id) return `${tag}#${el.id}`;
  const aria = el.getAttribute("aria-label");
  if (aria) return `${tag} "${aria.slice(0, 24)}"`;
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (text && el.children.length <= 2) {
    return `${tag} "${text.slice(0, 24)}${text.length > 24 ? "…" : ""}"`;
  }
  const firstClass = Array.from(el.classList).find((c) => !c.startsWith("wm-"));
  if (firstClass) return `${tag}.${firstClass}`;
  return tag;
}

export function buildLayerTree(
  root: Element,
  registry: ElementIdentityRegistry,
  options: {
    maxDepth?: number;
    maxNodes?: number;
    customLabels?: Map<string, string>;
    lockedIds?: Set<string>;
  } = {},
): LayerTreeNode {
  const maxDepth = options.maxDepth ?? 6;
  const maxNodes = options.maxNodes ?? 800;
  let visited = 0;

  const visit = (el: Element, depth: number, parentSel: string, sameTagIdx: number): LayerTreeNode => {
    visited++;
    const editorId = registry.getOrAssignId(el);
    const tag = el.tagName.toLowerCase();
    const fastSelector = el.id
      ? `#${el.id}`
      : el.getAttribute("data-testid")
        ? `${tag}[data-testid="${el.getAttribute("data-testid")}"]`
        : parentSel
          ? `${parentSel} > ${tag}:nth-of-type(${sameTagIdx})`
          : tag;
    const children: LayerTreeNode[] = [];
    const rawChildren = Array.from(el.children).filter(
      (c) => !isExtensionElement(c) && !["script", "style", "noscript", "template"].includes(c.tagName.toLowerCase()),
    );

    // Include open shadow root children if present
    const shadowChildren = el.shadowRoot
      ? Array.from(el.shadowRoot.children).filter((c) => !isExtensionElement(c))
      : [];
    const combinedChildren = [...rawChildren, ...shadowChildren];

    if (depth < maxDepth && visited < maxNodes) {
      const tagCounts = new Map<string, number>();
      for (const child of combinedChildren) {
        if (visited >= maxNodes) break;
        const ctag = child.tagName.toLowerCase();
        const nextIdx = (tagCounts.get(ctag) ?? 0) + 1;
        tagCounts.set(ctag, nextIdx);
        children.push(visit(child, depth + 1, fastSelector, nextIdx));
      }
    }

    const hidden =
      el instanceof HTMLElement
        ? el.style.display === "none" || el.hidden || el.getAttribute("aria-hidden") === "true"
        : false;

    return {
      editorId,
      tagName: tag,
      label: options.customLabels?.get(editorId) ?? deriveElementLabel(el),
      selector: fastSelector,
      childCount: combinedChildren.length,
      hasChildren: combinedChildren.length > 0,
      hidden,
      locked: options.lockedIds?.has(editorId) ?? false,
      capability: detectElementCapability(el),
      children,
    };
  };

  return visit(root, 0, "", 1);
}

export function pickDeepestElementAtPoint(doc: Document, clientX: number, clientY: number): Element | null {
  let el: Element | null = doc.elementFromPoint(clientX, clientY);
  if (!el || isExtensionElement(el)) return null;

  // Traverse into open shadow roots
  let safety = 0;
  while (el?.shadowRoot && safety < 10) {
    const inner: Element | null = el.shadowRoot.elementFromPoint(clientX, clientY);
    if (!inner || inner === el || isExtensionElement(inner)) break;
    el = inner;
    safety++;
  }
  return el;
}

export function navigateRelativeElement(
  el: Element,
  direction: "parent" | "child" | "prev-sibling" | "next-sibling",
): Element | null {
  switch (direction) {
    case "parent": {
      const parent = el.parentElement;
      if (parent && parent.tagName.toLowerCase() !== "html" && !isExtensionElement(parent)) {
        return parent;
      }
      const root = el.getRootNode();
      if (typeof ShadowRoot !== "undefined" && root instanceof ShadowRoot && root.host && !isExtensionElement(root.host)) {
        return root.host;
      }
      return null;
    }
    case "child": {
      const children = Array.from(el.children).filter(
        (c) => !isExtensionElement(c) && !["script", "style"].includes(c.tagName.toLowerCase()),
      );
      return children[0] ?? null;
    }
    case "prev-sibling": {
      let prev = el.previousElementSibling;
      while (prev && isExtensionElement(prev)) prev = prev.previousElementSibling;
      return prev;
    }
    case "next-sibling": {
      let next = el.nextElementSibling;
      while (next && isExtensionElement(next)) next = next.nextElementSibling;
      return next;
    }
  }
}
