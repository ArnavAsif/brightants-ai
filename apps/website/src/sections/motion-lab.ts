import { $, choices, h, iconButton, mount, reducedMotion, whileVisible } from "../lib/dom.js";
import { EASINGS, frames, motionCss, MOTIONS, type Motion } from "../lib/easing.js";
import { buildFields, type Field } from "../lib/fields.js";

const range = (prop: keyof Motion, label: string, min: number, max: number, step = 1, unit = ""): Field => ({ type: "range", prop, label, min, max, step, unit });
const CONTROLS: readonly Field[] = [
  range("x", "Move X", -400, 400, 5, "px"),
  range("y", "Move Y", -300, 300, 5, "px"),
  range("rotate", "Rotate", -360, 360, 5, "deg"),
  range("scale", "Scale", 0, 2, 0.05),
  range("opacity", "Opacity", 0, 1, 0.05),
  range("radius", "Radius", 0, 104, 2, "px"),
  range("duration", "Duration", 100, 4000, 50, "ms"),
  range("delay", "Delay", 0, 2000, 50, "ms"),
  { type: "select", prop: "easing", label: "Easing", options: EASINGS },
  { type: "select", prop: "direction", label: "Direction", options: { Forward: "normal", Backward: "reverse", "Back and forth": "alternate" } },
  { type: "select", prop: "repeat", label: "Repeat", options: { Once: "1", Twice: "2", "Three times": "3", Forever: "infinite" } },
];
const NUMERIC = new Set(CONTROLS.filter((field) => field.type === "range").map((field) => field.prop));

export function start(): void {
  const subject = $(".motion-subject");
  const ghost = $(".motion-ghost");
  const code = mount("motion-code");
  const names = Object.keys(MOTIONS);
  let picked = names.indexOf("Floating");
  let motion = MOTIONS["Floating"]!;
  let animation: Animation | null = null;
  let ticking = 0;
  let visible = false;
  let wanted = !reducedMotion();

  const play = iconButton("pause", "Pause", () => {
    wanted = animation?.playState !== "running";
    if (wanted && animation?.playState === "finished") animation.currentTime = 0;
    update();
  });
  const time = h("input", { type: "range", min: 0, max: 1000, value: 0, "aria-label": "Position in the animation" });
  // One pass of the timeline. An endless animation has no end to show, so the slider covers one there and back
  const length = (): number => motion.delay + motion.duration * (motion.repeat === "infinite" ? 2 : Number(motion.repeat));
  time.addEventListener("input", () => {
    // Read first: update() moves the slider to where the animation is
    const at = (Number(time.value) / 1000) * length() * 0.9999;
    wanted = false;
    update();
    if (animation) animation.currentTime = at;
  });
  mount("motion-transport").append(
    play,
    iconButton("refresh-cw", "Replay", () => {
      wanted = true;
      build();
    }),
    time,
    iconButton("rotate-ccw", "Reset this preset", () => pick(Math.max(picked, 0))),
  );

  const fields = buildFields(
    CONTROLS,
    (prop) => String(motion[prop as keyof Motion]),
    (prop, value) => {
      motion = { ...motion, [prop]: NUMERIC.has(prop) ? parseFloat(value) : value };
      press(-1);
      build();
    },
  );
  mount("motion-controls").append(fields.el);
  const press = choices($(".motion-presets"), names, pick, "");

  function pick(index: number): void {
    picked = index;
    motion = MOTIONS[names[index]!]!;
    press(index);
    fields.sync();
    wanted = true;
    build();
  }
  function build(): void {
    animation?.cancel();
    const [from, to] = frames(motion);
    const camel = (styles: Record<string, string>): Keyframe =>
      Object.fromEntries(Object.entries(styles).map(([prop, value]) => [prop.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase()), value]));
    animation = subject.animate([camel(from), camel(to)], {
      duration: motion.duration,
      delay: motion.delay,
      easing: motion.easing,
      direction: motion.direction,
      iterations: motion.repeat === "infinite" ? Infinity : Number(motion.repeat),
      fill: "both",
    });
    animation.onfinish = update;
    Object.assign(ghost.style, { transform: from["transform"], borderRadius: from["border-radius"] });
    code.textContent = motionCss(picked < 0 ? "custom" : names[picked]!.toLowerCase(), motion);
    update();
  }
  function update(): void {
    if (!animation) return;
    if (wanted && visible && animation.playState !== "finished") animation.play();
    else if (animation.playState === "running") animation.pause();
    const running = animation.playState === "running";
    play.setAttribute("aria-label", running ? "Pause" : "Play");
    play.title = running ? "Pause" : "Play";
    play.querySelector("use")!.setAttribute("href", `/icons.svg#${running ? "pause" : "play"}`);
    cancelAnimationFrame(ticking);
    const tick = (): void => {
      time.value = String((((Number(animation?.currentTime) || 0) % (length() + 0.01)) / length()) * 1000);
      if (animation?.playState === "running") ticking = requestAnimationFrame(tick);
    };
    tick();
  }
  pick(picked);
  wanted = !reducedMotion();
  whileVisible($(".motion-stage"), (now) => {
    visible = now;
    update();
  });
}
