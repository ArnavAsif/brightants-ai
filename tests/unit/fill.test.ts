import { describe, expect, it } from "vitest";
import {
  angleOf,
  colorAt,
  fromHsv,
  gradientCss,
  parseGradient,
  readFill,
  toColor,
  toCss,
  toHsv,
} from "../../apps/extension/entrypoints/sidepanel/fill.js";

describe("fill picker", () => {
  it("reads a gradient as the browser gives it and writes the same one back", () => {
    const css = "linear-gradient(90deg, rgb(255, 0, 0) 0%, rgba(0, 0, 255, 0.5) 100%)";
    const gradient = parseGradient(css)!;
    expect(gradient.stops.map((s) => s.at)).toEqual([0, 100]);
    expect(gradientCss(gradient)).toBe("linear-gradient(90deg, #ff0000 0%, rgba(0, 0, 255, 0.5) 100%)");
    expect(parseGradient(gradientCss(gradient))).toEqual(gradient);

    const radial = parseGradient("radial-gradient(circle at top, #fff, #000)")!;
    expect(gradientCss(radial)).toBe("radial-gradient(circle at top, #ffffff 0%, #000000 100%)");
  });

  it("spreads stops without a position, and understands directions", () => {
    expect(parseGradient("linear-gradient(red, #0f0, #00f)")).toBeNull();
    const at = (css: string) => parseGradient(css)!.stops.map((s) => s.at);
    expect(at("linear-gradient(#f00, #0f0, #00f)")).toEqual([0, 50, 100]);
    expect(at("linear-gradient(#f00 10%, #0f0, #00f, #fff 70%)")).toEqual([10, 30, 50, 70]);
    expect(angleOf("to right")).toBe(90);
    expect(angleOf("0.25turn")).toBe(90);
    expect(angleOf("-45deg")).toBe(315);
    expect(angleOf("")).toBe(180);
  });

  it("leaves alone what it cannot show without changing it", () => {
    for (const css of [
      "linear-gradient(#fff, #000), linear-gradient(#f00, #00f)",
      "repeating-linear-gradient(#fff 0%, #000 10%)",
      "linear-gradient(#fff 10px, #000 40px)",
      "conic-gradient(#fff, #000)",
    ]) {
      expect(readFill("rgb(1, 2, 3)", css)).toEqual({ kind: "custom" });
    }
    expect(readFill("", 'url("/a.png")')).toEqual({ kind: "image" });
    expect(readFill("rgba(0, 0, 0, 0)", "none")).toEqual({ kind: "none" });
  });

  it("keeps opacity and survives the trip through hue, saturation and value", () => {
    expect(toCss(toColor("#11223380")!)).toBe("rgba(17, 34, 51, 0.502)");
    expect(toColor("2563EB")).toEqual({ r: 37, g: 99, b: 235, a: 1 });
    for (const [r, g, b] of [[37, 99, 235], [255, 0, 0], [0, 0, 0], [255, 255, 255], [12, 200, 90], [200, 30, 180]]) {
      const color = { r: r!, g: g!, b: b!, a: 0.4 };
      expect(fromHsv(toHsv(color), 0.4)).toEqual(color);
    }
    const stops = [
      { at: 0, color: { r: 0, g: 0, b: 0, a: 1 } },
      { at: 100, color: { r: 200, g: 100, b: 0, a: 0 } },
    ];
    expect(colorAt(stops, 50)).toEqual({ r: 100, g: 50, b: 0, a: 0.5 });
  });
});
