import { $, choices, h, mount, reducedMotion, textButton } from "../lib/dom.js";
import { freshHalden, haldenTargets, PRESETS } from "../lib/halden.js";
import { FONTS } from "../lib/styles.js";
import { Surface, type Edits } from "../lib/surface.js";

const cards = (styles: Record<string, string>): Edits => Object.fromEntries(["card1", "card2", "card3"].map((id) => [id, { styles }]));

/** Prompt, the element it is about, and hand-made results to switch between. */
const PROMPTS: [prompt: string, target: string, versions: Edits[]][] = [
  ["Make this hero section more premium.", "hero", [
    {
      hero: { styles: { "background-color": "#17120d", color: "#f3e6d0" } },
      title: { styles: { "font-family": FONTS["Fraunces"]!, "font-weight": "350", "letter-spacing": "-1px" } },
      cta: { styles: { "background-color": "#d9b36c", color: "#17120d", "border-radius": "0px", "padding-inline": "28px" } },
      art: { styles: { "--lamp": "#d9b36c", "--glow": "0.26" } },
    },
    {
      hero: { styles: { "background-color": "#e9e4da", color: "#1d2a22" } },
      title: { styles: { "font-family": FONTS["Anybody"]!, "font-weight": "300", "letter-spacing": "-1px" } },
      cta: { styles: { "background-color": "#1d2a22", color: "#ffffff", "border-radius": "0px" } },
      art: { styles: { "--lamp": "#1d2a22", "--glow": "0.4" } },
    },
  ]],
  ["Redesign this button with a modern style.", "cta", [
    { cta: { styles: { "background-color": "#ed1c24", color: "#ffffff", "border-radius": "0px", "font-size": "19px", "padding-block": "17px", "padding-inline": "32px", "box-shadow": "7px 7px 0px #221a3a" } } },
    { cta: { styles: { "background-color": "#ffd36b", color: "#221a3a", "border-radius": "40px", "font-size": "18px", "font-weight": "700", "padding-block": "16px", "padding-inline": "30px" } } },
  ]],
  ["Turn this layout into a minimalist design.", "page", [
    {
      page: { styles: { "background-color": "#ffffff", color: "#111111" } },
      title: { styles: { "font-weight": "400", "letter-spacing": "-2px" } },
      cta: { styles: { "background-color": "#ffffff", color: "#111111", "padding-inline": "0px", "font-weight": "500" }, text: "See the lamps →" },
      art: { styles: { "--lamp": "#111111", "--glow": "0" } },
      ...cards({ "background-color": "#ffffff", color: "#111111", "padding-inline": "0px" }),
    },
    {
      page: { styles: { "background-color": "#f4f4f1", color: "#2a2a28" } },
      title: { styles: { "font-family": FONTS["Mono"]!, "font-weight": "400", "font-size": "44px", "letter-spacing": "-2px" } },
      lead: { styles: { "font-size": "14px" } },
      cta: { styles: { "background-color": "#2a2a28", "border-radius": "0px" } },
      art: { styles: { "--lamp": "#c9c9c2", "--glow": "0" } },
      ...cards({ "background-color": "#f4f4f1", "border-width": "1px", "border-color": "#c9c9c2", "border-radius": "0px" }),
    },
  ]],
  ["Create a colorful product card.", "card1", [
    {
      card1: { styles: { "background-color": "#ed1c24", color: "#ffffff", "border-radius": "18px", "padding-block": "20px" } },
      name1: { styles: { "font-family": FONTS["Anybody"]!, "font-size": "21px", "font-weight": "800" }, text: "Mora glows" },
      price1: { styles: { "font-size": "18px", "font-weight": "700", color: "#ffe89f" } },
    },
    {
      card1: { styles: { "background-color": "#bfe3ff", "border-radius": "0px", "border-width": "3px", "border-color": "#015db8", "box-shadow": "6px 6px 0px #015db8" } },
      name1: { styles: { "font-weight": "700", color: "#015db8" }, text: "Mora, now in blue" },
    },
  ]],
  ["Improve typography and spacing.", "title", [
    {
      title: { styles: { "font-family": FONTS["Anybody"]!, "font-weight": "800", "line-height": "0.95", "letter-spacing": "-1px" } },
      lead: { styles: { "font-size": "19px", "line-height": "1.55" } },
      hero: { styles: { "padding-block": "42px" } },
      ...cards({ "padding-block": "20px", "padding-inline": "20px" }),
    },
    {
      title: { styles: { "font-family": FONTS["Fraunces"]!, "font-weight": "600", "line-height": "1", "letter-spacing": "-1px" } },
      lead: { styles: { "font-family": FONTS["Fraunces"]!, "font-size": "20px", "line-height": "1.45" } },
      hero: { styles: { "padding-block": "36px" } },
    },
  ]],
  ["Make this section look more professional.", "hero", [
    {
      page: { styles: { "background-color": "#ffffff", color: "#0c2340" } },
      hero: { styles: { "background-color": "#e8f0f8" } },
      title: { styles: { "font-weight": "650" }, text: "Lighting for hotels and studios" },
      lead: { styles: {}, text: "Made to order in four weeks, with spare parts for every model we sell." },
      cta: { styles: { "background-color": "#0c4a8a", color: "#ffffff", "border-radius": "3px" }, text: "Request a quote" },
      art: { styles: { "--lamp": "#0c4a8a", "--glow": "0.1" } },
      ...cards({ "background-color": "#ffffff", "border-width": "1px", "border-color": "#c5d3e2" }),
    },
    { ...PRESETS["Print"] },
  ]],
];

