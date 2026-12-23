import { h } from "./dom.js";
import { FIXED, holds, PARTS, type DesignNode } from "./nodes.js";
import { safeStyles } from "./styles.js";

/** Draws a design node with real elements. Only checked styles and plain text get in. */
export function drawNode(node: DesignNode, decorate: (el: HTMLElement, node: DesignNode) => void = () => {}): HTMLElement {
  const { tag } = PARTS[node.type];
  // A button is an <a> in the export, but must not navigate here. An image needs a wrapper to hold its grip
  const el = h(tag === "a" ? "span" : (tag as "div"), { class: `node node-${node.type}` });
  if (el instanceof HTMLImageElement) {
    el.src = "/lamp.svg";
    el.alt = "A table lamp";
    el.draggable = false;
  } else if (holds(node)) {
    el.classList.add("node-container");
    el.append(...(node.children ?? []).map((child) => drawNode(child, decorate)));
  } else if (node.text !== undefined) {
    el.textContent = node.text;
  }
  for (const [prop, value] of Object.entries({ ...FIXED[node.type], ...safeStyles(node.styles) })) el.style.setProperty(prop, value);
  decorate(el, node);
  return el;
}
