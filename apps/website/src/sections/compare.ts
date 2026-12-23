import { $, choices, h, mount } from "../lib/dom.js";

/** Fixed markup of our own. Both halves use the same words; only the style sheet differs. */
const page = (brand: string, links: string[], title: string, text: string, button: string, art: string, foot: string[]): string => `
  <div class="demo-nav"><b>${brand}</b>${links.map((link) => `<span>${link}</span>`).join("")}</div>
  <div class="demo-copy"><p class="demo-title">${title}</p><p>${text}</p><span class="demo-btn">${button}</span></div>
  <div class="demo-art"><svg viewBox="0 0 400 320" aria-hidden="true">${art}</svg></div>
  <div class="demo-foot">${foot.map((item) => `<span>${item}</span>`).join("")}</div>`;

const DEMOS: Record<string, [className: string, html: string]> = {
  "Product page": [
    "demo-shop",
    page("Moss & Clay", ["Pots", "Care", "Bag (1)"], "The Olga pot, 18 cm", "Unglazed stoneware that lets roots breathe. Comes with a saucer and a card on how to water less.", "Add to bag, €32", `<path fill="#2f7d55" d="M196 150C150 120 120 70 130 20c44 14 66 60 66 130zM204 150c0-80 30-118 76-128 6 54-28 104-76 128zM198 150c-40-6-84-34-98-74 46 0 82 28 98 74zM202 150c30-44 66-62 104-58-14 36-54 58-104 58z"/><path fill="#c8643c" d="M118 150h164l-20 130H138z"/><path fill="#a84d29" d="M108 140h184v28H108zM120 280h160v14H120z"/>`, ["In stock", "Sent in two days", "30 days to return"]),
  ],
  "SaaS landing": [
    "demo-saas",
    page("Tidewater", ["Product", "Docs", "Log in"], "Know what broke before your customers do", "Tidewater watches every deploy and tells you which change moved the numbers.", "Start watching", `<path fill="#e4eefb" d="M20 30h360v260H20z"/><path fill="none" stroke="#015db8" stroke-width="7" d="M40 220l60-30 50 18 60-84 50 40 50-92 50 20"/><circle cx="310" cy="72" r="13" fill="#ed1c24"/><path fill="#0a1033" d="M250 18h120v32H250z"/><path fill="#fff" d="M262 30h70v7h-70z"/>`, ["Works with your logs", "Set up in an afternoon", "Export any time"]),
  ],
  Portfolio: [
    "demo-folio",
    page("Ines Falk", ["Work", "About", "Contact"], "Posters for loud rooms", "Graphic designer in Porto. I make things for concerts, theatres and one very patient bakery.", "See the posters", `<g transform="rotate(-7 130 160)"><path fill="#0a1033" d="M50 40h150v220H50z"/><circle cx="125" cy="130" r="54" fill="#ffe89f"/><path fill="#fff" d="M66 214h118v10H66zM66 232h70v10H66z"/></g><g transform="rotate(9 280 170)"><path fill="#ffe89f" d="M210 50h150v220H210z"/><path fill="#ed1c24" d="M210 50l150 220H210z"/><path fill="#0a1033" d="M300 70h44v44h-44z"/></g>`, ["Print", "Identity", "Lettering"]),
  ],
  "Local business": [
    "demo-biz",
    page("Brandt Roofing", ["Services", "Areas", "Call us"], "Roofs that sit out the storm", "A family crew of nine. We come and look for free, and we tell you when it can wait.", "Book a free visit", `<path fill="#2b2000" d="M30 170L200 40l170 130-22 24L200 82 52 194z"/><path fill="#fff" d="M80 186l120-92 120 92v104H80z"/><path fill="#ed1c24" d="M170 210h60v80h-60z"/><path fill="#8fc4ee" d="M104 210h40v36h-40zM256 210h40v36h-40z"/><path fill="#2b2000" d="M270 40h36v66l-36-28z"/>`, ["Repairs", "New roofs", "Gutters"]),
  ],
};

export function start(): void {
  const frame = mount("compare");
  const before = h("div");
  const after = h("div");
  const slider = h("input", { type: "range", min: 0, max: 100, value: 50, "aria-label": "Divide between before and after" });
  const cut = (): void => {
    frame.style.setProperty("--cut", `${slider.value}%`);
    slider.setAttribute("aria-valuetext", `${slider.value} percent before`);
  };
  slider.addEventListener("input", cut);
  frame.append(before, after, h("span", {}, "Before"), h("span", {}, "After"), slider, h("div", { class: "compare-knob", "aria-hidden": "true" }));

  const names = Object.keys(DEMOS);
  const show = (index: number): void => {
    const [className, html] = DEMOS[names[index]!]!;
    before.className = `demo ${className}`;
    after.className = `demo ${className} demo-after`;
    before.innerHTML = html;
    after.innerHTML = html;
    after.setAttribute("aria-hidden", "true");
    press(index);
  };
  const press = choices($(".compare-tabs"), names, show);
  show(0);
  cut();
}
