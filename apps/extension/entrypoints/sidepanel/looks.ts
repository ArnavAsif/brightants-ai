import type { ElementInspection } from "@webmorph/shared-schema";

/** Turns what a person asks for ("in the middle", "stronger shadow") into CSS, and reads it back. */
export type Styles = Record<string, string>;

const round = (n: number, digits = 0) => Number(n.toFixed(digits));
export const toPx = (css: string | undefined): number => Number.parseFloat(css ?? "") || 0;

// Border

/** Splits at spaces that are not inside brackets. */
const splitWords = (css: string): string[] => css.match(/[a-z-]+\([^)]*\)|\S+/gi) ?? [];
/** All four sides of a shorthand such as "0px 0px 1px". */
function sidesOf(css: string): [string, string, string, string] {
  const [top = "", right = top, bottom = top, left = right] = splitWords(css);
  return [top, right, bottom, left];
}

export function readBorder(styles: Styles): { width: number; style: string; color: string } {
  const widths = sidesOf(styles["border-width"] ?? "").map(toPx);
  const side = Math.max(0, widths.findIndex((width) => width > 0));
  return {
    width: widths[side] ?? 0,
    style: widths[side] ? sidesOf(styles["border-style"] ?? "")[side]! : "none",
    color: sidesOf(styles["border-color"] ?? "")[side]!,
  };
}

/** Only the sides that have a line get the new width; without any line, all four do. */
export function borderWidthCss(styles: Styles, width: number): string {
  const widths = sidesOf(styles["border-width"] ?? "").map(toPx);
  const hasLine = widths.some((w) => w > 0);
  return widths.map((w) => `${!hasLine || w > 0 ? width : 0}px`).join(" ");
}

// Shadow

/** Sideways, down and blur in px at 100%. */
export const SHADOWS = {
  soft: { label: "Soft", x: 0, y: 20, blur: 60, color: "rgba(15, 23, 42, 0.25)" },
  hard: { label: "Hard", x: 16, y: 16, blur: 0, color: "rgba(15, 23, 42, 0.9)" },
  glow: { label: "Glow", x: 0, y: 0, blur: 60, color: "rgba(37, 99, 235, 0.6)" },
} as const;
export type ShadowKind = keyof typeof SHADOWS;
export interface Shadow {
  kind: ShadowKind;
  /** 1 to 100 */
  strength: number;
  color: string;
}

export function shadowCss({ kind, strength, color }: Shadow): string {
  const { x, y, blur } = SHADOWS[kind];
  const at = (full: number) => `${round((full * strength) / 100, 1)}px`;
  return `${at(x)} ${at(y)} ${at(blur)} 0px ${color}`;
}

