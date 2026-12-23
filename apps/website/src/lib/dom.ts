type Props = Record<string, string | number | boolean | EventListener | undefined>;

/** Builds an element. `on...` props are listeners, `class` and `aria-*` are attributes. Text is never parsed as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (typeof value === "function") el.addEventListener(name.slice(2).toLowerCase(), value);
    else el.setAttribute(name, value === true ? "" : String(value));
  }
  el.append(...children);
  return el;
}

export function $<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing ${selector}`);
  return el;
}

export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] => [
  ...root.querySelectorAll<T>(selector),
];

export const mount = (name: string): HTMLElement => $(`[data-mount="${name}"]`);

const SVG = "http://www.w3.org/2000/svg";
export function icon(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "i");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG, "use");
  use.setAttribute("href", `/icons.svg#${name}`);
  svg.append(use);
  return svg;
}

export function iconButton(name: string, label: string, onClick: () => void): HTMLButtonElement {
  return h("button", { class: "btn btn-icon", type: "button", "aria-label": label, title: label, onclick: onClick }, icon(name));
}

export function textButton(name: string, label: string, onClick: () => void): HTMLButtonElement {
  return h("button", { class: "btn", type: "button", onclick: onClick }, icon(name), h("span", {}, label));
}

/** A row of buttons where one is pressed. Returns a function that moves the pressed state. */
export function choices(
  root: HTMLElement,
  items: readonly string[],
  onPick: (index: number) => void,
  className = "btn",
): (index: number) => void {
  const buttons = items.map((item, index) =>
    h("button", { class: className, type: "button", "aria-pressed": "false", onclick: () => onPick(index) }, item),
  );
  root.append(...(root.tagName === "UL" ? buttons.map((button) => h("li", {}, button)) : buttons));
  return (picked) => buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(index === picked)));
}

export async function copyText(text: string, button: HTMLButtonElement): Promise<void> {
  const label = button.querySelector("span") ?? [...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
  let message = "Copied";
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    message = "Copy blocked by the browser";
  }
  if (!label || button.dataset["busy"]) return;
  const before = label.textContent;
  button.dataset["busy"] = "1";
  label.textContent = message;
  setTimeout(() => {
    label.textContent = before;
    delete button.dataset["busy"];
  }, 1600);
}

export function download(name: string, text: string, type = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Follows a pointer from press to release, with capture, so it works for mouse, pen and touch. */
export function drag(handle: HTMLElement, start: (event: PointerEvent) => (dx: number, dy: number) => void): void {
  handle.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const move = start(event);
    const onMove = (next: PointerEvent): void => move(next.clientX - event.clientX, next.clientY - event.clientY);
    const stop = (): void => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
    };
    handle.setPointerCapture(event.pointerId);
    handle.focus({ preventScroll: true });
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  });
}

/** Arrow keys for something that otherwise needs a drag. */
export function arrows(handle: HTMLElement, step: (direction: 1 | -1) => void): void {
  handle.addEventListener("keydown", (event) => {
    const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key] as 1 | -1 | undefined;
    if (!direction) return;
    event.preventDefault();
    step(direction);
  });
}

export const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Calls back whenever an element enters or leaves the viewport, so work can stop while nobody sees it. */
export function whileVisible(el: Element, onChange: (visible: boolean) => void): void {
  new IntersectionObserver((entries) => onChange(entries.at(-1)?.isIntersecting ?? false)).observe(el);
}
