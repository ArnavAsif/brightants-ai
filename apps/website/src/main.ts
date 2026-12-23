import { $, $$, clamp, copyText, mount, reducedMotion } from "./lib/dom.js";
import "./lib/halden.js";
import { startEditMode } from "./sections/edit-mode.js";
import { startHero } from "./sections/hero.js";

startHero();
startEditMode();
startNav();
startVerbs();
startProviders();
startSteps();
startTrust();
startPointer();

for (const button of $$<HTMLButtonElement>("[data-copy]")) {
  button.addEventListener("click", () => void copyText(mount(button.dataset["copy"]!).textContent, button));
}

/** Heavier sections load when they come near, or once the page is idle, or at once for a link into the page. */
const LAZY: Record<string, () => Promise<{ start: () => void }>> = {
  ".story": () => import("./sections/story.js"),
  ".lab-type": () => import("./sections/type-lab.js"),
  ".lab-color": () => import("./sections/color-lab.js"),
  ".lab-canvas": () => import("./sections/canvas-lab.js"),
  ".lab-motion": () => import("./sections/motion-lab.js"),
  ".ai": () => import("./sections/ai.js"),
  ".compare": () => import("./sections/compare.js"),
  ".screens": () => import("./sections/screens.js"),
  ".codes": () => import("./sections/code.js"),
};
const pending = new Map(Object.entries(LAZY).map(([selector, load]) => [$<HTMLElement>(selector), load] as const));
const loadSection = (section: HTMLElement): void => {
  const load = pending.get(section);
  if (!load) return;
  pending.delete(section);
  near.unobserve(section);
  load()
    .then(({ start }) => start())
    .catch((error: unknown) => {
      console.error(error);
      const note = document.createElement("p");
      note.textContent = "This demo could not start. Reload the page to try again.";
      section.append(note);
    });
};
const near = new IntersectionObserver(
  (entries) => entries.filter((entry) => entry.isIntersecting).forEach((entry) => loadSection(entry.target as HTMLElement)),
  { rootMargin: "900px" },
);
for (const section of pending.keys()) near.observe(section);
const loadAll = (): void => [...pending.keys()].forEach(loadSection);
if (location.hash) loadAll();
else addEventListener("load", () => setTimeout(() => ("requestIdleCallback" in window ? requestIdleCallback(loadAll) : loadAll()), 2500));

function startNav(): void {
  const nav = $(".nav");
  const toggle = $(".nav-menu");
  const open = (state: boolean): void => {
    nav.toggleAttribute("data-open", state);
    toggle.setAttribute("aria-expanded", String(state));
    $("use", toggle).setAttribute("href", `/icons.svg#${state ? "x" : "menu"}`);
  };
  toggle.addEventListener("click", () => open(!nav.hasAttribute("data-open")));
  nav.addEventListener("click", (event) => {
    if ((event.target as Element).closest("a")) open(false);
  });
  addEventListener("keydown", (event) => {
    if (event.key === "Escape" && nav.hasAttribute("data-open")) {
      open(false);
      toggle.focus();
    }
  });
  const links = $$<HTMLAnchorElement>(".nav nav a[href^='#']");
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        const link = links.find((item) => item.hash === `#${target.id}`);
        if (isIntersecting) link?.setAttribute("aria-current", "true");
        else link?.removeAttribute("aria-current");
      }
    },
    { rootMargin: "-45% 0px -50%" },
  );
  for (const link of links) seen.observe($(link.hash));
}

function startVerbs(): void {
  const items = $$(".verb-list li");
  const show = (item: HTMLElement): void => items.forEach((other) => other.toggleAttribute("data-on", other === item));
  for (const item of items) {
    const button = $("button", item);
    const word = button.textContent;
    if (["animate", "undo"].includes(button.dataset["verb"]!)) {
      button.setAttribute("aria-label", word);
      button.replaceChildren(
        ...[...word].map((letter) => {
          const span = document.createElement("span");
          span.textContent = letter;
          return span;
        }),
      );
    }
    for (const event of ["pointerenter", "focus", "click"]) button.addEventListener(event, () => show(item));
  }
  show(items[0]!);
}

function startProviders(): void {
  const buttons = $$(".keys-names button");
  const pick = (picked: HTMLElement): void => {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button === picked));
    $(".route-to").textContent = picked.textContent;
    $(".route-note").textContent = picked.dataset["note"]!;
  };
  for (const button of buttons) button.addEventListener("click", () => pick(button));
  pick(buttons[0]!);
}

function startSteps(): void {
  const buttons = $$(".how-tabs button");
  const texts = $$(".how-text p");
  const show = (index: number): void => {
    $(".how-window").dataset["step"] = String(index + 1);
    buttons.forEach((button, at) => button.setAttribute("aria-pressed", String(at === index)));
    texts.forEach((text, at) => text.toggleAttribute("data-on", at === index));
  };
  buttons.forEach((button, index) => button.addEventListener("click", () => show(index)));
  show(0);
}

function startTrust(): void {
  const section = $(".trust");
  const button = $(".trust-demo .btn");
  button.addEventListener("click", () => {
    const edited = section.toggleAttribute("data-edited");
    $("span", button).textContent = edited ? "Reload the page" : "Edit this line";
    $("use", button).setAttribute("href", `/icons.svg#${edited ? "refresh-cw" : "pencil"}`);
    $(".trust-old").toggleAttribute("aria-hidden", edited);
    $(".trust-new").setAttribute("aria-hidden", String(!edited));
  });
}

/** Small reactions to a mouse or pen. Touch and reduced motion get none of them. */
function startPointer(): void {
  if (reducedMotion() || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  for (const cta of $$(".cta")) {
    cta.addEventListener("pointermove", (event) => {
      const rect = cta.getBoundingClientRect();
      const pull = (at: number, start: number, size: number): number => clamp(((at - start) / size - 0.5) * 14, -7, 7);
      cta.style.translate = `${pull(event.clientX, rect.left, rect.width)}px ${pull(event.clientY, rect.top, rect.height)}px`;
    });
    cta.addEventListener("pointerleave", () => cta.style.removeProperty("translate"));
  }
  const end = $(".end");
  const mark = $(".end-mark");
  const heading = $(".end h2");
  end.addEventListener("pointermove", (event) => {
    const x = event.clientX / innerWidth;
    mark.style.setProperty("--x", `${Math.round(x * 100)}%`);
    heading.style.setProperty("--pull", `${Math.round(92 + x * 16)}%`);
  });
  const hero = $(".hero");
  const tiles = $$(".tiles i");
  hero.addEventListener("pointermove", (event) => {
    tiles.forEach((tile, index) => {
      const depth = (index + 1) * 5;
      tile.style.translate = `${(event.clientX / innerWidth - 0.5) * depth}px ${(event.clientY / innerHeight - 0.5) * depth}px`;
    });
  });
}