/** Null for no shadow, "custom" for one that these three kinds cannot describe. */
export function readShadow(css: string): Shadow | "custom" | null {
  if (!css || css === "none") return null;
  const match = /^(rgba?\([^)]*\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px 0px$/.exec(css);
  if (!match) return "custom";
  const [x, y, blur] = match.slice(2).map(Number) as [number, number, number];
  for (const kind of Object.keys(SHADOWS) as ShadowKind[]) {
    const full = SHADOWS[kind];
    const strength = round(((full.blur ? blur : x) / (full.blur || full.x)) * 100);
    const shadow = { kind, strength, color: match[1]! };
    if (strength > 0 && strength <= 100 && shadowCss(shadow) === `${x}px ${y}px ${blur}px 0px ${shadow.color}`) return shadow;
  }
  return "custom";
}

// Filters

/** `normal` is the slider value at which nothing changes; `full` is what 100 on the slider means in CSS. */
export const FILTERS = [
  { name: "blur", label: "Blur", normal: 0, max: 100, full: 20, unit: "px" },
  { name: "brightness", label: "Brightness", normal: 100, max: 200, full: 1, unit: "" },
  { name: "contrast", label: "Contrast", normal: 100, max: 200, full: 1, unit: "" },
  { name: "saturate", label: "Color strength", normal: 100, max: 200, full: 1, unit: "" },
  { name: "grayscale", label: "Black & white", normal: 0, max: 100, full: 1, unit: "" },
] as const;
type Filter = (typeof FILTERS)[number];

const FILTER_PARTS = /([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/g;

export function readFilter(css: string, { name, normal, full }: Filter): number {
  const found = [...css.matchAll(FILTER_PARTS)].find((part) => part[1] === name)?.[2];
  if (found === undefined) return normal;
  return found.endsWith("%") ? Number.parseFloat(found) : round((Number.parseFloat(found) / full) * 100);
}

/** Changes one filter and leaves the others as they are. */
export function filterCss(css: string, { name, normal, full, unit }: Filter, value: number): string {
  const others = [...css.matchAll(FILTER_PARTS)].filter((part) => part[1] !== name).map((part) => part[0]);
  const own = value === normal ? [] : [`${name}(${round((value / 100) * full, 2)}${unit})`];
  return [...others, ...own].join(" ") || "none";
}

// Place and size

type Place = Pick<ElementInspection, "tagName" | "computedStyles" | "layoutContext" | "boundingBox">;
const SELF_SIZED = new Set(["img", "svg", "video", "canvas", "iframe"]);

const isFree = ({ layoutContext }: Place) => ["absolute", "fixed"].includes(layoutContext.position);
/** An inline element ignores widths and automatic margins. */
const asBlock: Styles = { inline: "block", "inline-block": "block", "inline-flex": "flex", "inline-grid": "grid" };

export function alignCss(el: Place, axis: "x" | "y", to: "start" | "center" | "end"): Styles {
  const [before, after] = axis === "x" ? ["left", "right"] : ["top", "bottom"];
  const out: Styles = {
    [`margin-${before}`]: to === "start" ? "0px" : "auto",
    [`margin-${after}`]: to === "end" ? "0px" : "auto",
  };
  if (isFree(el)) {
    const side = axis === "x" ? "width" : "height";
    return { ...out, [before!]: "0px", [after!]: "0px", [side]: `${round(el.boundingBox[side])}px` };
  }
  const display = asBlock[el.layoutContext.display];
  if (display) Object.assign(out, { display }, SELF_SIZED.has(el.tagName) ? {} : { width: "fit-content" });
  if ((el.computedStyles["float"] ?? "none") !== "none") out["float"] = "none";
  return out;
}

export const widthPercent = (el: Place): number =>
  el.layoutContext.roomWidth ? Math.min(100, round((el.boundingBox.width / el.layoutContext.roomWidth) * 100)) : 100;

export function widthCss(el: Place, width: number | "fit"): Styles {
  const { parentIsRow, roomWidth, display } = el.layoutContext;
  const out: Styles = { "max-width": "100%", "box-sizing": "border-box" };
  if (width === "fit") out["width"] = SELF_SIZED.has(el.tagName) ? "auto" : "fit-content";
  // Percent could count from another ancestor instead of the space that was measured
  else out["width"] = isFree(el) ? `${round((roomWidth * width) / 100)}px` : `${width}%`;
  if (parentIsRow) out["flex"] = "0 0 auto";
  if (display === "inline" && !SELF_SIZED.has(el.tagName)) out["display"] = "inline-block";
  if (SELF_SIZED.has(el.tagName) && el.tagName !== "iframe") out["height"] = "auto";
  return out;
}

export function readMove(translate: string | undefined): { x: number; y: number } {
  const [x, y] = (translate ?? "").split(" ").map(toPx);
  return { x: x ?? 0, y: y ?? 0 };
}

// What is inside

export type Arrangement = "normal" | "column" | "row" | "grid";
type Along = "start" | "center" | "end" | "between" | "stretch";
const CSS_ALONG: Record<Along, string> = {
  start: "flex-start",
  center: "center",
  end: "flex-end",
  between: "space-between",
  stretch: "stretch",
};

export function readArrangement(styles: Styles): Arrangement {
  const display = styles["display"] ?? "";
  if (display.includes("grid")) return "grid";
  if (!display.includes("flex")) return "normal";
  return (styles["flex-direction"] ?? "row").startsWith("row") ? "row" : "column";
}

export function arrangeCss(to: Exclude<Arrangement, "normal">, columns = 2): Styles {
  if (to === "grid") return { display: "grid", "grid-template-columns": `repeat(${columns}, minmax(0px, 1fr))` };
  return { display: "flex", "flex-direction": to };
}

/** Along the row or column it is justify-content, across it align-items. */
const insideProp = (now: Arrangement, axis: "x" | "y") =>
  (now === "row") === (axis === "x") ? "justify-content" : "align-items";

export function insideCss(now: Arrangement, axis: "x" | "y", to: Along): Styles {
  return { ...(now === "normal" ? arrangeCss("column") : {}), [insideProp(now, axis)]: CSS_ALONG[to] };
}

export function readInside(styles: Styles, now: Arrangement, axis: "x" | "y"): Along | null {
  const prop = insideProp(now, axis);
  const value = styles[prop] ?? "";
  if (prop === "align-items" && /^(normal|stretch|)$/.test(value)) return "stretch";
  if (prop === "justify-content" && /^(normal|stretch|)$/.test(value)) return "start";
  if (/^(flex-)?start$|^left$/.test(value)) return "start";
  if (/^(flex-)?end$|^right$/.test(value)) return "end";
  return value === "center" ? "center" : value === "space-between" ? "between" : null;
}
