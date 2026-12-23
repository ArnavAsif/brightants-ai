import { $, $$ } from "./dom.js";
import type { Edits, Kind, Target } from "./surface.js";
import { FONTS } from "./styles.js";

const PARTS: Record<string, [label: string, kind: Kind, selector: string]> = {
  title: ["Heading", "text", ".hero h1"],
  lead: ["Paragraph", "text", ".hero p"],
  cta: ["Button", "button", ".hero .button"],
  art: ["Lamp", "art", ".hero .art"],
  hero: ["Hero section", "box", ".hero"],
  brand: ["Shop name", "text", ".brand"],
  card1: ["Card 1", "box", ".card:nth-child(1)"],
  card2: ["Card 2", "box", ".card:nth-child(2)"],
  card3: ["Card 3", "box", ".card:nth-child(3)"],
  name1: ["Name 1", "text", ".card:nth-child(1) p"],
  name2: ["Name 2", "text", ".card:nth-child(2) p"],
  name3: ["Name 3", "text", ".card:nth-child(3) p"],
  price1: ["Price 1", "text", ".card:nth-child(1) .price"],
  price2: ["Price 2", "text", ".card:nth-child(2) .price"],
  price3: ["Price 3", "text", ".card:nth-child(3) .price"],
  page: ["Page", "box", "body"],
};

// Taken before the hero's editor starts, so every other section gets the shop as it was
const clean = $(".halden").cloneNode(true) as HTMLElement;
export const freshHalden = (): HTMLElement => clean.cloneNode(true) as HTMLElement;

export const haldenTargets = (root: HTMLElement): Target[] =>
  Object.entries(PARTS).map(([id, [label, kind, selector]]) => ({
    id,
    label,
    kind,
    selector,
    el: root.dataset["el"] === id ? root : ($$("[data-el]", root).find((el) => el.dataset["el"] === id) as HTMLElement),
  }));

const cards = (styles: Record<string, string>): Edits =>
  Object.fromEntries(["card1", "card2", "card3"].map((id) => [id, { styles }]));

export const PRESETS: Record<string, Edits> = {
  Poster: {
    page: { styles: { "background-color": "#ed1c24", color: "#fff4e0" } },
    title: { styles: { "font-family": FONTS["Anybody"]!, "font-weight": "850", "line-height": "0.9", "text-transform": "uppercase", "letter-spacing": "-1px" } },
    cta: { styles: { "background-color": "#ffe89f", color: "#5c0508", "border-radius": "0px" } },
    art: { styles: { "--lamp": "#ffe89f", "--glow": "0.3" } },
    ...cards({ "background-color": "#c3121a", color: "#fff4e0", "border-radius": "0px" }),
  },
  Print: {
    page: { styles: { "background-color": "#eef3ea", color: "#1d3326" } },
    title: { styles: { "font-family": FONTS["Fraunces"]!, "font-weight": "400", "letter-spacing": "-1px" } },
    brand: { styles: { "font-family": FONTS["Fraunces"]!, "font-weight": "600" } },
    cta: { styles: { "background-color": "#1d3326", color: "#ffffff", "border-radius": "40px", "padding-inline": "26px" } },
    art: { styles: { "--lamp": "#2f7d55" } },
    ...cards({ "background-color": "#eef3ea", color: "#1d3326", "border-width": "1px", "border-color": "#1d3326", "border-radius": "0px" }),
  },
  Night: {
    page: { styles: { "background-color": "#0d1430", color: "#ffe9bd" } },
    title: { styles: { "font-weight": "500" } },
    cta: { styles: { "background-color": "#ffd36b", color: "#0d1430", "border-radius": "10px" } },
    art: { styles: { "--lamp": "#ffd36b", "--glow": "0.32" } },
    ...cards({ "background-color": "#1a2450", color: "#ffe9bd", "border-radius": "14px" }),
  },
};
