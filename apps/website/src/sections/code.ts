import { exportChanges } from "@webmorph/code-exporter";
import { canvas, onCanvasChange } from "../lib/canvas-store.js";
import { $, choices, copyText, download, h, mount, textButton } from "../lib/dom.js";
import { FORMATS, toExportInput } from "../lib/exports.js";
import { buildFields, FIELDS } from "../lib/fields.js";
import { highlight } from "../lib/highlight.js";
import { drawNode } from "../lib/node-view.js";
import { createNode, type DesignNode } from "../lib/nodes.js";
import type { Styles } from "../lib/styles.js";

function firstCard(): DesignNode {
  const card = createNode("card");
  const button = createNode("button");
  const [title, body] = card.children!;
  return {
    ...card,
    styles: { ...card.styles, "background-color": "#ffe89f", "padding-block": "28px", "padding-inline": "28px" },
    children: [{ ...title!, text: "Night bus, 23:50" }, { ...body!, text: "Runs every weekend until the last concert lets out." }, { ...button, text: "Get a seat" }],
  };
}

export function start(): void {
  const output = $("#code-out code");
  const specimen = mount("code-specimen");
  let card = firstCard();
  let source = 0;
  let format = 0;
  const formats = Object.keys(FORMATS) as (keyof typeof FORMATS)[];

  // "title.color" is the color of the title, "color" that of the card
  const child = (key: string): number => ["title", "body", "button"].indexOf(key);
  const fields = buildFields(
    [
      { ...FIELDS.text, prop: "title.text", label: "Heading" },
      FIELDS.background,
      { ...FIELDS.color, prop: "title.color", label: "Heading color" },
      { ...FIELDS.background, prop: "button.background-color", label: "Button color" },
      { ...FIELDS.radius, max: 40 },
      { ...FIELDS.padY, label: "Padding", max: 60 },
    ],
    (path) => {
      const [key, prop] = path.split(".") as [string, string?];
      const node = prop ? card.children![child(key)]! : card;
      return (prop === "text" ? node.text : node.styles[prop ?? key]) ?? "";
    },
    (path, value) => {
      const [key, prop] = path.split(".") as [string, string?];
      if (prop) {
        const at = child(key);
        card = {
          ...card,
          children: card.children!.map((node, index) =>
            index !== at ? node : prop === "text" ? { ...node, text: value } : { ...node, styles: { ...node.styles, [prop]: value } },
          ),
        };
      } else {
        const both: Styles = key === "padding-block" ? { "padding-inline": value } : {};
        card = { ...card, styles: { ...card.styles, [key]: value, ...both } };
      }
      render();
    },
  );
  mount("code-controls").append(fields.el);

  const pressSource = choices($(".codes-source"), ["This card", "Your canvas"], (index) => {
    source = index;
    render();
  });
  const tabs = formats.map((name, index) =>
    h("button", { class: "btn", type: "button", role: "tab", "aria-controls": "code-out", onclick: () => pickFormat(index) }, name),
  );
  const tabList = $(".codes-tabs");
  tabList.append(...tabs);
  tabList.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    pickFormat((format + step + tabs.length) % tabs.length);
    tabs[format]!.focus();
  });
  function pickFormat(index: number): void {
    format = index;
    render();
  }

  const artifact = () =>
    exportChanges(toExportInput(source === 0 ? [card] : canvas.state, FORMATS[formats[format]!], source === 0 ? "NightBusCard" : "MyDesign"));
  const copy = textButton("copy", "Copy code", () => void copyText(artifact().content, copy));
  mount("code-actions").append(
    copy,
    textButton("download", "Download file", () => {
      const { filename, content, mimeType } = artifact();
      download(filename.split("/").at(-1)!, content, mimeType);
    }),
  );

  let queued = 0;
  function render(): void {
    cancelAnimationFrame(queued);
    queued = requestAnimationFrame(() => {
      pressSource(source);
      tabs.forEach((tab, index) => {
        tab.setAttribute("aria-selected", String(index === format));
        tab.tabIndex = index === format ? 0 : -1;
      });
      fields.el.hidden = source === 1;
      specimen.replaceChildren(h("div", {}, ...(source === 0 ? [card] : canvas.state).map((node) => drawNode(node))));
      highlight(output, artifact().content);
    });
  }
  onCanvasChange(() => source === 1 && render());
  render();
}
