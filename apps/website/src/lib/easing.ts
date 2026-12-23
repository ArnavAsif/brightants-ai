import { toCss } from "./styles.js";

export const EASINGS: Record<string, string> = {
  Smooth: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  "Ease in out": "ease-in-out",
  Linear: "linear",
  Overshoot: "cubic-bezier(0.34, 1.56, 0.64, 1)",
  Bounce: "linear(0, 0.063, 0.25, 0.563, 1 36.4%, 0.812, 0.75, 0.813, 1 72.7%, 0.953, 0.938, 0.953, 1 90.9%, 0.984, 1)",
  Elastic:
    "linear(0, 0.218 2.1%, 0.862 6.5%, 1.114, 1.296 10.7%, 1.37 12.9%, 1.362 14.5%, 1.032 21.8%, 0.891 25.9%, 0.869 27.8%, 0.907 32.4%, 1.012 38.3%, 1.046 43%, 0.996 53.3%, 0.984 58%, 1.001 68.1%, 1.006 72.2%, 1)",
};

/** Where the element starts. It always ends at rest. */
export interface Motion {
  x: number;
  y: number;
  rotate: number;
  scale: number;
  opacity: number;
  radius: number;
  reveal: number;
  duration: number;
  delay: number;
  easing: string;
  direction: PlaybackDirection;
  repeat: string;
}

export const REST: Motion = { x: 0, y: 0, rotate: 0, scale: 1, opacity: 1, radius: 18, reveal: 0, duration: 900, delay: 0, easing: EASINGS["Smooth"]!, direction: "normal", repeat: "1" };

export const MOTIONS: Record<string, Motion> = {
  Fade: { ...REST, opacity: 0 },
  Slide: { ...REST, x: -320, opacity: 0 },
  Bounce: { ...REST, y: -260, duration: 1300, easing: EASINGS["Bounce"]! },
  Scale: { ...REST, scale: 0.2, opacity: 0, easing: EASINGS["Overshoot"]! },
  Rotate: { ...REST, rotate: -180, scale: 0.6, radius: 104 },
  Floating: { ...REST, y: -35, rotate: 5, duration: 1800, easing: EASINGS["Ease in out"]!, direction: "alternate", repeat: "infinite" },
  Elastic: { ...REST, scale: 0.4, rotate: -20, duration: 1500, easing: EASINGS["Elastic"]! },
  Reveal: { ...REST, reveal: 100, y: 40, duration: 1000 },
};

export function frames(motion: Motion): [from: Record<string, string>, to: Record<string, string>] {
  const at = (m: Motion): Record<string, string> => ({
    transform: `translate(${m.x}px, ${m.y}px) rotate(${m.rotate}deg) scale(${m.scale})`,
    opacity: String(m.opacity),
    "border-radius": `${m.radius}px`,
    ...(motion.reveal ? { "clip-path": `inset(0 ${m.reveal}% 0 0)` } : {}),
  });
  return [at(motion), at(REST)];
}

export function motionCss(name: string, motion: Motion): string {
  const [from, to] = frames(motion);
  const indent = (text: string): string => text.replace(/^/gm, "  ");
  return `${toCss({
    ".element": {
      animation: `${name} ${motion.duration}ms ${motion.easing} ${motion.delay}ms ${motion.repeat} ${motion.direction} both`,
    },
  })}\n\n@keyframes ${name} {\n${indent(toCss({ from, to }).replace("\n\n", "\n"))}\n}\n\n@media (prefers-reduced-motion: reduce) {\n${indent(toCss({ ".element": { animation: "none" } }))}\n}`;
}
