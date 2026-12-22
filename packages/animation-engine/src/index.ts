import type { BundledBehaviorKind } from "@webmorph/shared-schema";

export interface ExistingAnimationInfo {
  librariesDetected: Array<{
    name: "CSS" | "Web Animations API" | "GSAP" | "Framer Motion" | "AOS" | "Lottie";
    editableLevel: "direct-css" | "observable-only";
    note: string;
  }>;
  activeWebAnimations: number;
  hasAosElements: boolean;
  hasLottiePlayers: boolean;
}

export interface AnimationSpec {
  preset:
    | "fade-in"
    | "slide-up"
    | "slide-down"
    | "slide-left"
    | "slide-right"
    | "scale-in"
    | "rotate-in"
    | "hover-lift"
    | "scroll-reveal"
    | "stagger"
    | "parallax"
    | "sticky"
    | "custom";
  durationMs: number;
  delayMs: number;
  easing: string;
  iterations: number | "infinite";
  direction: "normal" | "reverse" | "alternate" | "alternate-reverse";
  fillMode: "none" | "forwards" | "backwards" | "both";
  trigger: "load" | "hover" | "focus" | "scroll" | "click";
  transformOrigin?: string;
  respectReducedMotion?: boolean;
}

const KEYFRAMES_CSS = `
@keyframes wm-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes wm-slide-up { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
@keyframes wm-slide-down { from { opacity: 0; transform: translateY(-20px); } to { opacity: 1; transform: translateY(0); } }
@keyframes wm-slide-left { from { opacity: 0; transform: translateX(24px); } to { opacity: 1; transform: translateX(0); } }
@keyframes wm-slide-right { from { opacity: 0; transform: translateX(-24px); } to { opacity: 1; transform: translateX(0); } }
@keyframes wm-scale-in { from { opacity: 0; transform: scale(0.94); } to { opacity: 1; transform: scale(1); } }
@keyframes wm-rotate-in { from { opacity: 0; transform: rotate(-4deg) scale(0.96); } to { opacity: 1; transform: rotate(0) scale(1); } }
.wm-hover-lift { transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 220ms ease; }
.wm-hover-lift:hover { transform: translateY(-3px); }
.wm-scroll-hidden { opacity: 0; transform: translateY(18px); }
.wm-scroll-visible { opacity: 1; transform: translateY(0); transition: opacity 480ms cubic-bezier(0.22, 1, 0.36, 1), transform 480ms cubic-bezier(0.22, 1, 0.36, 1); }
@media (prefers-reduced-motion: reduce) {
  .wm-anim-reduced, .wm-scroll-hidden, .wm-scroll-visible, .wm-hover-lift {
    animation: none !important;
    transition: none !important;
    transform: none !important;
    opacity: 1 !important;
  }
}
`;

export function detectExistingAnimations(doc: Document): ExistingAnimationInfo {
  const libs: ExistingAnimationInfo["librariesDetected"] = [];
  const win = doc.defaultView as Record<string, unknown> | null;

  libs.push({
    name: "CSS",
    editableLevel: "direct-css",
    note: "CSS transitions and keyframes can be edited directly.",
  });

  let activeWebAnimations = 0;
  try {
    if (typeof doc.getAnimations === "function") {
      activeWebAnimations = doc.getAnimations().length;
      if (activeWebAnimations > 0) {
        libs.push({
          name: "Web Animations API",
          editableLevel: "observable-only",
          note: `${activeWebAnimations} active WAAPI animation(s) detected; timelines preserved intact.`,
        });
      }
    }
  } catch {
    // happy-dom/older engines
  }

  if (win && ("gsap" in win || "TweenMax" in win || "ScrollTrigger" in win)) {
    libs.push({
      name: "GSAP",
      editableLevel: "observable-only",
      note: "GSAP runtime detected. Existing timelines are preserved; source-level timeline edits require source sync.",
    });
  }

  if (doc.querySelector("[data-framer-appear-id], [data-projection-id]")) {
    libs.push({
      name: "Framer Motion",
      editableLevel: "observable-only",
      note: "Framer Motion projection attributes detected; existing React animation props are preserved.",
    });
  }

  const hasAosElements = Boolean(doc.querySelector("[data-aos]"));
  if (hasAosElements || (win && "AOS" in win)) {
    libs.push({
      name: "AOS",
      editableLevel: "observable-only",
      note: "Animate On Scroll (data-aos) attributes detected.",
    });
  }

  const hasLottiePlayers = Boolean(doc.querySelector("lottie-player, dotlottie-player"));
  if (hasLottiePlayers || (win && "lottie" in win)) {
    libs.push({
      name: "Lottie",
      editableLevel: "observable-only",
      note: "Lottie player detected; container layout/styling is editable without restarting playback.",
    });
  }

  return {
    librariesDetected: libs,
    activeWebAnimations,
    hasAosElements,
    hasLottiePlayers,
  };
}

