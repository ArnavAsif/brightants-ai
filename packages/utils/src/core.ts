let counter = 0;

export function createId(prefix = "wm"): string {
  counter = (counter + 1) % 1_000_000;
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}_${rand}`;
}

export function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export function camelToKebab(str: string): string {
  if (str.startsWith("--")) return str;
  return str.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

export function kebabToCamel(str: string): string {
  if (str.startsWith("--")) return str;
  return str.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

const VALID_CSS_UNIT_RE =
  /^(auto|none|inherit|initial|unset|revert|fit-content|min-content|max-content|0|-?\d*\.?\d+(px|rem|em|%|vw|vh|dvh|svh|lvh|ch|ex|vmin|vmax|fr|deg|rad|turn|ms|s)|calc\([^;{}]+\)|clamp\([^;{}]+\)|min\([^;{}]+\)|max\([^;{}]+\)|var\(--[a-zA-Z0-9-_]+(\s*,\s*[^;{}]+)?\))$/i;

export function isValidCssUnitValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (VALID_CSS_UNIT_RE.test(trimmed)) return true;
  // Multi-value shorthands like "12px 24px" or "1px solid #ccc"
  const tokens = trimmed.split(/\s+/);
  if (tokens.length > 1 && tokens.length <= 4) {
    return tokens.every((tok) => VALID_CSS_UNIT_RE.test(tok));
  }
  return false;
}

export interface ParsedCssNumber {
  value: number;
  unit: string;
}

export function parseCssNumber(raw: string): ParsedCssNumber | null {
  const match = raw.trim().match(/^(-?\d*\.?\d+)([a-z%]*)$/i);
  if (!match || !match[1]) return null;
  const num = Number.parseFloat(match[1]);
  if (Number.isNaN(num)) return null;
  return { value: num, unit: match[2] ?? "px" };
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export function parseColor(input: string): RgbColor | null {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed || trimmed === "transparent" || trimmed === "none") return null;

  const hexMatch = trimmed.match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hexMatch && hexMatch[1]) {
    const h = hexMatch[1];
    if (h.length === 3 || h.length === 4) {
      const r = Number.parseInt(h[0]! + h[0]!, 16);
      const g = Number.parseInt(h[1]! + h[1]!, 16);
      const b = Number.parseInt(h[2]! + h[2]!, 16);
      const a = h.length === 4 ? Number.parseInt(h[3]! + h[3]!, 16) / 255 : 1;
      return { r, g, b, a };
    }
    const r = Number.parseInt(h.slice(0, 2), 16);
    const g = Number.parseInt(h.slice(2, 4), 16);
    const b = Number.parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? Number.parseInt(h.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  const rgbMatch = trimmed.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*(\d*(?:\.\d+)?%?))?\s*\)$/,
  );
  if (rgbMatch && rgbMatch[1] && rgbMatch[2] && rgbMatch[3]) {
    const r = Math.min(255, Math.max(0, Math.round(Number(rgbMatch[1]))));
    const g = Math.min(255, Math.max(0, Math.round(Number(rgbMatch[2]))));
    const b = Math.min(255, Math.max(0, Math.round(Number(rgbMatch[3]))));
    let a = 1;
    if (rgbMatch[4]) {
      a = rgbMatch[4].endsWith("%")
        ? Number.parseFloat(rgbMatch[4]) / 100
        : Number.parseFloat(rgbMatch[4]);
    }
    if (a === 0) return null;
    return { r, g, b, a };
  }

  return null;
}

export function rgbToHex(color: RgbColor): string {
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
}

export function normalizeColorToHex(input: string): string | null {
  const parsed = parseColor(input);
  if (!parsed) return null;
  return rgbToHex(parsed);
}

function relativeLuminance(c: RgbColor): number {
  const transform = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * transform(c.r) + 0.7152 * transform(c.g) + 0.0722 * transform(c.b);
}

export function contrastRatio(fg: string, bg: string): number | null {
  const c1 = parseColor(fg);
  const c2 = parseColor(bg);
  if (!c1 || !c2) return null;
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

export function debounce<T extends (...args: never[]) => void>(
  fn: T,
  waitMs: number,
): T & { cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const debounced = ((...args: Parameters<T>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      fn(...args);
    }, waitMs);
  }) as T & { cancel: () => void };
  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  return debounced;
}

export function throttle<T extends (...args: never[]) => void>(fn: T, intervalMs: number): T {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return ((...args: Parameters<T>) => {
    const now = Date.now();
    const remaining = intervalMs - (now - last);
    if (remaining <= 0) {
      last = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = undefined;
        last = Date.now();
        fn(...args);
      }, remaining);
    }
  }) as T;
}
