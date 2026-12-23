export type Styles = Record<string, string>;

export const FONTS: Record<string, string> = {
  Instrument: "'Instrument Sans', sans-serif",
  Anybody: "'Anybody', sans-serif",
  Fraunces: "'Fraunces', serif",
  Mono: "ui-monospace, Consolas, monospace",
};

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const LENGTH = /^-?\d{1,4}(\.\d+)?(px|em)$/;
const NUMBER = /^-?\d{1,4}(\.\d+)?$/;
const PERCENT = /^\d{1,3}(\.\d+)?%$/;
const oneOf =
  (...values: string[]) =>
  (value: string): boolean =>
    values.includes(value);
const matches =
  (pattern: RegExp) =>
  (value: string): boolean =>
    pattern.test(value);

/** The only properties an editor on this site can write, and the only values it accepts for them. */
const ALLOWED: Record<string, (value: string) => boolean> = {
  color: matches(HEX),
  "background-color": matches(HEX),
  "border-color": matches(HEX),
  "border-width": matches(LENGTH),
  "border-radius": matches(LENGTH),
  "font-size": matches(LENGTH),
  "font-weight": matches(NUMBER),
  "font-stretch": matches(PERCENT),
  "font-family": oneOf(...Object.values(FONTS)),
  "font-style": oneOf("normal", "italic"),
  "letter-spacing": matches(LENGTH),
  "line-height": matches(NUMBER),
  "text-align": oneOf("left", "center", "right"),
  "text-transform": oneOf("none", "uppercase"),
  "padding-block": matches(LENGTH),
  "padding-inline": matches(LENGTH),
  "margin-block": matches(LENGTH),
  gap: matches(LENGTH),
  height: matches(LENGTH),
  "box-shadow": matches(/^(none|\d{1,2}px \d{1,2}px \d{1,2}px #[0-9a-f]{6,8})$/i),
  "--glow": matches(NUMBER),
  "--lamp": matches(HEX),
};

export function safeStyles(styles: Styles): Styles {
  return Object.fromEntries(Object.entries(styles).filter(([prop, value]) => ALLOWED[prop]?.(value)));
}

export function toCss(rules: Record<string, Styles>): string {
  return Object.entries(rules)
    .filter(([, styles]) => Object.keys(styles).length > 0)
    .map(
      ([selector, styles]) =>
        `${selector} {\n${Object.entries(styles)
          .map(([prop, value]) => `  ${prop}: ${value};`)
          .join("\n")}\n}`,
    )
    .join("\n\n");
}