export class AnimationEngine {
  private styleId = "webmorph-ai-animations";
  private cleanupFns: Array<() => void> = [];
  private observers: IntersectionObserver[] = [];

  ensureKeyframesSheet(doc: Document): void {
    if (doc.getElementById(this.styleId)) return;
    const style = doc.createElement("style");
    style.id = this.styleId;
    style.setAttribute("data-webmorph-ui", "true");
    style.textContent = KEYFRAMES_CSS;
    (doc.head ?? doc.documentElement).appendChild(style);
  }

  applyAnimation(el: Element, spec: AnimationSpec): { cleanup: () => void; cssSummary: string } {
    const doc = el.ownerDocument;
    this.ensureKeyframesSheet(doc);

    if (!(el instanceof HTMLElement || el instanceof SVGElement)) {
      return { cleanup: () => {}, cssSummary: "" };
    }

    const prevAnim = el.style.animation;
    const prevTransformOrigin = el.style.transformOrigin;
    const prevPosition = el.style.position;
    const prevTop = el.style.top;

    if (spec.respectReducedMotion !== false) {
      el.classList.add("wm-anim-reduced");
    }
    if (spec.transformOrigin) {
      el.style.transformOrigin = spec.transformOrigin;
    }

    if (spec.preset === "sticky") {
      el.style.position = "sticky";
      el.style.top = "0px";
      const cleanup = () => {
        el.style.position = prevPosition;
        el.style.top = prevTop;
        el.classList.remove("wm-anim-reduced");
      };
      this.cleanupFns.push(cleanup);
      return { cleanup, cssSummary: "position: sticky; top: 0px;" };
    }

    if (spec.preset === "hover-lift" || spec.trigger === "hover") {
      el.classList.add("wm-hover-lift");
      const cleanup = () => {
        el.classList.remove("wm-hover-lift", "wm-anim-reduced");
      };
      this.cleanupFns.push(cleanup);
      return { cleanup, cssSummary: "class: wm-hover-lift" };
    }

    if (spec.preset === "scroll-reveal" || spec.trigger === "scroll") {
      const cleanup = this.attachBundledBehavior(el, "scroll-reveal");
      return { cleanup, cssSummary: "behavior: scroll-reveal" };
    }

    if (spec.preset === "stagger") {
      const cleanup = this.attachBundledBehavior(el, "stagger-reveal", { delayStepMs: 80 });
      return { cleanup, cssSummary: "behavior: stagger-reveal" };
    }

    if (spec.preset === "parallax") {
      const cleanup = this.attachBundledBehavior(el, "parallax", { speed: 0.15 });
      return { cleanup, cssSummary: "behavior: parallax" };
    }

    const keyframeMap: Record<string, string> = {
      "fade-in": "wm-fade-in",
      "slide-up": "wm-slide-up",
      "slide-down": "wm-slide-down",
      "slide-left": "wm-slide-left",
      "slide-right": "wm-slide-right",
      "scale-in": "wm-scale-in",
      "rotate-in": "wm-rotate-in",
      custom: "wm-fade-in",
    };

    const keyframe = keyframeMap[spec.preset] ?? "wm-fade-in";
    const iter = spec.iterations === "infinite" ? "infinite" : String(spec.iterations);
    const value = `${keyframe} ${spec.durationMs}ms ${spec.easing} ${spec.delayMs}ms ${iter} ${spec.direction} ${spec.fillMode}`;
    el.style.animation = value;

    const cleanup = () => {
      el.style.animation = prevAnim;
      el.style.transformOrigin = prevTransformOrigin;
      el.classList.remove("wm-anim-reduced");
    };
    this.cleanupFns.push(cleanup);
    return { cleanup, cssSummary: `animation: ${value};` };
  }

