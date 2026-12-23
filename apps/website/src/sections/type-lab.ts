import { $, choices, mount, textButton } from "../lib/dom.js";
import { buildFields, FIELDS } from "../lib/fields.js";
import { FONTS, safeStyles, toCss, type Styles } from "../lib/styles.js";

const base: Styles = {
  "font-family": FONTS["Anybody"]!,
  "font-size": "150px",
  "font-weight": "850",
  "font-stretch": "100%",
  "letter-spacing": "-0.03em",
  "line-height": "0.95",
  "text-align": "left",
  color: "#0a1033",
};
const PRESETS: Record<string, { text: string; styles: Styles }> = {
  Billboard: { text: "Loud quiet loud", styles: base },
  Ticket: { text: "Platform nine, 06:42", styles: { ...base, "font-stretch": "50%", "font-size": "190px", "font-weight": "600", "letter-spacing": "-0.01em", color: "#b20f16" } },
  Novel: { text: "It was raining on both sides of the river.", styles: { ...base, "font-family": FONTS["Fraunces"]!, "font-size": "88px", "font-weight": "350", "line-height": "1.05", "letter-spacing": "-0.02em" } },
  Label: { text: "Handle with care", styles: { ...base, "font-family": FONTS["Mono"]!, "font-size": "72px", "font-weight": "500", "letter-spacing": "-0.05em", "text-align": "center", color: "#015db8" } },
  Whisper: { text: "come a little closer", styles: { ...base, "font-stretch": "150%", "font-weight": "200", "font-size": "84px", "letter-spacing": "0.01em", "text-align": "right" } },
};

export function start(): void {
  const specimen = $(".type-specimen");
  const box = $(".type-presets");
  const code = mount("type-code");
  let styles = base;

  const render = (): void => {
    for (const [prop, value] of Object.entries(safeStyles(styles))) {
      // The CSS keeps the size that was picked; a small screen shows it as large as fits
      specimen.style.setProperty(prop, prop === "font-size" ? `min(${value}, ${(parseFloat(value) / 11).toFixed(2)}vw)` : value);
    }
    code.textContent = toCss({ ".headline": safeStyles(styles) });
  };
  const fields = buildFields(
    [
      FIELDS.font,
      FIELDS.align,
      { ...FIELDS.size, min: 24, max: 240 },
      FIELDS.weight,
      { ...FIELDS.weight, prop: "font-stretch", label: "Width", min: 50, max: 150, step: 1, unit: "%" },
      { ...FIELDS.tracking, min: -0.1, max: 0.4, step: 0.01, unit: "em" },
      FIELDS.leading,
      FIELDS.color,
    ],
    (prop) => styles[prop] ?? "",
    (prop, value) => {
      styles = { ...styles, [prop]: value };
      press(-1);
      render();
    },
  );
  const names = Object.keys(PRESETS);
  const apply = (index: number): void => {
    const preset = PRESETS[names[index]!]!;
    styles = preset.styles;
    specimen.textContent = preset.text;
    press(index);
    fields.sync();
    render();
  };
  const press = choices(box, names, apply, "");
  box.querySelectorAll("button").forEach((button, index) => {
    const { "font-family": family, "font-stretch": stretch, "font-weight": weight, color } = PRESETS[names[index]!]!.styles;
    Object.assign(button.style, { fontFamily: family, fontStretch: stretch, fontWeight: weight, color });
  });
  specimen.addEventListener("keydown", (event) => event.key === "Escape" && specimen.blur());
  const reset = textButton("rotate-ccw", "Reset", () => apply(0));
  mount("type-controls").append(fields.el, reset);
  apply(0);
}
