import { normalizeColorToHex, parseColor, type RgbColor } from "@webmorph/utils";

export interface Stop {
  /** Percent along the gradient. */
  at: number;
  color: RgbColor;
}

export interface Gradient {
  kind: "linear" | "radial";
  /** What CSS puts before the first stop, such as "90deg" or "circle at top"; kept as the page has it until it is edited. */
  prelude: string;
  stops: Stop[];
}

export type Fill =
  | { kind: "none" | "image" | "custom" }
  | { kind: "solid"; color: RgbColor }
  | { kind: "gradient"; gradient: Gradient };

export interface Hsv {
  h: number;
  s: number;
  v: number;
}

const CLEAR: RgbColor = { r: 0, g: 0, b: 0, a: 0 };

/** Any CSS color. The browser converts the forms parseColor does not know, such as oklch(). */
export function toColor(css: string): RgbColor | null {
  const text = css.trim();
  if (/^(transparent|none)$/i.test(text)) return CLEAR;
  const known = parseColor(/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text) ? `#${text}` : text);
  if (known) return known;
  if (typeof CSS === "undefined" || !CSS.supports?.("color", text)) return null;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return null;
  context.fillStyle = text;
  context.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;
  return { r, g, b, a: a / 255 };
}

export const toHex = ({ r, g, b }: RgbColor): string => normalizeColorToHex(`rgb(${r}, ${g}, ${b})`) ?? "#000000";

export function toCss(color: RgbColor): string {
  if (color.a >= 1) return toHex(color);
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${Number(color.a.toFixed(3))})`;
}

/** Splits at commas that are not inside brackets. */
function splitList(value: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += ch;
  }
  return parts.map((part) => part.trim());
}

/** Null for what the editor cannot show without changing it: several layers, repeating or conic ones, stops in px. */
export function parseGradient(css: string): Gradient | null {
  const match = /^(linear|radial)-gradient\((.*)\)$/s.exec(css.trim());
  if (!match || splitList(css).length > 1) return null;
  const args = splitList(match[2]!);
  const first = args[0]!;
  const hasPrelude = /^(-?[\d.]+(deg|turn|grad|rad)|to |in |circle|ellipse|closest-|farthest-|at |[\d.]+(px|%))/.test(first);
  const found: Array<{ at: number | null; color: RgbColor }> = [];
  for (const arg of hasPrelude ? args.slice(1) : args) {
    const [, name = "", rest = ""] = /^([a-z-]+\(.*\)|\S+)(.*)$/is.exec(arg) ?? [];
    const color = toColor(name);
    const positions = rest.trim() ? rest.trim().split(/\s+/) : [];
    if (!color || positions.length > 2 || !positions.every((p) => /^-?[\d.]+%$/.test(p))) return null;
    if (positions.length === 0) found.push({ at: null, color });
    for (const position of positions) found.push({ at: Number.parseFloat(position), color });
  }
  if (found.length < 2) return null;

  // Stops without a position are spread evenly between their neighbours, as the browser does
  found[0]!.at ??= 0;
  found[found.length - 1]!.at ??= 100;
  const stops: Stop[] = [];
  found.forEach(({ at, color }, i) => {
    if (at === null) {
      const next = found.findIndex((stop, j) => j > i && stop.at !== null);
      const before = stops[i - 1]!.at;
      at = before + (found[next]!.at! - before) / (next - i + 1);
    }
    stops.push({ at, color });
  });
  return { kind: match[1] as Gradient["kind"], prelude: hasPrelude ? first : "", stops };
}

export const sortStops = (stops: Stop[]): Stop[] => [...stops].sort((a, b) => a.at - b.at);

const listStops = (stops: Stop[]) =>
  sortStops(stops)
    .map(({ at, color }) => `${toCss(color)} ${Number(at.toFixed(1))}%`)
    .join(", ");

export const gradientCss = ({ kind, prelude, stops }: Gradient): string =>
  `${kind}-gradient(${prelude ? `${prelude}, ` : ""}${listStops(stops)})`;

/** The stops from left to right, whatever the direction on the page. */
export const barCss = (stops: Stop[]): string => `linear-gradient(90deg, ${listStops(stops)})`;

const DIRECTIONS: Record<string, number> = {
  "to top": 0,
  "to right": 90,
  "to bottom": 180,
  "to left": 270,
  "to top right": 45,
  "to right top": 45,
  "to bottom right": 135,
  "to right bottom": 135,
  "to bottom left": 225,
  "to left bottom": 225,
  "to top left": 315,
  "to left top": 315,
};

export function angleOf(prelude: string): number {
  const match = /^(-?[\d.]+)(deg|turn|grad|rad)/.exec(prelude);
  if (!match) return DIRECTIONS[prelude] ?? 180;
  const perUnit = { deg: 1, turn: 360, grad: 0.9, rad: 180 / Math.PI }[match[2] as "deg"];
  const angle = Number(match[1]) * perUnit;
  return Math.round(((angle % 360) + 360) % 360);
}

/** The color a gradient has at this place, for a new stop that changes nothing yet. */
export function colorAt(stops: Stop[], at: number): RgbColor {
  const sorted = sortStops(stops);
  const after = sorted.findIndex((stop) => stop.at >= at);
  if (after === 0) return sorted[0]!.color;
  if (after === -1) return sorted[sorted.length - 1]!.color;
  const [from, to] = [sorted[after - 1]!, sorted[after]!];
  const share = (at - from.at) / (to.at - from.at || 1);
  const mix = (key: keyof RgbColor) => from.color[key] + (to.color[key] - from.color[key]) * share;
  return { r: Math.round(mix("r")), g: Math.round(mix("g")), b: Math.round(mix("b")), a: mix("a") };
}

export function readFill(backgroundColor: string, backgroundImage: string): Fill {
  if (backgroundImage && backgroundImage !== "none") {
    if (/url\(|image-set\(/.test(backgroundImage)) return { kind: "image" };
    const gradient = parseGradient(backgroundImage);
    return gradient ? { kind: "gradient", gradient } : { kind: "custom" };
  }
  const color = toColor(backgroundColor);
  return color && color.a > 0 ? { kind: "solid", color } : { kind: "none" };
}

export function toHsv({ r, g, b }: RgbColor): Hsv {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  let h = 0;
  if (range > 0) {
    if (max === r) h = ((g - b) / range + 6) % 6;
    else h = max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  }
  return { h: h * 60, s: max ? range / max : 0, v: max / 255 };
}

export function fromHsv({ h, s, v }: Hsv, a: number): RgbColor {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return { r: channel(5), g: channel(3), b: channel(1), a };
}
