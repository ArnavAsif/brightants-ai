import { rgbToHex } from "./color.js";
import { arrows, clamp, drag, h, icon, iconButton } from "./dom.js";
import { buildFields, FIELDS, type Field, type FieldSet } from "./fields.js";
import { History } from "./history.js";
import { FONTS, safeStyles, toCss, type Styles } from "./styles.js";

export type Kind = "text" | "button" | "box" | "art";
export interface Target {
  id: string;
  label: string;
  selector: string;
  kind: Kind;
  el: HTMLElement;
}
export interface Edit {
  styles: Styles;
  text?: string;
}
export type Edits = Record<string, Edit>;

const KIND_FIELDS: Record<Kind, readonly Field[]> = {
  text: [FIELDS.text, FIELDS.font, FIELDS.size, FIELDS.weight, FIELDS.tracking, FIELDS.leading, FIELDS.align, FIELDS.color, FIELDS.background],
  button: [FIELDS.text, FIELDS.background, FIELDS.color, FIELDS.size, FIELDS.weight, FIELDS.radius, FIELDS.padY, FIELDS.padX],
  box: [FIELDS.background, FIELDS.color, FIELDS.padY, FIELDS.padX, FIELDS.radius],
  art: [
    { type: "color", prop: "--lamp", label: "Shade color" },
    { type: "range", prop: "--glow", label: "Light", min: 0, max: 0.8, step: 0.02 },
  ],
};

/**
 * Selecting and changing a fixed list of elements: frames, a small toolbar, the panel fields and the history.
 * The hero, the AI demo and "Edit this website" all run on it. Only listed elements can change, and only through
 * the checked properties in styles.ts.
 */
export class Surface {
  readonly history: History<Edits>;
  selected: Target | null = null;
  private readonly originals = new Map<string, Node[]>();
  private readonly retexted = new Set<string>();
  private readonly frame: HTMLElement;
  private readonly hoverFrame: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly barColor: HTMLInputElement;
  private fieldSet: FieldSet | null = null;
  private tracking = 0;

  constructor(
    private readonly host: HTMLElement,
    readonly targets: readonly Target[],
    private readonly onChange: () => void = () => {},
    private readonly onSelect: () => void = () => {},
  ) {
    for (const target of targets) this.originals.set(target.id, [...target.el.childNodes].map((node) => node.cloneNode(true)));
    this.history = new History<Edits>({}, (edits) => {
      this.render(edits);
      this.fieldSet?.sync();
      this.follow();
      this.onChange();
    });

    const handle = h("button", { class: "frame-handle", type: "button", "aria-label": "Resize the selected element" });
    this.frame = h("div", { class: "frame", hidden: true }, h("b"), handle);
    this.hoverFrame = h("div", { class: "frame frame-hover", hidden: true }, h("b"));
    drag(handle, () => {
      const prop = this.selected?.kind === "text" ? "font-size" : "padding-block";
      const from = parseFloat(this.read(prop)) || 0;
      return (dx, dy) => this.write(prop, `${Math.round(clamp(from + (dx + dy) / 6, prop === "font-size" ? 10 : 0, 180))}px`);
    });
    arrows(handle, (direction) => this.nudge(direction));

    this.barColor = h("input", { type: "color", "aria-label": "Color", title: "Color" });
    this.barColor.addEventListener("input", () => this.write(this.colorProp(), this.barColor.value));
    this.bar = h(
      "div",
      { class: "float-bar", role: "toolbar", "aria-label": "Quick edits", hidden: true },
      h("button", { class: "btn btn-icon", type: "button", "data-text": true, "aria-label": "Edit text in place", title: "Edit text in place", onclick: () => this.editText() }, icon("pencil")),
      iconButton("minus", "Smaller", () => this.nudge(-1)),
      iconButton("plus", "Larger", () => this.nudge(1)),
      this.barColor,
      iconButton("rotate-ccw", "Reset this element", () => this.resetSelected()),
    );
    host.append(this.hoverFrame, this.frame, this.bar);
    new ResizeObserver(() => this.place()).observe(host);
  }

  byElement(el: Element | null, attribute: string): Target | null {
    const found = el?.closest(`[${attribute}]`);
    return this.targets.find((target) => target.el === found) ?? null;
  }

