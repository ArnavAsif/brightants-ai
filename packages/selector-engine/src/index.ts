import type {
  ElementFingerprint,
  ElementTargetRef,
  ResolutionConfidenceLevel,
  ResolutionResult,
} from "@webmorph/shared-schema";
import { createId, stableHash } from "@webmorph/utils";

const STABLE_DATA_ATTRS = [
  "data-testid",
  "data-test",
  "data-cy",
  "data-qa",
  "data-component",
  "data-section",
  "data-block",
  "data-shopify",
  "data-elementor-id",
  "data-wf-page",
  "data-slot",
];

// Exclude dynamic/hashed CSS-in-JS or utility noise classes when scoring semantic stability
const DYNAMIC_CLASS_RE = /^(css-[a-z0-9]{5,}|sc-[a-zA-Z0-9]{5,}|_[a-zA-Z0-9]{6,}|jsx-\d+|emotion-\d+)$/;
const DYNAMIC_ID_RE = /^(:r[a-z0-9]+:|react-|ember\d+|mui-\d+|radix-|\d+)$/i;

export class ElementIdentityRegistry {
  private elToId = new WeakMap<Element, string>();
  private idToEl = new Map<string, WeakRef<Element>>();

  getOrAssignId(el: Element): string {
    const existing = this.elToId.get(el);
    if (existing) return existing;
    const id = createId("el");
    this.elToId.set(el, id);
    this.idToEl.set(id, new WeakRef(el));
    return id;
  }

  getById(editorId: string): Element | null {
    const ref = this.idToEl.get(editorId);
    if (!ref) return null;
    const el = ref.deref();
    if (!el) this.idToEl.delete(editorId);
    // A detached element keeps its id: undo may put it back
    return el?.isConnected ? el : null;
  }

  registerExplicitId(el: Element, editorId: string): void {
    this.elToId.set(el, editorId);
    this.idToEl.set(editorId, new WeakRef(el));
  }

  clear(): void {
    this.elToId = new WeakMap();
    this.idToEl.clear();
  }
}

export function isExtensionElement(el: Element | null): boolean {
  if (!el) return false;
  if (el.getAttribute("data-webmorph-ui") === "true") return true;
  if (el.closest?.('[data-webmorph-ui="true"]')) return true;
  const root = el.getRootNode?.();
  if (typeof ShadowRoot !== "undefined" && root instanceof ShadowRoot && root.host) {
    return isExtensionElement(root.host);
  }
  return false;
}

function escapeCssIdentifier(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
}

function getStableClasses(el: Element): string[] {
  const raw = Array.from(el.classList ?? []);
  return raw.filter((cls) => cls && !cls.startsWith("wm-") && !DYNAMIC_CLASS_RE.test(cls)).slice(0, 8);
}

export function buildCssSelector(el: Element, root: Document | ShadowRoot = el.ownerDocument): string {
  if (el.id && !DYNAMIC_ID_RE.test(el.id)) {
    const idSel = `#${escapeCssIdentifier(el.id)}`;
    try {
      if (root.querySelectorAll(idSel).length === 1) return idSel;
    } catch {
      // fall through
    }
  }

  for (const attr of STABLE_DATA_ATTRS) {
    const val = el.getAttribute(attr);
    if (val) {
      const sel = `${el.tagName.toLowerCase()}[${attr}="${val.replace(/"/g, '\\"')}"]`;
      try {
        if (root.querySelectorAll(sel).length === 1) return sel;
      } catch {
        // continue
      }
    }
  }

  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;

  while (current && depth < 12) {
    const tag = current.tagName.toLowerCase();
    if (tag === "html" || tag === "body") {
      parts.unshift(tag);
      break;
    }
    if (current.id && !DYNAMIC_ID_RE.test(current.id)) {
      parts.unshift(`#${escapeCssIdentifier(current.id)}`);
      break;
    }

    const stableClasses = getStableClasses(current).slice(0, 2);
    let segment = tag;
    if (stableClasses.length > 0) {
      segment += stableClasses.map((c) => `.${escapeCssIdentifier(c)}`).join("");
    }

    const parent: Element | null = current.parentElement;
    if (parent) {
      const sameTagSiblings = Array.from(parent.children).filter(
        (c) => c.tagName === current!.tagName,
      );
      if (sameTagSiblings.length > 1) {
        const idx = sameTagSiblings.indexOf(current) + 1;
        segment += `:nth-of-type(${idx})`;
      }
    }

    parts.unshift(segment);
    const candidate = parts.join(" > ");
    try {
      if (root.querySelectorAll(candidate).length === 1) return candidate;
    } catch {
      // continue building
    }
    current = parent;
    depth++;
  }

  return parts.join(" > ") || el.tagName.toLowerCase();
}

