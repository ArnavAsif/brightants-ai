import type { BoundingBox } from "@webmorph/shared-schema";
import { buildCssSelector, isExtensionElement } from "@webmorph/selector-engine";

export interface LayoutStrategyRecommendation {
  mode: "reorder-siblings" | "margin-offset" | "translate-offset" | "inset-positioned" | "unsupported";
  preservesResponsiveLayout: boolean;
  explanation: string;
  alternative?: string;
}

export interface AlignmentGuide {
  orientation: "vertical" | "horizontal";
  position: number;
  snappedEdge: "start" | "center" | "end";
}

export interface SnapResult {
  x: number;
  y: number;
  guides: AlignmentGuide[];
}

export interface LayoutAnomaly {
  type: "horizontal-overflow" | "overlap" | "clipped-text" | "small-touch-target" | "oversized-image";
  selector: string;
  message: string;
}

export function analyzeDragStrategy(el: Element): LayoutStrategyRecommendation {
  const win = el.ownerDocument.defaultView;
  const style = win?.getComputedStyle(el);
  const parent = el.parentElement;
  const parentStyle = parent ? win?.getComputedStyle(parent) : null;

  const position = style?.position ?? "static";
  const parentDisplay = parentStyle?.display ?? "block";

  if (position === "absolute" || position === "fixed" || position === "sticky") {
    return {
      mode: "inset-positioned",
      preservesResponsiveLayout: true,
      explanation: `Element uses position: ${position}; dragging updates inset (top/left) directly.`,
    };
  }

  if (parentDisplay.includes("flex") || parentDisplay.includes("grid")) {
    return {
      mode: "reorder-siblings",
      preservesResponsiveLayout: true,
      explanation: `Element is inside a ${parentDisplay} container. Reorder within its container to preserve responsive layout instead of converting to absolute positioning.`,
      alternative: "Use gap, margin, align-self, or grid-column/row properties for fine placement.",
    };
  }

  if (parent && parent.children.length > 1) {
    return {
      mode: "reorder-siblings",
      preservesResponsiveLayout: true,
      explanation: "Element is in normal document flow; drag to reorder among siblings or adjust spacing.",
      alternative: "Use margin or transform: translate() for visual nudging without breaking flow.",
    };
  }

  return {
    mode: "margin-offset",
    preservesResponsiveLayout: true,
    explanation: "Single flow child; adjust margin or padding to reposition safely.",
  };
}

export function computeResizeStyles(
  originalBox: BoundingBox,
  deltaX: number,
  deltaY: number,
  options: { lockAspectRatio?: boolean; minWidth?: number; minHeight?: number; gridSize?: number } = {},
): { width: string; height: string } {
  const minW = options.minWidth ?? 16;
  const minH = options.minHeight ?? 16;
  const grid = options.gridSize ?? 1;

  let nextW = Math.max(minW, originalBox.width + deltaX);
  let nextH = Math.max(minH, originalBox.height + deltaY);

  if (options.lockAspectRatio && originalBox.width > 0 && originalBox.height > 0) {
    const ratio = originalBox.width / originalBox.height;
    if (Math.abs(deltaX) >= Math.abs(deltaY)) {
      nextH = Math.max(minH, nextW / ratio);
    } else {
      nextW = Math.max(minW, nextH * ratio);
    }
  }

  if (grid > 1) {
    nextW = Math.round(nextW / grid) * grid;
    nextH = Math.round(nextH / grid) * grid;
  }

  return {
    width: `${Math.round(nextW)}px`,
    height: `${Math.round(nextH)}px`,
  };
}

export function computeSnapAndGuides(
  movingBox: BoundingBox,
  referenceBoxes: BoundingBox[],
  options: { snapThreshold?: number; gridSize?: number } = {},
): SnapResult {
  const threshold = options.snapThreshold ?? 6;
  const grid = options.gridSize ?? 0;
  let x = movingBox.left;
  let y = movingBox.top;
  const guides: AlignmentGuide[] = [];

  if (grid > 1) {
    x = Math.round(x / grid) * grid;
    y = Math.round(y / grid) * grid;
  }

  const movingCenterX = movingBox.left + movingBox.width / 2;
  const movingCenterY = movingBox.top + movingBox.height / 2;

  for (const ref of referenceBoxes) {
    const refCenterX = ref.left + ref.width / 2;
    const refCenterY = ref.top + ref.height / 2;

    if (Math.abs(movingBox.left - ref.left) <= threshold) {
      x = ref.left;
      guides.push({ orientation: "vertical", position: ref.left, snappedEdge: "start" });
    } else if (Math.abs(movingCenterX - refCenterX) <= threshold) {
      x = refCenterX - movingBox.width / 2;
      guides.push({ orientation: "vertical", position: refCenterX, snappedEdge: "center" });
    } else if (Math.abs(movingBox.right - ref.right) <= threshold) {
      x = ref.right - movingBox.width;
      guides.push({ orientation: "vertical", position: ref.right, snappedEdge: "end" });
    }

    if (Math.abs(movingBox.top - ref.top) <= threshold) {
      y = ref.top;
      guides.push({ orientation: "horizontal", position: ref.top, snappedEdge: "start" });
    } else if (Math.abs(movingCenterY - refCenterY) <= threshold) {
      y = refCenterY - movingBox.height / 2;
      guides.push({ orientation: "horizontal", position: refCenterY, snappedEdge: "center" });
    } else if (Math.abs(movingBox.bottom - ref.bottom) <= threshold) {
      y = ref.bottom - movingBox.height;
      guides.push({ orientation: "horizontal", position: ref.bottom, snappedEdge: "end" });
    }
  }

  return { x, y, guides };
}