  select(target: Target | null): void {
    if (target === this.selected) return;
    this.stopText();
    this.selected = target;
    this.fieldSet = null;
    this.hover(null);
    this.place();
    this.onSelect();
  }

  hover(target: Target | null): void {
    this.position(this.hoverFrame, target === this.selected ? null : target);
  }

  /** Fields for the selected element. The surface keeps them in step with undo, presets and drags. */
  fields(): HTMLElement {
    if (!this.selected) return h("p", { class: "fine" }, "Nothing selected.");
    this.fieldSet = buildFields(KIND_FIELDS[this.selected.kind], (prop) => this.read(prop), (prop, value) => this.write(prop, value));
    return this.fieldSet.el;
  }

  /** The list of elements as a menu: the way to select without a pointer. */
  picker(): HTMLSelectElement {
    const select = h(
      "select",
      { "aria-label": "Element", class: "btn" },
      h("option", { value: "" }, "Choose an element"),
      ...this.targets.map(({ id, label }) => h("option", { value: id }, label)),
    );
    select.value = this.selected?.id ?? "";
    select.addEventListener("change", () => {
      const target = this.targets.find(({ id }) => id === select.value) ?? null;
      this.select(target);
      if (target) target.el.scrollIntoView({ block: "nearest" });
    });
    return select;
  }

  read(prop: string): string {
    if (!this.selected) return "";
    const { el, id } = this.selected;
    if (prop === "text") return this.history.state[id]?.text ?? el.textContent.replace(/\s+/g, " ").trim();
    const own = this.history.state[id]?.styles[prop];
    if (own) return own;
    const style = getComputedStyle(el);
    const value = style.getPropertyValue(prop).trim();
    if (prop === "font-family") return Object.entries(FONTS).find(([name]) => value.includes(name))?.[1] ?? FONTS["Mono"]!;
    if (prop === "line-height") return value === "normal" ? "1.2" : (parseFloat(value) / parseFloat(style.fontSize)).toFixed(2);
    if (prop === "text-align") return value === "start" ? "left" : value;
    if (value.startsWith("rgb")) return rgbToHex(value) ?? "#ffffff";
    return value;
  }

  write(prop: string, value: string): void {
    if (!this.selected) return;
    const { id } = this.selected;
    const now = this.history.state[id] ?? { styles: {} };
    const next = prop === "text" ? { ...now, text: value } : { ...now, styles: { ...now.styles, [prop]: value } };
    this.history.set({ ...this.history.state, [id]: next }, `${id}/${prop}`);
  }

  resetSelected(): void {
    if (!this.selected || !this.history.state[this.selected.id]) return;
    const { [this.selected.id]: _gone, ...rest } = this.history.state;
    this.history.set(rest);
  }

  resetAll(): void {
    if (Object.keys(this.history.state).length > 0) this.history.set({});
  }

  css(): string {
    const changed = this.targets.filter(({ id }) => this.history.state[id]);
    const texts = changed
      .filter(({ id }) => this.history.state[id]?.text !== undefined)
      .map(({ id, selector }) => `/* ${selector} text: "${this.history.state[id]?.text?.replaceAll("*/", "* /")}" */`);
    const rules = toCss(Object.fromEntries(changed.map(({ id, selector }) => [selector, safeStyles(this.history.state[id]?.styles ?? {})])));
    return [...texts, rules].filter(Boolean).join("\n");
  }

  editText(): void {
    const target = this.selected;
    if (!target || (target.kind !== "text" && target.kind !== "button")) return;
    const { el } = target;
    el.setAttribute("contenteditable", "plaintext-only");
    if (!el.isContentEditable) el.setAttribute("contenteditable", "true");
    el.focus();
    getSelection()?.selectAllChildren(el);
    const onInput = (): void => this.write("text", el.textContent);
    const onKey = (event: KeyboardEvent): void => {
      event.stopPropagation();
      if (event.key === "Enter" || event.key === "Escape") {
        event.preventDefault();
        el.blur();
      }
    };
    el.addEventListener("input", onInput);
    el.addEventListener("keydown", onKey);
    el.addEventListener(
      "blur",
      () => {
        el.removeEventListener("input", onInput);
        el.removeEventListener("keydown", onKey);
        el.removeAttribute("contenteditable");
      },
      { once: true },
    );
  }

