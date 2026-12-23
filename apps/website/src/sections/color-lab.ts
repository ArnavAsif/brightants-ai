import { contrast, readableOn } from "../lib/color.js";
import { $, $$, h, mount, textButton } from "../lib/dom.js";
import { buildFields } from "../lib/fields.js";
import { freshHalden } from "../lib/halden.js";
import { makeTheme, randomSeed, SEEDS, type Palette, type Theme } from "../lib/palette.js";
import { toCss } from "../lib/styles.js";

const ROLES: Record<keyof Palette, string> = { paper: "Background", soft: "Cards", accent: "Accent", ink: "Text", on: "Button text" };
const roles = Object.keys(ROLES) as (keyof Palette)[];
const THEMED = ".hero, .verbs, .ai, .trust";

export function start(): void {
  const section = $(".lab-color");
  const chips = $(".color-chips");
  const code = mount("color-code");
  const contrastNote = $(".color-contrast");
  const names = Object.keys(SEEDS);
  let picked = 0;
  let theme: Theme = makeTheme(SEEDS[names[0]!]!);
  let mode: keyof Theme = "light";
  let onPage = false;

  mount("color-preview").append(freshHalden());

  const buttons = names.map((name, index) => {
    const { light } = makeTheme(SEEDS[name]!);
    const button = h("button", { type: "button", onclick: () => choose(index) });
    for (const role of ["paper", "soft", "accent", "ink"] as const) {
      const stripe = h("i");
      stripe.style.background = light[role];
      button.append(stripe);
    }
    button.append(h("span", {}, name));
    return button;
  });
  chips.append(...buttons);

  const fields = buildFields(
    roles.map((role) => ({ type: "color", prop: role, label: ROLES[role] })),
    (role) => theme[mode][role as keyof Palette],
    (role, value) => {
      theme = { ...theme, [mode]: { ...theme[mode], [role]: value } };
      render();
    },
  );
  mount("color-roles").append(fields.el);

  const flip = textButton("moon", "Dark preview", () => {
    mode = mode === "light" ? "dark" : "light";
    refresh();
  });
  const fix = textButton("check", "Make text readable", () => {
    const now = theme[mode];
    theme = { ...theme, [mode]: { ...now, ink: readableOn(now.paper), on: readableOn(now.accent) } };
    refresh();
  });
  const apply = textButton("sparkles", "Use on this page", () => {
    onPage = !onPage;
    render();
  });
  mount("color-actions").append(
    textButton("shuffle", "Shuffle", () => {
      picked = -1;
      theme = makeTheme(randomSeed());
      refresh();
    }),
    flip,
    fix,
    textButton("rotate-ccw", "Reset", () => {
      onPage = false;
      mode = "light";
      choose(Math.max(picked, 0));
    }),
    apply,
  );

  function choose(index: number): void {
    picked = index;
    theme = makeTheme(SEEDS[names[index]!]!);
    refresh();
  }
  function refresh(): void {
    fields.sync();
    render();
  }
  function render(): void {
    const now = theme[mode];
    for (const role of roles) section.style.setProperty(`--c-${role}`, now[role]);
    section.dataset["mode"] = mode;
    buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(index === picked)));
    flip.querySelector("span")!.textContent = mode === "light" ? "Dark preview" : "Light preview";
    flip.querySelector("use")!.setAttribute("href", `/icons.svg#${mode === "light" ? "moon" : "sun"}`);

    const lowest = Math.min(contrast(now.ink, now.paper), contrast(now.ink, now.soft), contrast(now.on, now.accent));
    contrastNote.textContent = `Lowest text contrast ${lowest.toFixed(1)} to 1. ${lowest >= 4.5 ? "Easy to read." : "Hard to read: 4.5 is the usual minimum."}`;
    fix.hidden = lowest >= 4.5;

    const vars = (palette: Palette): Record<string, string> => Object.fromEntries(roles.map((role) => [`--${role}`, palette[role]]));
    code.textContent = `${toCss({ ":root": vars(theme.light) })}\n\n@media (prefers-color-scheme: dark) {\n${toCss({ ":root": vars(theme.dark) }).replace(/^/gm, "  ")}\n}`;

    apply.querySelector("span")!.textContent = onPage ? "Remove from this page" : "Use on this page";
    apply.setAttribute("aria-pressed", String(onPage));
    for (const el of $$(THEMED)) {
      el.classList.toggle("themed", onPage);
      for (const role of roles) {
        if (onPage) el.style.setProperty(`--c-${role}`, now[role]);
        else el.style.removeProperty(`--c-${role}`);
      }
    }
  }
  refresh();
}
