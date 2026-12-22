import { beforeEach, describe, expect, it } from "vitest";
import { PatchEngine, summarizeChanges } from "@webmorph/patch-engine";
import type { EditOperation } from "@webmorph/shared-schema";

let engine: PatchEngine;

function edit(...operations: EditOperation[]) {
  const tx = engine.executeTransaction(operations, { label: "test", source: "manual" });
  expect(tx.status).toBe("committed");
}
const style = (target: string, properties: Record<string, string>): EditOperation => ({
  type: "setStyle",
  target,
  properties,
  important: false,
});
const summary = () => summarizeChanges(engine).map(({ name, items }) => ({ name, items }));

describe("change report", () => {
  beforeEach(() => {
    document.head.innerHTML = `<style>h1 { font-size: 28px; color: rgb(0, 0, 0); }</style>`;
    document.body.innerHTML = `<section><h1>Hello</h1><p id="p">Text</p><ul><li id="a">A</li><li id="b">B</li><li id="c">C</li></ul></section>`;
    engine = new PatchEngine({ doc: document });
  });

  it("shows only the first and the last value, and leaves the edits on the page", () => {
    edit(style("h1", { "font-size": "32px" }));
    edit(style("h1", { "font-size": "40px", color: "rgb(255, 0, 0)" }));
    expect(summary()).toEqual([
      {
        name: "Heading “Hello”",
        items: [
          { label: "Font size", before: "28px", after: "40px" },
          { label: "Text color", before: "#000000", after: "#ff0000" },
        ],
      },
    ]);
    expect(getComputedStyle(document.querySelector("h1")!).fontSize).toBe("40px");
  });

  it("leaves out undone edits and edits that were put back by hand", () => {
    edit(style("h1", { "font-size": "40px" }));
    edit(style("h1", { "font-size": "28px" }));
    edit(style("#p", { color: "rgb(1, 2, 3)" }));
    engine.history.undo();
    expect(summary()).toEqual([]);
    expect(engine.history.canRedo()).toBe(true);
  });

  it("reports a new element once, and nothing for one that was added and removed again", () => {
    edit({ type: "insertElement", target: "h1", position: "after", tagName: "p", text: "New", attributes: {}, styles: {}, editorId: "n1" });
    edit(style("n1", { color: "rgb(1, 2, 3)" }));
    expect(summary()).toEqual([{ name: "Text “New”", items: [{ label: "New element", note: "Added" }] }]);
    edit({ type: "removeElement", target: "n1", softHide: false });
    expect(summary()).toEqual([]);
  });

  it("does not mistake the next sibling for a removed element", () => {
    edit(style("#b", { color: "rgb(1, 2, 3)" }));
    edit({ type: "removeElement", target: "#b", softHide: false });
    expect(summary()).toEqual([{ name: "List item “B”", items: [{ label: "Element", note: "Removed" }] }]);
  });

  it("keeps an element's id usable after its removal is undone", () => {
    const id = engine.registry.getOrAssignId(document.querySelector("#a")!);
    edit({ type: "removeElement", target: "#a", softHide: false });
    expect(engine.registry.getById(id)).toBeNull();
    engine.history.undo();
    expect(engine.registry.getById(id)?.id).toBe("a");
  });

  it("names phone-only styles by their screen", () => {
    edit({ type: "addResponsiveRule", target: "h1", breakpoint: "mobile-390", properties: { "font-size": "20px" } });
    expect(summary()[0]?.items).toEqual([{ label: "Font size on phone (390px)", after: "20px" }]);
  });
});