  /** Undo and redo keys, unless somebody is typing in a field that has its own. */
  shortcut(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || (event.target as HTMLElement).closest("textarea, input[type=text], [contenteditable]")) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    if (key === "y" || event.shiftKey) this.history.redo();
    else this.history.undo();
  }

  /** Undo and redo buttons that know when there is nothing left to do. */
  historyButtons(): { undo: HTMLButtonElement; redo: HTMLButtonElement; sync: () => void } {
    const undo = iconButton("undo-2", "Undo", () => this.history.undo());
    const redo = iconButton("redo-2", "Redo", () => this.history.redo());
    const sync = (): void => {
      undo.disabled = !this.history.canUndo;
      redo.disabled = !this.history.canRedo;
    };
    sync();
    return { undo, redo, sync };
  }

  place(): void {
    this.position(this.frame, this.selected);
    const target = this.selected;
    this.bar.hidden = !target || target.kind === "art" || innerWidth < 700;
    if (!target || this.bar.hidden) return;
    const isText = target.kind === "text" || target.kind === "button";
    this.bar.querySelector<HTMLElement>("[data-text]")!.hidden = !isText;
    this.barColor.value = this.read(this.colorProp()).slice(0, 7);
    const host = this.host.getBoundingClientRect();
    const rect = target.el.getBoundingClientRect();
    const isPage = this.host.offsetHeight === 0;
    const below = rect.bottom - host.top + 12;
    const fits = isPage || below + this.bar.offsetHeight < host.height;
    const top = fits ? below : Math.max(8, rect.top - host.top - this.bar.offsetHeight - 30);
    this.bar.style.top = `${target.kind === "box" ? Math.max(8, rect.top - host.top + 32) : top}px`;
    this.bar.style.left = `${clamp(rect.left - host.left, 8, Math.max(8, host.width - this.bar.offsetWidth - 8))}px`;
  }

  private stopText(): void {
    if (this.selected?.el.isContentEditable) this.selected.el.blur();
  }

  private colorProp(): string {
    return this.selected?.kind === "text" ? "color" : "background-color";
  }

  private nudge(direction: 1 | -1): void {
    const prop = this.selected?.kind === "text" ? "font-size" : "padding-block";
    this.write(prop, `${clamp(Math.round(parseFloat(this.read(prop)) || 0) + direction * 2, prop === "font-size" ? 10 : 0, 180)}px`);
  }

  private position(frame: HTMLElement, target: Target | null): void {
    frame.hidden = !target;
    if (!target) return;
    const host = this.host.getBoundingClientRect();
    const rect = target.el.getBoundingClientRect();
    frame.style.transform = `translate(${rect.left - host.left - this.host.clientLeft}px, ${rect.top - host.top - this.host.clientTop}px)`;
    frame.style.width = `${rect.width}px`;
    frame.style.height = `${rect.height}px`;
    frame.classList.toggle("frame-in", rect.top - host.top < 24);
    frame.querySelector("b")!.textContent = target.label;
  }

  /** Changes ease in, so the frame keeps following its element for a moment. */
  private follow(): void {
    cancelAnimationFrame(this.tracking);
    const until = performance.now() + 500;
    const step = (): void => {
      this.place();
      if (performance.now() < until) this.tracking = requestAnimationFrame(step);
      // Colors that ease in are only now what the page really shows
      else this.fieldSet?.sync();
    };
    step();
  }

  private readonly applied = new Map<string, string[]>();
  private render(edits: Edits): void {
    for (const { id, el } of this.targets) {
      const styles = safeStyles(edits[id]?.styles ?? {});
      for (const prop of this.applied.get(id) ?? []) if (!(prop in styles)) el.style.removeProperty(prop);
      for (const [prop, value] of Object.entries(styles)) el.style.setProperty(prop, value);
      this.applied.set(id, Object.keys(styles));

      const text = edits[id]?.text;
      if (text !== undefined) {
        if (el.textContent !== text) el.textContent = text;
        this.retexted.add(id);
      } else if (this.retexted.delete(id)) {
        el.replaceChildren(...this.originals.get(id)!.map((node) => node.cloneNode(true)));
      }
    }
  }
}
