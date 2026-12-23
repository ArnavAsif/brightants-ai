import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { $, $$, clamp, whileVisible } from "../lib/dom.js";

const CODE = [
  "font-family: Anybody; font-weight: 800",
  "background: #fff1df; color: #0d2b33",
  "padding: 36px; gap: 16px",
  "border: 0; padding: 14px 24px",
  "order: 2; width: 48%",
  "font-size: 64px; line-height: 0.95",
  "animation: drift 3s ease-in-out infinite",
  "Eight tweaks. Same words, same links.",
];

export function start(): void {
  gsap.registerPlugin(ScrollTrigger);
  const section = $(".story");
  const site = $(".tern");
  const code = $(".story-code code");
  const buttons = $$(".story-steps button");
  const q = gsap.utils.selector(site);
  const size = (max: number, share: number) => () => clamp(site.clientWidth * share, 24, max);

  const show = (): void => {
    const step = clamp(Math.ceil(timeline.time() - 0.35) - 1, -1, 7);
    buttons.forEach((button, index) => button.toggleAttribute("aria-current", index === step));
    const text = CODE[step] ?? "Plain HTML, before the first tweak.";
    if (code.textContent !== text) code.textContent = text;
    site.classList.toggle("is-moving", timeline.time() > 6.4);
  };

  const timeline = gsap.timeline({ paused: true, defaults: { duration: 0.8, ease: "power2.inOut" }, onUpdate: show });
  timeline
    // 1 type
    .set(site, { fontFamily: '"Instrument Sans", sans-serif' }, 0.1)
    .set(q(".t-title, .t-nav b"), { fontFamily: "Anybody, sans-serif", fontWeight: 800 }, 0.1)
    .set(q(".t-nav span"), { textDecoration: "none" }, 0.1)
    .set(q(".t-btn"), { fontFamily: '"Instrument Sans", sans-serif', fontWeight: 650 }, 0.1)
    .to(q(".t-title"), { fontSize: size(40, 0.06), lineHeight: 1 }, 0.1)
    .to(q(".t-nav span"), { color: "#000000" }, 0.1)
    // 2 palette
    .to(site, { backgroundColor: "#fff1df", color: "#0d2b33" }, 1)
    .to(q(".t-nav span"), { color: "#0d2b33" }, 1)
    .to(q(".t-btn"), { backgroundColor: "#ed1c24", color: "#ffffff", borderColor: "#ed1c24" }, 1)
    .to(q(".t-pic svg"), { filter: "grayscale(0)" }, 1)
    .to(q(".t-card"), { backgroundColor: "#ffffff" }, 1)
    // 3 spacing
    .to(site, { padding: size(36, 0.05) }, 2)
    .to(q(".t-nav"), { gap: 22, paddingBottom: 18 }, 2)
    .to(q(".t-title, .t-lead"), { marginBottom: 18 }, 2)
    .to(q(".t-cards"), { gap: 14 }, 2)
    .to(q(".t-card"), { padding: 14 }, 2)
    // 4 buttons and cards
    .to(q(".t-btn"), { padding: "13px 22px", borderRadius: 0, fontSize: 16 }, 3)
    .to(q(".t-card"), { borderTopWidth: 5, borderColor: "#0d2b33", gap: 4 }, 3)
    // 5 picture
    .to(q(".t-top"), { paddingBottom: 0 }, 4)
    .to(q(".t-cards"), { marginTop: 24 }, 4)
    .to(q(".t-copy"), { width: "47%" }, 4)
    .to(q(".t-pic"), { left: "52%", width: "48%", height: "100%", bottom: 0 }, 4)
    // 6 hierarchy
    .to(q(".t-title"), { fontSize: size(66, 0.085), lineHeight: 0.95, letterSpacing: "-0.02em" }, 5)
    .to(q(".t-card b"), { fontSize: 14, color: "#ed1c24" }, 5)
    .to(q(".t-card span"), { fontSize: 19 }, 5)
    // 7 motion
    .fromTo(q(".t-boat"), { x: -70 }, { x: 40 }, 6)
    // 8 done
    .to(q(".t-sun"), { scale: 1.9, transformOrigin: "center" }, 7)
    .to(site, { backgroundColor: "#ffe3c2" }, 7);

  // The section is tall and its content sticky in CSS, so the page never moves by itself
  const media = gsap.matchMedia();
  media.add("(min-width: 901px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)", () => {
    const trigger = ScrollTrigger.create({ trigger: section, start: "top top", end: "bottom bottom", animation: timeline, scrub: 0.4 });
    const jump = (index: number) => (): void =>
      scrollTo({ top: trigger.start + ((index + 0.95) / 8) * (trigger.end - trigger.start), behavior: "smooth" });
    const jumps = buttons.map((_, index) => jump(index));
    buttons.forEach((button, index) => button.addEventListener("click", jumps[index]!));
    return () => buttons.forEach((button, index) => button.removeEventListener("click", jumps[index]!));
  });
  media.add("(max-width: 900px), (max-height: 619px), (prefers-reduced-motion: reduce)", () => {
    const quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const goes = buttons.map((_, index) => (): void => {
      gsap.to(timeline, { time: index + 0.95, duration: quick ? 0 : 0.9, ease: "none", overwrite: true });
    });
    buttons.forEach((button, index) => button.addEventListener("click", goes[index]!));
    return () => buttons.forEach((button, index) => button.removeEventListener("click", goes[index]!));
  });
  show();
  whileVisible(section, (visible) => site.classList.toggle("is-offscreen", !visible));
}
