import { describe, expect, it } from "vitest";
import { exportChanges } from "@webmorph/code-exporter";
import { firstFamily, googleFontUrl } from "@webmorph/utils";
import {
  borderWidthCss,
  filterCss,
  FILTERS,
  insideCss,
  readBorder,
  readFilter,
  readInside,
  readShadow,
  SHADOWS,
  shadowCss,
  type ShadowKind,
} from "../../apps/extension/entrypoints/sidepanel/looks.js";

describe("design controls", () => {
  it("reads every shadow back as it was set, and calls others custom", () => {
    for (const kind of Object.keys(SHADOWS) as ShadowKind[]) {
      for (const strength of [1, 7, 33, 50, 99, 100]) {
        const shadow = { kind, strength, color: SHADOWS[kind].color };
        const [x, y, blur, spread] = shadowCss(shadow).split(" ");
        // The browser puts the color first
        expect(readShadow(`${shadow.color} ${x} ${y} ${blur} ${spread}`)).toEqual(shadow);
      }
    }
    expect(readShadow("none")).toBeNull();
    expect(readShadow("rgba(0, 0, 0, 0.1) 0px 1px 2px -1px")).toBe("custom");
    expect(readShadow("rgb(0, 0, 0) 0px 1px 2px 0px, rgb(0, 0, 0) 0px 4px 8px 0px")).toBe("custom");
  });

  it("changes one filter and keeps the rest", () => {
    const [blur, brightness] = FILTERS;
    const css = "brightness(1.2) drop-shadow(rgba(0, 0, 0, 0.5) 0px 1px 2px)";
    expect(readFilter(css, brightness)).toBe(120);
    expect(readFilter(css, blur)).toBe(0);
    expect(filterCss(css, blur, 50)).toBe(`${css} blur(10px)`);
    expect(filterCss(css, brightness, 100)).toBe("drop-shadow(rgba(0, 0, 0, 0.5) 0px 1px 2px)");
    expect(filterCss("blur(4px)", blur, 0)).toBe("none");
  });

  it("thickens only the sides of a border that are there", () => {
    const underline = {
      "border-width": "0px 0px 1px",
      "border-style": "none none solid",
      "border-color": "rgb(0, 0, 0) rgb(0, 0, 0) rgb(1, 2, 3)",
    };
    expect(readBorder(underline)).toEqual({ width: 1, style: "solid", color: "rgb(1, 2, 3)" });
    expect(borderWidthCss(underline, 4)).toBe("0px 0px 4px 0px");
    expect(borderWidthCss({ "border-width": "0px" }, 2)).toBe("2px 2px 2px 2px");
  });

  it("arranges along and across, whatever the direction", () => {
    expect(insideCss("row", "x", "center")).toEqual({ "justify-content": "center" });
    expect(insideCss("column", "x", "center")).toEqual({ "align-items": "center" });
    expect(insideCss("normal", "x", "end")).toMatchObject({ display: "flex", "align-items": "flex-end" });
    expect(readInside({ "justify-content": "flex-end" }, "row", "x")).toBe("end");
    expect(readInside({}, "normal", "x")).toBe("stretch");
  });

  it("knows Google's fonts, and puts them in exported CSS", () => {
    expect(firstFamily('"Open Sans", Arial')).toBe("Open Sans");
    expect(googleFontUrl("Arial, sans-serif")).toBeNull();
    expect(googleFontUrl('"Open Sans", sans-serif')).toContain("family=Open+Sans:");
    const operation = { type: "setStyle" as const, target: "h1", properties: { "font-family": "Lora, serif" }, important: false };
    const record = { operationId: "o", transactionId: "t", target: "h1", operation, timestamp: 0, status: "applied" as const, validationResult: { valid: true, errors: [], warnings: [] } };
    const css = exportChanges({
      format: "css",
      transactions: [{ transactionId: "t", source: "manual", label: "", url: "", timestamp: 0, operations: [record], status: "committed" }],
    });
    expect(JSON.stringify(css)).toMatch(/@import url.*family=Lora.*h1 \{/);
  });
});
