import { contrast, oklch, readableOn } from "./color.js";

export interface Palette {
  paper: string;
  soft: string;
  accent: string;
  ink: string;
  on: string;
}
export interface Theme {
  light: Palette;
  dark: Palette;
}
/** Hue of the paper, of the accent and of the ink, and how strong the accent is. */
export type Seed = [paper: number, accent: number, ink: number, strength: number];

/** Moves the lightness away from `background` until the color passes. */
function until(l: number, c: number, h: number, background: string, passes: (color: string) => boolean): string {
  const step = contrast(background, "#ffffff") > contrast(background, "#000000") ? 0.02 : -0.02;
  let color = oklch(l, c, h);
  for (let at = l; !passes(color) && at > 0 && at < 1; at += step) color = oklch(at, c, h);
  return color;
}

export function makeTheme([paper, accent, ink, strength]: Seed): Theme {
  const make = (p: string, soft: string, inkL: number, accentL: number): Palette => {
    const a = until(accentL, strength, accent, p, (color) => contrast(color, p) >= 3 && contrast(color, readableOn(color)) >= 4.5);
    return { paper: p, soft, accent: a, ink: until(inkL, inkL > 0.5 ? 0.03 : 0.08, ink, soft, (color) => contrast(color, soft) >= 7), on: readableOn(a) };
  };
  return {
    light: make(oklch(0.96, 0.035, paper), oklch(0.88, 0.075, paper), 0.24, 0.56),
    dark: make(oklch(0.2, 0.05, ink), oklch(0.29, 0.07, ink), 0.94, 0.74),
  };
}

export const SEEDS: Record<string, Seed> = {
  Halden: [65, 27, 285, 0.21],
  Harbor: [235, 45, 250, 0.19],
  Orchard: [120, 145, 150, 0.15],
  Rhubarb: [10, 355, 340, 0.2],
  Citrus: [100, 255, 265, 0.17],
  Kelp: [185, 30, 210, 0.18],
  Lilac: [305, 130, 300, 0.17],
};

export function randomSeed(random: () => number = Math.random): Seed {
  const paper = Math.round(random() * 360);
  const turn = [30, 120, 150, 180, 210][Math.floor(random() * 5)]!;
  return [paper, (paper + turn) % 360, (paper + (random() < 0.5 ? 0 : turn + 20)) % 360, 0.14 + random() * 0.07];
}