  /**
   * Secure, bundled interactive & motion behaviors. Zero eval(), zero remote code.
   */
  attachBundledBehavior(
    el: Element,
    behavior: BundledBehaviorKind,
    options: Record<string, string | number | boolean> = {},
  ): () => void {
    const doc = el.ownerDocument;
    this.ensureKeyframesSheet(doc);
    el.setAttribute("data-webmorph-behavior", behavior);

    switch (behavior) {
      case "accordion": {
        const onClick = (ev: Event) => {
          const trigger = (ev.target as Element | null)?.closest("[data-wm-accordion-trigger]");
          if (!trigger || !el.contains(trigger)) return;
          const item = trigger.closest("[data-wm-accordion-item]");
          const panel = item?.querySelector("[data-wm-accordion-panel]") as HTMLElement | null;
          if (!panel) return;
          const isOpen = trigger.getAttribute("aria-expanded") === "true";
          trigger.setAttribute("aria-expanded", String(!isOpen));
          panel.hidden = isOpen;
        };
        el.addEventListener("click", onClick);
        const cleanup = () => {
          el.removeEventListener("click", onClick);
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }

      case "tabs": {
        const onClick = (ev: Event) => {
          const tab = (ev.target as Element | null)?.closest('[role="tab"]');
          if (!tab || !el.contains(tab)) return;
          const targetId = tab.getAttribute("aria-controls");
          for (const t of Array.from(el.querySelectorAll('[role="tab"]'))) {
            const active = t === tab;
            t.setAttribute("aria-selected", String(active));
          }
          for (const p of Array.from(el.querySelectorAll('[role="tabpanel"]'))) {
            (p as HTMLElement).hidden = p.id !== targetId;
          }
        };
        el.addEventListener("click", onClick);
        const cleanup = () => {
          el.removeEventListener("click", onClick);
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }

      case "scroll-reveal": {
        if (typeof IntersectionObserver === "undefined") {
          el.classList.add("wm-scroll-visible");
          return () => el.classList.remove("wm-scroll-visible");
        }
        el.classList.add("wm-scroll-hidden");
        const observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              if (entry.isIntersecting) {
                entry.target.classList.remove("wm-scroll-hidden");
                entry.target.classList.add("wm-scroll-visible");
                observer.unobserve(entry.target);
              }
            }
          },
          { threshold: 0.1 },
        );
        observer.observe(el);
        this.observers.push(observer);
        const cleanup = () => {
          observer.disconnect();
          el.classList.remove("wm-scroll-hidden", "wm-scroll-visible");
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }

      case "stagger-reveal": {
        const delayStep = Number(options["delayStepMs"] ?? 80);
        const children = Array.from(el.children);
        children.forEach((child, index) => {
          if (child instanceof HTMLElement) {
            child.style.animation = `wm-slide-up 420ms cubic-bezier(0.22, 1, 0.36, 1) ${index * delayStep}ms both`;
          }
        });
        const cleanup = () => {
          children.forEach((child) => {
            if (child instanceof HTMLElement) child.style.animation = "";
          });
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }

      case "parallax": {
        const speed = Number(options["speed"] ?? 0.12);
        const win = doc.defaultView;
        if (!win || !(el instanceof HTMLElement)) return () => {};
        const prevTransform = el.style.transform;
        let rafId = 0;
        const onScroll = () => {
          if (rafId) return;
          rafId = win.requestAnimationFrame(() => {
            rafId = 0;
            const offset = Math.round(win.scrollY * speed);
            el.style.transform = `translate3d(0, ${offset}px, 0)`;
          });
        };
        win.addEventListener("scroll", onScroll, { passive: true });
        const cleanup = () => {
          win.removeEventListener("scroll", onScroll);
          if (rafId) win.cancelAnimationFrame(rafId);
          el.style.transform = prevTransform;
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }

      case "sticky-header": {
        if (!(el instanceof HTMLElement)) return () => {};
        const prevPos = el.style.position;
        const prevTop = el.style.top;
        const prevZ = el.style.zIndex;
        el.style.position = "sticky";
        el.style.top = "0px";
        el.style.zIndex = String(options["zIndex"] ?? 100);
        const cleanup = () => {
          el.style.position = prevPos;
          el.style.top = prevTop;
          el.style.zIndex = prevZ;
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }

      case "smooth-scroll": {
        const onClick = (ev: Event) => {
          const anchor = (ev.target as Element | null)?.closest('a[href^="#"]');
          if (!anchor) return;
          const id = anchor.getAttribute("href")?.slice(1);
          const target = id ? doc.getElementById(id) : null;
          if (target) {
            ev.preventDefault();
            target.scrollIntoView({ behavior: "smooth" });
          }
        };
        el.addEventListener("click", onClick);
        const cleanup = () => {
          el.removeEventListener("click", onClick);
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }

      case "modal-toggle":
      case "dropdown-toggle": {
        const onClick = (ev: Event) => {
          const trigger = (ev.target as Element | null)?.closest("[data-wm-toggle-trigger]");
          if (!trigger || !el.contains(trigger)) return;
          const panel = el.querySelector("[data-wm-toggle-panel]") as HTMLElement | null;
          if (!panel) return;
          const nextHidden = !panel.hidden;
          panel.hidden = nextHidden;
          trigger.setAttribute("aria-expanded", String(!nextHidden));
        };
        el.addEventListener("click", onClick);
        const cleanup = () => {
          el.removeEventListener("click", onClick);
          el.removeAttribute("data-webmorph-behavior");
        };
        this.cleanupFns.push(cleanup);
        return cleanup;
      }
    }
  }

  destroy(doc?: Document): void {
    for (const fn of this.cleanupFns) {
      try {
        fn();
      } catch {
        // ignore
      }
    }
    this.cleanupFns = [];
    for (const obs of this.observers) obs.disconnect();
    this.observers = [];
    if (doc) doc.getElementById(this.styleId)?.remove();
  }
}