export function createElementFingerprint(
  el: Element,
  registry: ElementIdentityRegistry,
): ElementFingerprint {
  const editorId = registry.getOrAssignId(el);
  const tagName = el.tagName.toLowerCase();
  const dataAttributes: Record<string, string> = {};
  for (const attr of Array.from(el.attributes)) {
    if (attr.name.startsWith("data-") && !attr.name.startsWith("data-webmorph-")) {
      dataAttributes[attr.name] = attr.value.slice(0, 120);
    }
  }

  const domPath: ElementFingerprint["domPath"] = [];
  let cursor: Element | null = el;
  while (cursor && domPath.length < 10) {
    const p: Element | null = cursor.parentElement;
    const idx = p ? Array.from(p.children).indexOf(cursor) : 0;
    domPath.unshift({
      tag: cursor.tagName.toLowerCase(),
      index: Math.max(0, idx),
      id: cursor.id && !DYNAMIC_ID_RE.test(cursor.id) ? cursor.id : undefined,
      classes: getStableClasses(cursor).slice(0, 3),
    });
    if (cursor.tagName.toLowerCase() === "body") break;
    cursor = p;
  }

  const rawText = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  const textPreview = rawText ? rawText.slice(0, 120) : undefined;
  const textHash = rawText ? stableHash(rawText.slice(0, 240)) : undefined;

  const childSignature = Array.from(el.children)
    .slice(0, 12)
    .map((c) => c.tagName.toLowerCase())
    .join(",");
  const structuralHash = stableHash(
    `${tagName}|${el.parentElement?.tagName.toLowerCase() ?? "root"}|${el.children.length}|${childSignature}|${getStableClasses(el).join(".")}`,
  );

  const shadowHostPath: string[] = [];
  let rootNode: Node = el.getRootNode();
  while (typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot && rootNode.host) {
    shadowHostPath.unshift(buildCssSelector(rootNode.host, rootNode.host.ownerDocument));
    rootNode = rootNode.host.getRootNode();
  }

  const parent = el.parentElement;
  const siblings = parent ? Array.from(parent.children) : [];
  const siblingIndex = Math.max(0, siblings.indexOf(el));

  let geometryHint: ElementFingerprint["geometryHint"];
  try {
    const rect = el.getBoundingClientRect();
    const docW = Math.max(1, el.ownerDocument.documentElement?.scrollWidth || 1280);
    const docH = Math.max(1, el.ownerDocument.documentElement?.scrollHeight || 720);
    geometryHint = {
      xRatio: Number((rect.left / docW).toFixed(4)),
      yRatio: Number((rect.top / docH).toFixed(4)),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  } catch {
    geometryHint = undefined;
  }

  const queryRoot =
    typeof ShadowRoot !== "undefined" && el.getRootNode() instanceof ShadowRoot
      ? (el.getRootNode() as ShadowRoot)
      : el.ownerDocument;

  return {
    editorId,
    tagName,
    id: el.id && !DYNAMIC_ID_RE.test(el.id) ? el.id : undefined,
    dataAttributes,
    ariaLabel: el.getAttribute("aria-label") ?? undefined,
    role: el.getAttribute("role") ?? undefined,
    nameAttr: el.getAttribute("name") ?? undefined,
    hrefAttr: el.getAttribute("href") ?? undefined,
    classTokens: getStableClasses(el),
    cssSelector: buildCssSelector(el, queryRoot),
    domPath,
    textHash,
    textPreview,
    structuralHash,
    parentTag: parent?.tagName.toLowerCase(),
    parentSelector: parent ? buildCssSelector(parent, queryRoot) : undefined,
    siblingContext: {
      prevTag: siblings[siblingIndex - 1]?.tagName.toLowerCase(),
      nextTag: siblings[siblingIndex + 1]?.tagName.toLowerCase(),
      childCount: el.children.length,
      siblingIndex,
    },
    geometryHint,
    shadowHostPath,
  };
}

function scoreCandidate(el: Element, fp: ElementFingerprint): number {
  if (el.tagName.toLowerCase() !== fp.tagName) return 0;
  let score = 0.15;

  if (fp.id && el.id === fp.id) score += 0.45;

  const dataEntries = Object.entries(fp.dataAttributes);
  if (dataEntries.length > 0) {
    let matched = 0;
    for (const [k, v] of dataEntries) {
      if (el.getAttribute(k) === v) matched++;
    }
    score += 0.3 * (matched / dataEntries.length);
  }

  if (fp.ariaLabel && el.getAttribute("aria-label") === fp.ariaLabel) score += 0.15;
  if (fp.role && el.getAttribute("role") === fp.role) score += 0.08;
  if (fp.nameAttr && el.getAttribute("name") === fp.nameAttr) score += 0.12;
  if (fp.hrefAttr && el.getAttribute("href") === fp.hrefAttr) score += 0.12;

  if (fp.classTokens.length > 0) {
    const elClasses = new Set(getStableClasses(el));
    const overlap = fp.classTokens.filter((c) => elClasses.has(c)).length;
    score += 0.18 * (overlap / fp.classTokens.length);
  }

  if (fp.textHash) {
    const txt = (el.textContent ?? "").replace(/\s+/g, " ").trim();
    if (txt && stableHash(txt.slice(0, 240)) === fp.textHash) {
      score += 0.22;
    } else if (fp.textPreview && txt.includes(fp.textPreview.slice(0, 24))) {
      score += 0.1;
    }
  }

  if (fp.parentTag && el.parentElement?.tagName.toLowerCase() === fp.parentTag) {
    score += 0.08;
  }

  const childSignature = Array.from(el.children)
    .slice(0, 12)
    .map((c) => c.tagName.toLowerCase())
    .join(",");
  const candidateStructHash = stableHash(
    `${el.tagName.toLowerCase()}|${el.parentElement?.tagName.toLowerCase() ?? "root"}|${el.children.length}|${childSignature}|${getStableClasses(el).join(".")}`,
  );
  if (candidateStructHash === fp.structuralHash) {
    score += 0.15;
  }

  return Math.min(1, Number(score.toFixed(3)));
}

function classifyConfidence(confidence: number): ResolutionConfidenceLevel {
  if (confidence >= 0.85) return "high";
  if (confidence >= 0.72) return "medium";
  if (confidence > 0) return "low";
  return "unresolved";
}

function resolveShadowRoot(doc: Document, shadowHostPath: string[]): Document | ShadowRoot | null {
  let root: Document | ShadowRoot = doc;
  for (const hostSel of shadowHostPath) {
    const host: Element | null = root.querySelector(hostSel);
    if (!host || !host.shadowRoot) return null;
    root = host.shadowRoot;
  }
  return root;
}

export interface ResolvedElementMatch {
  element: Element | null;
  result: ResolutionResult;
}

export function resolveElementByFingerprint(
  doc: Document,
  fp: ElementFingerprint,
  registry: ElementIdentityRegistry,
  confidenceThreshold = 0.72,
): ResolvedElementMatch {
  // 1. Live registry WeakRef hit
  const direct = registry.getById(fp.editorId);
  if (direct && !isExtensionElement(direct)) {
    return {
      element: direct,
      result: {
        found: true,
        confidence: 1,
        level: "high",
        strategy: "editor-id-registry",
        requiresConfirmation: false,
        candidateCount: 1,
        matchedEditorId: fp.editorId,
        matchedSelector: fp.cssSelector,
      },
    };
  }

  const queryRoot =
    fp.shadowHostPath.length > 0 ? resolveShadowRoot(doc, fp.shadowHostPath) : doc;
  if (!queryRoot) {
    return {
      element: null,
      result: {
        found: false,
        confidence: 0,
        level: "unresolved",
        strategy: "shadow-host-missing",
        requiresConfirmation: true,
        candidateCount: 0,
        reason: "Open Shadow DOM host could not be located",
      },
    };
  }

  // 2. Stable ID hit
  if (fp.id) {
    const byId = queryRoot.querySelector(`#${escapeCssIdentifier(fp.id)}`);
    if (byId && !isExtensionElement(byId) && byId.tagName.toLowerCase() === fp.tagName) {
      registry.registerExplicitId(byId, fp.editorId);
      return {
        element: byId,
        result: {
          found: true,
          confidence: 0.96,
          level: "high",
          strategy: "stable-id",
          requiresConfirmation: false,
          candidateCount: 1,
          matchedEditorId: fp.editorId,
          matchedSelector: `#${escapeCssIdentifier(fp.id)}`,
        },
      };
    }
  }

  // 3. Direct CSS selector hit verified with fingerprint score
  try {
    const matches = Array.from(queryRoot.querySelectorAll(fp.cssSelector)).filter(
      (el) => !isExtensionElement(el),
    );
    if (matches.length === 1 && matches[0]) {
      const s = Math.max(0.78, scoreCandidate(matches[0], fp));
      registry.registerExplicitId(matches[0], fp.editorId);
      return {
        element: matches[0],
        result: {
          found: true,
          confidence: s,
          level: classifyConfidence(s),
          strategy: "css-selector-verified",
          requiresConfirmation: s < confidenceThreshold,
          candidateCount: 1,
          matchedEditorId: fp.editorId,
          matchedSelector: fp.cssSelector,
        },
      };
    }
  } catch {
    // selector syntax edge case; fall back to multi-signal scoring
  }

  // 4. Multi-signal candidate ranking across matching tag elements
  const allCandidates = Array.from(queryRoot.querySelectorAll(fp.tagName)).filter(
    (el) => !isExtensionElement(el),
  );
  let bestEl: Element | null = null;
  let bestScore = 0;
  let secondBest = 0;

  for (const cand of allCandidates) {
    const s = scoreCandidate(cand, fp);
    if (s > bestScore) {
      secondBest = bestScore;
      bestScore = s;
      bestEl = cand;
    } else if (s > secondBest) {
      secondBest = s;
    }
  }

  // Penalize ambiguity if runner-up is almost tied
  const ambiguityPenalty = bestScore - secondBest < 0.08 && secondBest > 0.5 ? 0.15 : 0;
  const finalScore = Math.max(0, Number((bestScore - ambiguityPenalty).toFixed(3)));

  if (!bestEl || finalScore < 0.4) {
    return {
      element: null,
      result: {
        found: false,
        confidence: finalScore,
        level: "unresolved",
        strategy: "multi-signal-fingerprint",
        requiresConfirmation: true,
        candidateCount: allCandidates.length,
        reason: "No candidate exceeded minimum fingerprint confidence",
      },
    };
  }

  const requiresConfirmation = finalScore < confidenceThreshold;
  if (!requiresConfirmation) {
    registry.registerExplicitId(bestEl, fp.editorId);
  }

  return {
    element: bestEl,
    result: {
      found: true,
      confidence: finalScore,
      level: classifyConfidence(finalScore),
      strategy: "multi-signal-fingerprint",
      requiresConfirmation,
      candidateCount: allCandidates.length,
      matchedEditorId: registry.getOrAssignId(bestEl),
      matchedSelector: buildCssSelector(bestEl, queryRoot),
      reason: requiresConfirmation
        ? "Confidence below auto-apply threshold; manual confirmation required"
        : undefined,
    },
  };
}

export function resolveTargetReference(
  doc: Document,
  target: ElementTargetRef,
  context: {
    selectedElement?: Element | null;
    selectedSection?: Element | null;
    registry: ElementIdentityRegistry;
  },
): ResolvedElementMatch {
  const { registry } = context;
  if (target === "selected-element") {
    const el = context.selectedElement ?? null;
    return {
      element: el,
      result: {
        found: Boolean(el && el.isConnected),
        confidence: el && el.isConnected ? 1 : 0,
        level: el && el.isConnected ? "high" : "unresolved",
        strategy: "selected-element",
        requiresConfirmation: !el,
        candidateCount: el ? 1 : 0,
        matchedEditorId: el ? registry.getOrAssignId(el) : undefined,
        matchedSelector: el ? buildCssSelector(el, doc) : undefined,
        reason: el ? undefined : "No element is currently selected",
      },
    };
  }

  if (target === "selected-section") {
    const el =
      context.selectedSection ??
      context.selectedElement?.closest("section, main, article, header, footer, aside") ??
      context.selectedElement ??
      null;
    return {
      element: el,
      result: {
        found: Boolean(el && el.isConnected),
        confidence: el && el.isConnected ? 0.95 : 0,
        level: el && el.isConnected ? "high" : "unresolved",
        strategy: "selected-section",
        requiresConfirmation: !el,
        candidateCount: el ? 1 : 0,
        matchedEditorId: el ? registry.getOrAssignId(el) : undefined,
        matchedSelector: el ? buildCssSelector(el, doc) : undefined,
        reason: el ? undefined : "No parent section found for selection",
      },
    };
  }

  if (target === "document-body") {
    const el = doc.body;
    return {
      element: el,
      result: {
        found: Boolean(el),
        confidence: el ? 1 : 0,
        level: el ? "high" : "unresolved",
        strategy: "document-body",
        requiresConfirmation: false,
        candidateCount: el ? 1 : 0,
        matchedEditorId: el ? registry.getOrAssignId(el) : undefined,
        matchedSelector: "body",
      },
    };
  }

  if (typeof target === "string") {
    const byRegistry = registry.getById(target);
    if (byRegistry && !isExtensionElement(byRegistry)) {
      return {
        element: byRegistry,
        result: {
          found: true,
          confidence: 1,
          level: "high",
          strategy: "editor-id-string",
          requiresConfirmation: false,
          candidateCount: 1,
          matchedEditorId: target,
          matchedSelector: buildCssSelector(byRegistry, doc),
        },
      };
    }
    try {
      const matches = Array.from(doc.querySelectorAll(target)).filter((el) => !isExtensionElement(el));
      if (matches.length > 0 && matches[0]) {
        const conf = matches.length === 1 ? 0.92 : 0.65;
        return {
          element: matches[0],
          result: {
            found: true,
            confidence: conf,
            level: classifyConfidence(conf),
            strategy: "css-selector-string",
            requiresConfirmation: matches.length > 1,
            candidateCount: matches.length,
            matchedEditorId: registry.getOrAssignId(matches[0]),
            matchedSelector: target,
            reason:
              matches.length > 1
                ? `Selector matched ${matches.length} elements; confirmation recommended`
                : undefined,
          },
        };
      }
    } catch {
      // invalid selector
    }
    return {
      element: null,
      result: {
        found: false,
        confidence: 0,
        level: "unresolved",
        strategy: "string-ref",
        requiresConfirmation: true,
        candidateCount: 0,
        reason: `Target "${target}" could not be resolved`,
      },
    };
  }

  if (target.fingerprint) {
    return resolveElementByFingerprint(doc, target.fingerprint, registry);
  }
  if (target.editorId) {
    const el = registry.getById(target.editorId);
    if (el && !isExtensionElement(el)) {
      return {
        element: el,
        result: {
          found: true,
          confidence: 1,
          level: "high",
          strategy: "editor-id-object",
          requiresConfirmation: false,
          candidateCount: 1,
          matchedEditorId: target.editorId,
          matchedSelector: buildCssSelector(el, doc),
        },
      };
    }
  }
  if (target.selector) {
    return resolveTargetReference(doc, target.selector, context);
  }

  return {
    element: null,
    result: {
      found: false,
      confidence: 0,
      level: "unresolved",
      strategy: "empty-target",
      requiresConfirmation: true,
      candidateCount: 0,
      reason: "Target reference contained no resolvable identifier",
    },
  };
}
