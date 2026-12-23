import { exportChanges } from "@webmorph/code-exporter";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { contrast, oklch, rgbToHex } from "../../apps/website/src/lib/color.js";
import { frames, motionCss, MOTIONS } from "../../apps/website/src/lib/easing.js";
import { FORMATS, toExportInput } from "../../apps/website/src/lib/exports.js";
import { History } from "../../apps/website/src/lib/history.js";
import { copyNode, createNode, flatten, insertNode, nodesToHtml, parentOf, removeNode } from "../../apps/website/src/lib/nodes.js";
import { makeTheme, randomSeed, SEEDS } from "../../apps/website/src/lib/palette.js";
import { safeStyles, toCss } from "../../apps/website/src/lib/styles.js";

describe("website: history", () => {
  it("undoes, redoes and drops the redo list after a new change", () => {
    const history = new History(0, () => {});
    history.set(1);
    history.set(2);
    history.undo();
    expect(history.state).toBe(1);
    history.redo();
    expect(history.state).toBe(2);
    history.undo();
    history.set(5);
    expect(history.canRedo).toBe(false);
    history.undo();
    history.undo();
    history.undo();
    expect(history.state).toBe(0);
  });

  it("makes one step of a slider drag, but not of two drags with a pause", () => {
    let now = 0;
    const history = new History(0, () => {}, () => now);
    history.set(1, "size");
    now = 100;
    history.set(2, "size");
    now = 5000;
    history.set(3, "size");
    history.undo();
    expect(history.state).toBe(2);
    history.undo();
    expect(history.state).toBe(0);
  });
});

describe("website: styles", () => {
  it("lets through only known properties with plain values", () => {
    expect(
      safeStyles({
        color: "#ff0000",
        "font-size": "20px",
        "background-color": "url(https://evil.example/x)",
        "background-image": "url(x)",
        "font-family": "x; } body { display: none",
        position: "fixed",
        "border-radius": "expression(1)",
      }),
    ).toEqual({ color: "#ff0000", "font-size": "20px" });
  });

  it("writes css and leaves out empty rules", () => {
    expect(toCss({ ".a": { color: "#ff0000" }, ".b": {} })).toBe(".a {\n  color: #ff0000;\n}");
  });
});

describe("website: color", () => {
  it("measures contrast and converts colors", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(rgbToHex("rgb(1, 93, 184)")).toBe("#015db8");
    expect(rgbToHex("rgba(0, 0, 0, 0)")).toBeNull();
    expect(oklch(1, 0, 0)).toBe("#ffffff");
  });

  it("only offers palettes that can be read, shuffled ones too", () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const from of [...Object.values(SEEDS), ...Array.from({ length: 200 }, () => randomSeed(random))]) {
      for (const palette of Object.values(makeTheme(from))) {
        expect(contrast(palette.ink, palette.paper)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.ink, palette.soft)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(palette.on, palette.accent)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("website: motion", () => {
  it("writes the same start and end it plays", () => {
    for (const [name, motion] of Object.entries(MOTIONS)) {
      const css = motionCss(name.toLowerCase(), motion);
      const [from, to] = frames(motion);
      expect(css).toContain(`transform: ${from["transform"]}`);
      expect(css).toContain(`transform: ${to["transform"]}`);
      expect(css.split("{").length).toBe(css.split("}").length);
    }
  });
});

describe("website: canvas and export", () => {
  it("moves, copies and removes nodes without losing any", () => {
    const card = createNode("card");
    const badge = createNode("badge");
    let nodes = insertNode([card], badge, null, 0);
    nodes = insertNode(removeNode(nodes, badge.id), badge, card.id, 1);
    expect(parentOf(nodes, badge.id)?.id).toBe(card.id);
    expect(flatten(nodes)).toHaveLength(4);
    const copy = copyNode(nodes[0]!);
    expect(new Set([...flatten(nodes), ...flatten([copy])].map(({ id }) => id)).size).toBe(8);
    expect(() => insertNode(nodes, createNode("container"), card.id, 0)).toThrow();
  });

  const nasty = { ...createNode("heading"), text: `</h2><script>alert(1)</script> {{ x }} {% y %} "q" & {z}` };
  const design = [nasty, createNode("image"), createNode("divider"), createNode("card"), createNode("button")];

  it("writes typed text as text in every format", () => {
    expect(nodesToHtml(design, true)).not.toContain("<script>");
    for (const format of Object.values(FORMATS)) {
      const { content } = exportChanges(toExportInput(design, format, "MyDesign"));
      expect(content).not.toMatch(/<script>|\{\{ x|\{% y|\{z/);
    }
  });

  it("exports React and Next.js code that compiles", () => {
    for (const format of ["react-tsx", "nextjs"] as const) {
      const { content } = exportChanges(toExportInput(design, format, "MyDesign"));
      const { diagnostics } = ts.transpileModule(content, {
        reportDiagnostics: true,
        fileName: "MyDesign.tsx",
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext },
      });
      expect(diagnostics?.map(({ messageText }) => messageText)).toEqual([]);
      expect(content).toContain("backgroundColor");
    }
  });

  it("puts the styles into the css, vue, tailwind and liquid exports", () => {
    const get = (format: (typeof FORMATS)[keyof typeof FORMATS]) => exportChanges(toExportInput(design, format, "MyDesign")).content;
    expect(get("css")).toContain(".button {");
    expect(get("vue")).toMatch(/<style scoped>[\s\S]*\.button \{/);
    expect(get("tailwind")).toContain("bg-[#015db8]");
    expect(JSON.parse(get("shopify-liquid").match(/\{% schema %\}([\s\S]*)\{% endschema %\}/)![1]!)).toHaveProperty("settings");
  });
});