export function start(): void {
  const stage = mount("ai-stage");
  stage.append(freshHalden());
  const typed = $(".ai-typed");
  const surface = new Surface(stage, haldenTargets($(".halden", stage)), () => sync());
  let current = 0;
  let version = 0;
  let before: Edits = {};
  let proposal: Edits | null = null;
  let run = 0;

  const apply = textButton("check", "Apply", () => {
    proposal = null;
    surface.select(null);
    sync();
  });
  const reject = textButton("x", "Reject", () => {
    if (!proposal) return;
    proposal = null;
    surface.history.set(before);
    surface.select(null);
  });
  const again = textButton("refresh-cw", "Other version", () => {
    version = (version + 1) % PROMPTS[current]![2].length;
    propose();
  });
  const compare = textButton("eye", "Show before", () => {
    showBefore(compare.getAttribute("aria-pressed") !== "true");
  });
  const restart = textButton("rotate-ccw", "Start over", () => {
    proposal = null;
    before = {};
    surface.select(null);
    surface.resetAll();
  });
  mount("ai-actions").append(apply, reject, again, compare, restart);
  const press = choices($(".ai-list"), PROMPTS.map(([prompt]) => prompt), (index) => void ask(index), "");

  function showBefore(on: boolean): void {
    if (!proposal) return;
    compare.setAttribute("aria-pressed", String(on));
    surface.history.set(on ? before : { ...before, ...proposal }, "compare");
  }
  function propose(): void {
    // An unanswered proposal is replaced, not stacked
    if (!proposal) before = surface.history.state;
    proposal = PROMPTS[current]![2][version]!;
    compare.setAttribute("aria-pressed", "false");
    stage.removeAttribute("data-busy");
    void stage.offsetWidth;
    stage.setAttribute("data-busy", "");
    setTimeout(() => stage.removeAttribute("data-busy"), 900);
    surface.history.set({ ...before, ...proposal });
  }
  async function ask(index: number): Promise<void> {
    const mine = ++run;
    current = index;
    version = 0;
    press(index);
    surface.select(surface.targets.find(({ id }) => id === PROMPTS[index]![1]) ?? null);
    const [prompt] = PROMPTS[index]!;
    if (reducedMotion()) typed.textContent = prompt;
    else {
      for (let at = 1; at <= prompt.length; at++) {
        typed.textContent = prompt.slice(0, at);
        await new Promise((resolve) => setTimeout(resolve, 18));
        if (mine !== run) return;
      }
    }
    propose();
  }
  function sync(): void {
    apply.disabled = reject.disabled = again.disabled = compare.disabled = !proposal;
    restart.disabled = Object.keys(surface.history.state).length === 0;
  }
  typed.textContent = "Pick a prompt.";
  stage.querySelector(".float-bar")?.remove();
  stage.append(h("span", { class: "sr" }, "Sample website that changes with the prompt"));
  sync();
}