export function computeEqualDistributionStyles(
  elements: Element[],
  axis: "horizontal" | "vertical",
  gapPx: number,
): { parentStyles: Record<string, string>; valid: boolean; reason?: string } {
  if (elements.length < 2) {
    return { parentStyles: {}, valid: false, reason: "Select at least two sibling elements to distribute." };
  }
  const firstParent = elements[0]?.parentElement;
  if (!firstParent || !elements.every((el) => el.parentElement === firstParent)) {
    return {
      parentStyles: {},
      valid: false,
      reason: "Equal spacing distribution requires elements to share the same parent container.",
    };
  }
  return {
    valid: true,
    parentStyles: {
      display: "flex",
      "flex-direction": axis === "horizontal" ? "row" : "column",
      gap: `${Math.max(0, Math.round(gapPx))}px`,
      "justify-content": "space-between",
    },
  };
}

export function validateHtmlNesting(parentTag: string, childTag: string): {
  valid: boolean;
  reason?: string;
} {
  const p = parentTag.toLowerCase();
  const c = childTag.toLowerCase();

  const voidTags = new Set(["img", "input", "hr", "br", "meta", "link", "source", "track", "wbr"]);
  if (voidTags.has(p)) {
    return { valid: false, reason: `Void element <${p}> cannot contain child elements.` };
  }
  if (p === "a" && (c === "a" || c === "button")) {
    return { valid: false, reason: `Interactive <${c}> cannot be nested inside <a>.` };
  }
  if (p === "button" && (c === "button" || c === "a" || c === "input" || c === "select")) {
    return { valid: false, reason: `Interactive <${c}> cannot be nested inside <button>.` };
  }
  if (p === "p" && ["div", "section", "article", "header", "footer", "ul", "ol", "table", "p"].includes(c)) {
    return { valid: false, reason: `Block element <${c}> cannot be nested inside <p>.` };
  }
  if ((p === "ul" || p === "ol") && c !== "li" && c !== "template") {
    return { valid: false, reason: `Only <li> elements should be direct children of <${p}>.` };
  }
  return { valid: true };
}

export function detectLayoutAnomalies(doc: Document, viewportWidth?: number): LayoutAnomaly[] {
  const anomalies: LayoutAnomaly[] = [];
  const win = doc.defaultView;
  const vw = viewportWidth ?? win?.innerWidth ?? doc.documentElement.clientWidth ?? 1280;

  if (doc.documentElement.scrollWidth > vw + 2) {
    anomalies.push({
      type: "horizontal-overflow",
      selector: "html",
      message: `Document scrollWidth (${doc.documentElement.scrollWidth}px) exceeds viewport (${vw}px).`,
    });
  }

  const overflowing = new Set<Element>();
  /** Children of a reported element, and content inside a scroller or clipped box, are not separate problems. */
  const isExplainedByAncestor = (el: Element): boolean => {
    for (let a = el.parentElement; a && a !== doc.body; a = a.parentElement) {
      if (overflowing.has(a)) return true;
      const overflowX = win?.getComputedStyle(a).overflowX;
      if (overflowX && overflowX !== "visible") return true;
    }
    return false;
  };

  const interactiveSelector = "a, button, input, select, textarea";
  const all = Array.from(doc.body?.querySelectorAll("*") ?? []).filter((el) => !isExtensionElement(el));

  for (const el of all.slice(0, 400)) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;

    const tag = el.tagName.toLowerCase();
    const idSel = buildCssSelector(el);

    if (rect.right > vw + 4 && rect.width > 0 && !isExplainedByAncestor(el)) {
      overflowing.add(el);
      anomalies.push({
        type: "horizontal-overflow",
        selector: idSel,
        message: `<${tag}> extends ${Math.round(rect.right - vw)}px past the right viewport edge.`,
      });
    }

    if (tag === "img" && el.parentElement) {
      const pRect = el.parentElement.getBoundingClientRect();
      if (pRect.width > 0 && rect.width > pRect.width + 4) {
        anomalies.push({
          type: "oversized-image",
          selector: idSel,
          message: `Image width (${Math.round(rect.width)}px) exceeds parent container (${Math.round(pRect.width)}px).`,
        });
      }
    }

    if (el.matches?.(interactiveSelector) && vw <= 480) {
      if ((rect.width > 0 && rect.width < 40) || (rect.height > 0 && rect.height < 40)) {
        anomalies.push({
          type: "small-touch-target",
          selector: idSel,
          message: `Interactive <${tag}> is ${Math.round(rect.width)}x${Math.round(rect.height)}px (recommended >= 44x44px on mobile).`,
        });
      }
    }
  }

  return anomalies;
}
