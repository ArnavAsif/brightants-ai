import { h } from "./dom.js";

let tag: HTMLElement | null = null;

/** A small label that follows the mouse and says what a click will do. `text` returns null where it should not show. */
export function pointerTag(area: HTMLElement | Document, text: (el: Element) => string | null): () => void {
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
  if (!tag) {
    tag = h("div", { class: "pointer-tag", "aria-hidden": "true" });
    document.body.append(tag);
  }
  const el = tag;
  const move = (event: Event): void => {
    const { clientX, clientY, target } = event as PointerEvent;
    const label = target instanceof Element ? text(target) : null;
    el.toggleAttribute("data-on", label !== null);
    if (label) el.textContent = label;
    el.style.transform = `translate(${clientX + 14}px, ${clientY + 18}px)`;
  };
  const leave = (): void => el.removeAttribute("data-on");
  area.addEventListener("pointermove", move);
  area.addEventListener("pointerleave", leave);
  return () => {
    area.removeEventListener("pointermove", move);
    area.removeEventListener("pointerleave", leave);
    leave();
  };
}
