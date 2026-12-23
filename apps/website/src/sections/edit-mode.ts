import { $, $$, copyText, h, iconButton, textButton } from "../lib/dom.js";
import { pointerTag } from "../lib/pointer-tag.js";
import { Surface, type Kind, type Target } from "../lib/surface.js";

const CONTROLS = "a, button, input, select, textarea, [data-protected], .edit-layer";

/** "Edit this website": the page's own headings, paragraphs and section backgrounds, marked with data-edit. */
export function startEditMode(): void {
  const toggles = $$("[data-edit-toggle]");
  const dock = $(".edit-dock");
  let surface: Surface | null = null;
  let stop: (() => void) | null = null;

  const build = (): Surface => {
    const layer = h("div", { class: "edit-layer" });
    document.body.prepend(layer);
    const used: Record<string, number> = {};
    const targets = $$("[data-edit]").map((el, index): Target => {
      const kind = (el.dataset["kind"] ?? "text") as Kind;
      const home = el.closest("section")?.classList[0] ?? "page";
      const tag = el.tagName.toLowerCase();
      const base = kind === "box" ? `.${home}` : `.${home} ${tag === "span" ? "h1 span" : tag}`;
      const nth = (used[base] = (used[base] ?? 0) + 1);
      const words = el.textContent.replace(/\s+/g, " ").trim();
      return {
        id: `e${index}`,
        kind,
        el,
        selector: nth === 1 ? base : `${base}:nth-of-type(${nth})`,
        label: kind === "box" ? `${el.dataset["edit"]} section`.replace("section section", "section") : `${el.dataset["edit"]}: ${words.length > 26 ? `${words.slice(0, 25)}…` : words}`,
      };
    });
    const made = new Surface(layer, targets, () => sync(), () => renderDock());
    const { undo, redo, sync } = made.historyButtons();
    const body = h("div", { class: "panel" });
    const renderDock = (): void => {
      const copy = textButton("copy", "Copy CSS", () => void copyText(made.css() || "/* Nothing changed yet */", copy));
      const picked = made.selected !== null;
      body.replaceChildren(
        made.picker(),
        picked ? made.fields() : h("p", {}, "Click any heading, paragraph or section on this page. Links, menus and legal text are locked."),
        h(
          "div",
          { class: "dock-foot" },
          ...(picked ? [textButton("rotate-ccw", "Reset element", () => made.resetSelected())] : []),
          textButton("rotate-ccw", "Reset all", () => made.resetAll()),
          copy,
        ),
        h("p", { class: "fine" }, "Only you see this. Reload and it's gone, just like in the extension."),
      );
    };
    dock.append(h("div", { class: "dock-bar" }, h("b", {}, "Editing this page"), undo, redo, iconButton("x", "Stop editing", () => set(false))), body);
    renderDock();
    return made;
  };

  const start = (active: Surface): (() => void) => {
    const events = new AbortController();
    const { signal } = events;
    const targetAt = (event: Event): Target | null => {
      const el = event.target as Element;
      return el.closest(CONTROLS) ? null : active.byElement(el, "data-edit");
    };
    document.addEventListener(
      "click",
      (event) => {
        const el = event.target as Element;
        if (el.closest(CONTROLS) || el.closest("[contenteditable]")) return;
        active.select(targetAt(event));
      },
      { signal },
    );
    document.addEventListener("dblclick", (event) => targetAt(event) && active.editText(), { signal });
    document.addEventListener("pointermove", (event) => event.pointerType !== "touch" && active.hover(targetAt(event)), { signal });
    document.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          if (active.selected) active.select(null);
          else set(false);
        } else if (!(event.target as Element).closest?.("#hero-editor, .canvas-tool")) active.shortcut(event);
      },
      { signal },
    );
    const size = new ResizeObserver(() => active.place());
    size.observe(document.body);
    const untag = pointerTag(document.body, (el) =>
      el.closest(CONTROLS) || el.closest("[contenteditable]") || !active.byElement(el, "data-edit") ? null : "Click to edit",
    );
    return () => {
      events.abort();
      size.disconnect();
      untag();
      active.select(null);
      active.hover(null);
    };
  };

  function set(on: boolean): void {
    if (on === (stop !== null)) return;
    document.body.classList.toggle("editing", on);
    dock.hidden = !on;
    for (const toggle of toggles) {
      toggle.setAttribute("aria-pressed", String(on));
      toggle.textContent = on ? "Stop editing" : "Edit this website";
    }
    if (on) {
      surface ??= build();
      stop = start(surface);
    } else {
      stop?.();
      stop = null;
      toggles[0]?.focus({ preventScroll: true });
    }
  }
  for (const toggle of toggles) toggle.addEventListener("click", () => set(stop === null));
}
