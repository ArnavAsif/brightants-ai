import { h } from "./dom.js";
import { FONTS } from "./styles.js";

export type Field =
  | { type: "text"; prop: string; label: string }
  | { type: "color"; prop: string; label: string }
  | { type: "range"; prop: string; label: string; min: number; max: number; step?: number; unit?: string }
  | { type: "select"; prop: string; label: string; options: Record<string, string> };

export interface FieldSet {
  el: HTMLElement;
  /** Shows the current values again, after undo or a preset. */
  sync: () => void;
}

export const FIELDS = {
  text: { type: "text", prop: "text", label: "Text" },
  font: { type: "select", prop: "font-family", label: "Font", options: FONTS },
  size: { type: "range", prop: "font-size", label: "Size", min: 10, max: 140, unit: "px" },
  weight: { type: "range", prop: "font-weight", label: "Weight", min: 100, max: 900, step: 10 },
  tracking: { type: "range", prop: "letter-spacing", label: "Letter space", min: -6, max: 20, step: 0.5, unit: "px" },
  leading: { type: "range", prop: "line-height", label: "Line height", min: 0.8, max: 2, step: 0.05 },
  align: { type: "select", prop: "text-align", label: "Align", options: { Left: "left", Center: "center", Right: "right" } },
  color: { type: "color", prop: "color", label: "Text color" },
  background: { type: "color", prop: "background-color", label: "Background" },
  radius: { type: "range", prop: "border-radius", label: "Radius", min: 0, max: 60, unit: "px" },
  padY: { type: "range", prop: "padding-block", label: "Padding Y", min: 0, max: 120, unit: "px" },
  padX: { type: "range", prop: "padding-inline", label: "Padding X", min: 0, max: 120, unit: "px" },
} satisfies Record<string, Field>;

export function buildFields(
  defs: readonly Field[],
  get: (prop: string) => string,
  set: (prop: string, value: string) => void,
): FieldSet {
  const syncs: (() => void)[] = [];
  const el = h("div", { class: "fields" });
  for (const def of defs) {
    const row = h("label", { class: `field field-${def.type}` }, h("span", {}, def.label));
    if (def.type === "text") {
      const input = h("textarea", { rows: 2, spellcheck: "false", "aria-label": def.label });
      input.addEventListener("input", () => set(def.prop, input.value));
      syncs.push(() => {
        if (input.value !== get(def.prop)) input.value = get(def.prop);
      });
      row.append(input);
    } else if (def.type === "select") {
      const input = h("select", { "aria-label": def.label }, ...Object.entries(def.options).map(([name, value]) => h("option", { value }, name)));
      input.addEventListener("change", () => set(def.prop, input.value));
      syncs.push(() => {
        input.value = get(def.prop);
      });
      row.append(input);
    } else {
      const unit = def.type === "range" ? (def.unit ?? "") : "";
      const input =
        def.type === "range"
          ? h("input", { type: "range", min: def.min, max: def.max, step: def.step ?? 1, "aria-label": def.label })
          // Named here, or the value beside it would become part of the name
          : h("input", { type: "color", "aria-label": def.label });
      const output = h("output");
      const show = (): void => {
        output.textContent = input.value + unit;
      };
      input.addEventListener("input", () => {
        show();
        set(def.prop, input.value + unit);
      });
      syncs.push(() => {
        input.value = def.type === "range" ? String(parseFloat(get(def.prop)) || 0) : get(def.prop);
        show();
      });
      row.append(input, output);
    }
    el.append(row);
  }
  const sync = (): void => syncs.forEach((run) => run());
  sync();
  return { el, sync };
}
