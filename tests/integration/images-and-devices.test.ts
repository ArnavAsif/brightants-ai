import { beforeEach, describe, expect, it } from "vitest";
import { detectLayoutAnomalies } from "@webmorph/layout-engine";
import { inspectElement } from "@webmorph/dom-engine";
import { PatchEngine } from "@webmorph/patch-engine";
import type { EditOperation } from "@webmorph/shared-schema";

const NEW_SRC = "data:image/webp;base64,UklGRg==";

function apply(engine: PatchEngine, operation: EditOperation) {
  return engine.executeTransaction([operation], { label: "test", source: "manual" });
}

function placeAt(selector: string, left: number, width: number): void {
  document.querySelector(selector)!.getBoundingClientRect = () => new DOMRect(left, 0, width, 100);
}

describe("changing images", () => {
  beforeEach(() => {
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  it("replaces the picture a <picture> element shows, and undo brings back every source", () => {
    document.body.innerHTML = `<picture><source srcset="/wide.avif"><img id="hero" src="/hero.jpg" srcset="/hero@2x.jpg 2x"></picture>`;
    const engine = new PatchEngine({ doc: document });
    apply(engine, { type: "replaceImage", target: "#hero", src: NEW_SRC });

    const img = document.querySelector("#hero")!;
    const source = document.querySelector("source")!;
    expect(img.getAttribute("src")).toBe(NEW_SRC);
    expect(img.hasAttribute("srcset")).toBe(false);
    expect(source.hasAttribute("srcset")).toBe(false);

    engine.history.undo();
    expect(img.getAttribute("src")).toBe("/hero.jpg");
    expect(img.getAttribute("srcset")).toBe("/hero@2x.jpg 2x");
    expect(source.getAttribute("srcset")).toBe("/wide.avif");
  });

  it("sets a background on an element that has no image, and undo leaves no trace", () => {
    document.body.innerHTML = `<section id="hero"><h1>Hi</h1></section>`;
    const engine = new PatchEngine({ doc: document });
    apply(engine, { type: "replaceImage", target: "#hero", src: NEW_SRC });

    const hero = document.querySelector<HTMLElement>("#hero")!;
    expect(hero.style.backgroundImage).toContain(NEW_SRC);
    expect(hero.style.backgroundSize).toBe("cover");

    engine.history.undo();
    expect(hero.style.backgroundImage).toBe("");
  });
});

describe("content of the selected element", () => {
  const textsOf = (engine: PatchEngine, selector: string) =>
    inspectElement(document.querySelector(selector)!, engine.registry).texts;

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="box"><h2>Title</h2><p>Body</p><img id="pic" src="/a.png"></div>
      <button id="buy"><svg><title>Cart</title></svg> <span>Buy</span> now</button>
      <div id="own">Only words</div>
      <p id="empty"></p>`;
  });

  it("shows text for what holds text, and none for containers and images", () => {
    const engine = new PatchEngine({ doc: document });
    const words = (selector: string) => textsOf(engine, selector).map(({ text }) => text);
    expect(words("#box")).toEqual([]);
    expect(words("#pic")).toEqual([]);
    expect(words("svg")).toEqual([]);
    expect(words("#buy")).toEqual(["Buy", "now"]);
    expect(words("#own")).toEqual(["Only words"]);
    expect(words("#empty")).toEqual([""]);
  });

  it("changes one piece of text and nothing around it", () => {
    const engine = new PatchEngine({ doc: document });
    const now = textsOf(engine, "#buy")[1]!;
    apply(engine, {
      type: "setText",
      target: now.editorId,
      text: "later",
      textIndex: now.index,
      preserveNestedMarkup: true,
    });
    const buy = document.querySelector("#buy")!;
    expect(buy.querySelector("span")!.textContent).toBe("Buy");
    expect(buy.querySelector("svg")).not.toBeNull();
    expect(buy.lastChild!.textContent).toBe(" later");
    engine.history.undo();
    expect(document.querySelector("#buy")!.lastChild!.textContent).toBe(" now");
  });

  it("puts a background behind a container without touching the image inside it", () => {
    const engine = new PatchEngine({ doc: document });
    apply(engine, { type: "replaceImage", target: "#box", src: NEW_SRC, asBackground: true });
    expect(document.querySelector<HTMLElement>("#box")!.style.backgroundImage).toContain(NEW_SRC);
    expect(document.querySelector("#pic")!.getAttribute("src")).toBe("/a.png");
  });
});

describe("device preview", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("lists an overflowing block once, and ignores its children and scrollable content", () => {
    document.body.innerHTML = `
      <div id="wide"><p id="child">text</p></div>
      <div id="scroller" style="overflow-x: auto"><div id="slide">slide</div></div>`;
    placeAt("#wide", 0, 900);
    placeAt("#child", 0, 880);
    placeAt("#scroller", 0, 390);
    placeAt("#slide", 400, 300);

    const overflow = detectLayoutAnomalies(document, 390).filter((a) => a.type === "horizontal-overflow");
    expect(overflow.map((a) => a.selector)).toEqual(["#wide"]);
  });

  it("lets a device-only style win over an inline edit on the live page, but exports it clean", () => {
    document.body.innerHTML = `<h1 id="title" style="font-size: 40px">Hi</h1>`;
    const engine = new PatchEngine({ doc: document });
    apply(engine, {
      type: "addResponsiveRule",
      target: "#title",
      breakpoint: "mobile-390",
      properties: { "font-size": "24px" },
    });
    const live = Array.from(document.querySelectorAll("style"), (s) => s.textContent).join("\n");
    expect(live).toMatch(/@media[^{]*390px[\s\S]*font-size: 24px !important/);
    expect(engine.responsiveEngine.generateCss()).not.toContain("!important");
  });
});
