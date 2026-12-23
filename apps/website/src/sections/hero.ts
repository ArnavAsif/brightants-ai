import { $, arrows, clamp, drag, h, mount, textButton, choices } from "../lib/dom.js";
import { haldenTargets, PRESETS } from "../lib/halden.js";
import { pointerTag } from "../lib/pointer-tag.js";
import { Surface } from "../lib/surface.js";

export function startHero(): void {
  startStretch();
  const stage = mount("hero-stage");
  const panel = mount("hero-panel");
  const surface = new Surface(stage, haldenTargets($(".halden", stage)), sync, renderPanel);
  const { undo, redo, sync: syncHistory } = surface.historyButtons();
  const reset = textButton("rotate-ccw", "Reset", () => surface.resetAll());
  reset.setAttribute("aria-label", "Reset the design");
  mount("hero-tools").append(undo, redo, reset);

  const names = ["Original", ...Object.keys(PRESETS)];
  const presetBox = h("div", { class: "presets", role: "group", "aria-label": "Design presets" });
  const press = choices(presetBox, names, (index) => surface.history.set(PRESETS[names[index]!] ?? {}));

  function sync(): void {
    syncHistory();
    reset.disabled = Object.keys(surface.history.state).length === 0;
    press(names.findIndex((name) => (PRESETS[name] ?? null) === surface.history.state));
    if (reset.disabled) press(0);
  }
  function renderPanel(): void {
    panel.replaceChildren(surface.picker(), surface.fields(), h("div", { class: "panel-title" }, "Presets"), presetBox);
  }

  stage.addEventListener("click", (event) => {
    if ((event.target as Element).closest(".frame, .float-bar, [contenteditable]")) return;
    surface.select(surface.byElement(event.target as Element, "data-el"));
  });
  stage.addEventListener("dblclick", () => surface.editText());
  stage.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "touch") surface.hover(surface.byElement(event.target as Element, "data-el"));
  });
  stage.addEventListener("pointerleave", () => surface.hover(null));
  $("#hero-editor").addEventListener("keydown", (event) => surface.shortcut(event));
  pointerTag(stage, (el) => (el.closest(".frame, .float-bar, [contenteditable]") ? null : "Click to edit"));

  surface.select(surface.targets[0]!);
  sync();
  void document.fonts.ready.then(() => surface.place());
}

/** The headline's own handle: it pulls the width axis of the variable font. */
function startStretch(): void {
  const box = $(".stretch");
  const handle = $(".stretch-handle");
  const word = $(".stretch-word");
  let width = 112;
  const set = (next: number): void => {
    width = Math.round(clamp(next, 50, 150));
    box.style.setProperty("--stretch", `${width}%`);
    // No wider than the page has room for
    while (word.scrollWidth > word.clientWidth && width > 50) box.style.setProperty("--stretch", `${--width}%`);
    handle.setAttribute("aria-valuenow", String(width));
    handle.setAttribute("aria-valuetext", `${width} percent wide`);
  };
  drag(handle, () => {
    const from = width;
    const perPercent = box.offsetWidth / from;
    return (dx) => set(from + dx / perPercent);
  });
  arrows(handle, (direction) => set(width + direction * 4));
  addEventListener("resize", () => set(width));
  void document.fonts.ready.then(() => set(width));
}
