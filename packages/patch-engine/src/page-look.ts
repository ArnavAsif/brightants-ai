import { isExtensionElement } from "@webmorph/selector-engine";
import { contrastRatio, parseColor } from "@webmorph/utils";
import type { DesignTokens } from "./templates.js";

const FONT = ["font-family", "font-weight", "font-style", "letter-spacing", "text-transform"];
const BOX = ["background-color", "background-image", "border", "border-radius", "box-shadow"];
/** Enough to find an example on any page without going through a huge one. */
const MAX_LOOKED_AT = 800;

const css = (el: Element, prop: string): string =>
  el.ownerDocument.defaultView?.getComputedStyle(el).getPropertyValue(prop).trim() ?? "";
const px = (el: Element, prop: string): number => Number.parseFloat(css(el, prop)) || 0;
const height = (el: Element): number => el.getBoundingClientRect().height;
const textOf = (el: Element): string => (el.textContent ?? "").trim();
/** Values go between the double quotes of a style attribute, and font names bring quotes of their own. */
const join = (entries: Array<[string, string]>): string =>
  entries.map(([prop, value]) => `${prop}:${value.replace(/"/g, "'").replace(/[<>;{}]/g, "")}`).join(";");
const copy = (el: Element, props: string[]): Array<[string, string]> =>
  props.map((prop): [string, string] => [prop, css(el, prop)]).filter(([, value]) => value && !/url\(/i.test(value));

/** How strong and how see-through a color is. Newer sites give theirs as oklch() or oklab(). */
function measure(color: string): { alpha: number; isVivid: boolean } {
  const rgb = parseColor(color);
  if (rgb) return { alpha: rgb.a, isVivid: Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b) >= 22 };
  const [, kind, , a = 0, b = 0, alpha = 1] =
    /^(oklch|oklab)\(([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/.exec(color) ?? [];
  // parseColor() also gives nothing for a color that is fully see-through
  if (!kind) return { alpha: /^(rgba?\(|transparent|$)/.test(color) ? 0 : 1, isVivid: false };
  return { alpha: Number(alpha), isVivid: (kind === "oklch" ? Number(a) : Math.hypot(Number(a), Number(b))) > 0.04 };
}
const isSeen = (color: string): boolean => measure(color).alpha > 0.02;
const gradientOf = (el: Element): string => {
  const image = css(el, "background-image");
  return image.includes("gradient(") && !/url\(/i.test(image) ? image : "";
};
const isFilled = (el: Element): boolean => Boolean(gradientOf(el)) || isSeen(css(el, "background-color"));
const isBordered = (el: Element): boolean => px(el, "border-top-width") > 0 && isSeen(css(el, "border-top-color"));
/** The element that paints the background: often a layer of its own that covers the button. */
const paintOf = (el: Element): Element | null =>
  isFilled(el)
    ? el
    : (Array.from(el.querySelectorAll("*")).find(
        (layer) => isFilled(layer) && css(layer, "opacity") === "1" && height(layer) > 0 && height(layer) >= height(el) * 0.9,
      ) ?? null);
const isStrong = (el: Element): boolean => {
  const { alpha, isVivid } = measure(css(el, "background-color"));
  return Boolean(gradientOf(el)) || (isVivid && alpha > 0.5);
};

/** Large type shrinks on a phone, as it does on most sites. */
const fluid = (el: Element): string => {
  const size = px(el, "font-size");
  const width = el.ownerDocument.defaultView?.innerWidth ?? 0;
  return size > 30 && width > 0 ? `clamp(28px, ${((size / width) * 100).toFixed(2)}vw, ${size}px)` : `${size || 16}px`;
};

/** The first example in the same section, or else anywhere on the page. */
function find(near: Element, selector: string, fits: (el: Element) => boolean = () => true): Element | null {
  for (const scope of [near.closest("section, article, header, footer, main"), near.ownerDocument.body]) {
    const found = Array.from(scope?.querySelectorAll(selector) ?? [])
      .slice(0, MAX_LOOKED_AT)
      .find((el) => !isExtensionElement(el) && css(el, "display") !== "none" && (el.checkVisibility?.() ?? true) && fits(el));
    if (found) return found;
  }
  return null;
}

/** The element that sets the look of the letters: often a span inside the button or the heading. */
function letters(el: Element): Element {
  const isReadable = (e: Element) =>
    Array.from(e.childNodes).some((n) => n.nodeType === 3 && (n.textContent ?? "").trim()) &&
    isSeen(css(e, "color")) &&
    !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(css(e, "-webkit-text-fill-color"));
  return [el, ...Array.from(el.querySelectorAll("*"))].find(isReadable) ?? el;
}

/** Reads how this part of the page draws its texts, buttons, cards and fields, so that something new looks at home there. */
export function readPageLook(near: Element): Partial<DesignTokens> {
  const look: Partial<DesignTokens> = {};

  // A see-through place shows whatever is behind it, and so should the new part
  const own = css(near, "background-color");
  look.bg = [gradientOf(near), isSeen(own) ? own : ""].filter(Boolean).join(" ") || "transparent";
  let behind = "";
  for (let el: Element | null = near; el && !behind; el = el.parentElement) {
    const color = parseColor(css(el, "background-color"));
    if (color && color.a > 0.9) behind = css(el, "background-color");
  }
  const isLegible = (color: string) => !behind || (contrastRatio(color, behind) ?? 21) >= 3;
  const contrasting = () => ((contrastRatio("#ffffff", behind) ?? 1) >= 4.5 ? "#ffffff" : "#0f172a");
  const legible = (color: string) => (isLegible(color) ? color : contrasting());
  const type = (el: Element, size = fluid(el)): Array<[string, string]> => {
    const from = letters(el);
    return [...copy(from, FONT), ["color", legible(css(from, "color"))], ["font-size", size]];
  };

  const heading = find(near, "h2", (el) => Boolean(textOf(el))) ?? find(near, "h1", (el) => Boolean(textOf(el)));
  if (heading) {
    const tight = px(heading, "line-height") / px(heading, "font-size");
    look.heading = `${join(type(heading, heading.tagName === "H1" ? "2rem" : undefined))};line-height:${tight ? tight.toFixed(2) : "1.2"}`;
    look.text = legible(css(letters(heading), "color"));
  }
  const paragraph = find(near, "p", (el) => textOf(el).length >= 20);
  if (paragraph) {
    const airy = px(paragraph, "line-height") / px(paragraph, "font-size");
    look.paragraph = `${join(type(paragraph))};line-height:${airy ? airy.toFixed(2) : "1.6"}`;
    look.mutedText = legible(css(letters(paragraph), "color"));
    look.fontFamily = css(letters(paragraph), "font-family").replace(/"/g, "'") || undefined;
  }
  look.text ??= legible(css(near, "color") || "#0f172a");
  look.mutedText ??= look.text;
  const behindText = (percent: number) => `color-mix(in srgb, ${look.text} ${percent}%, transparent)`;

  const isButton = (el: Element) =>
    textOf(el).length >= 2 && textOf(el).length <= 40 && (height(el) === 0 || height(el) >= 28) && paintOf(el) !== null;
  const buttons = "button, a, [role=button]";
  const button = find(near, buttons, (el) => isButton(el) && isStrong(paintOf(el)!)) ?? find(near, buttons, isButton);
  if (button) {
    const paint = paintOf(button) ?? button;
    const from = letters(button);
    const side = px(button, "padding-left");
    const shape: Array<[string, string]> = [
      ...copy(from, FONT),
      ["font-size", `${px(from, "font-size") || 16}px`],
      ["border-radius", css(button, "border-radius") || "0px"],
      ["padding", `${px(button, "padding-top") || 10}px ${side > 4 ? side : 20}px`],
      ["min-height", `${Math.round(height(button))}px`],
    ];
    look.button = join([["border", "none"], ...copy(button, BOX), ...copy(paint, ["background-color", "background-image"]), ["color", css(from, "color")], ...shape]);
    look.outlineButton = join([["background", "transparent"], ["border", `1px solid ${behindText(30)}`], ["color", look.text], ...shape]);
    const fill = gradientOf(paint);
    look.accent = fill || css(paint, "background-color");
    look.onAccent = css(from, "color");
    look.primary = (fill && /(?:rgba?|oklch|oklab|color)\([^)]*\)/.exec(fill)?.[0]) || css(paint, "background-color");
  }

  const wide = near.ownerDocument.defaultView?.innerWidth ?? 0;
  const card = find(
    near,
    "article, li, div, a",
    (el) =>
      px(el, "border-top-left-radius") >= 4 &&
      (isFilled(el) || isBordered(el)) &&
      px(el, "padding-top") >= 8 &&
      el.querySelector("h3, h4, p") !== null &&
      el.querySelector("h1, h2") === null &&
      el.getBoundingClientRect().width <= wide * 0.7,
  );
  if (card) {
    look.card = join([...copy(card, BOX), ["padding", `${px(card, "padding-top")}px ${px(card, "padding-left") || 20}px`]]);
    look.shadow = css(card, "box-shadow") || "none";
  }
  look.surface = card && isSeen(css(card, "background-color")) ? css(card, "background-color") : behindText(5);
  look.border = card && isBordered(card) ? css(card, "border-top-color") : behindText(16);
  look.shadow ??= "none";
  const round = card ?? button;
  // A pill makes a good button, but not a good card
  if (round) look.radius = `${Math.min(px(round, "border-top-left-radius"), 28)}px`;
  const smallHeading = card?.querySelector("h3, h4") ?? find(near, "h3", (el) => Boolean(textOf(el)));
  if (smallHeading) look.subheading = join(type(smallHeading));

  const field = find(
    near,
    "input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=submit]):not([type=button]):not([type=range]), textarea",
    (el) => isFilled(el) || isBordered(el),
  );
  if (field) {
    const padding = `${px(field, "padding-top") || 10}px ${px(field, "padding-left") || 12}px`;
    look.input = join([...copy(field, BOX), ...copy(field, [...FONT, "color", "font-size"]), ["padding", padding]]);
  }
  const link = find(near, "p a, li a, main a", (el) => Boolean(textOf(el)) && !isFilled(el) && isLegible(css(el, "color")));
  if (link) look.link = join(copy(link, [...FONT, "color", "text-decoration-line"]));
  const badge = find(
    near,
    "span, div, p",
    (el) =>
      textOf(el).length >= 2 &&
      textOf(el).length <= 40 &&
      height(el) > 0 &&
      height(el) <= 44 &&
      px(el, "border-top-left-radius") >= height(el) / 2 - 1 &&
      (isFilled(el) || isBordered(el)) &&
      !el.closest("button, a, nav"),
  );
  if (badge) {
    const padding = `${px(badge, "padding-top") || 4}px ${px(badge, "padding-left") || 12}px`;
    look.badge = join([...copy(badge, BOX), ...type(badge), ["padding", padding]]);
  }
  return look;
}
