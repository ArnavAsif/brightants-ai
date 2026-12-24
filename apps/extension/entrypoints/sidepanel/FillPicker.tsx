import React, { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Minus, Plus, RotateCw } from "lucide-react";
import type { RgbColor } from "@webmorph/utils";
import {
  angleOf,
  barCss,
  colorAt,
  fromHsv,
  gradientCss,
  readFill,
  sortStops,
  toColor,
  toCss,
  toHex,
  toHsv,
  type Fill,
  type Gradient,
} from "./fill.js";

const CHECKERS = "repeating-conic-gradient(#cfd6e4 0 25%, #ffffff 0 50%) 0 0 / 8px 8px";
const WHITE: RgbColor = { r: 255, g: 255, b: 255, a: 1 };
const FILL_TYPES = [
  { id: "solid", label: "Solid" },
  { id: "linear", label: "Linear" },
  { id: "radial", label: "Radial" },
] as const;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const over = (css: string): React.CSSProperties => ({ background: `linear-gradient(${css}, ${css}), ${CHECKERS}` });

/** A text box that commits on Enter or blur, and goes back to the real value when the text makes no sense. */
export function DraftInput({
  value,
  label,
  className = "",
  onTry,
  onCommit,
}: {
  value: string;
  label: string;
  className?: string;
  /** Runs with every key, for what can be shown before it is saved. */
  onTry?: (text: string) => void;
  /** False when the text could not be used. */
  onCommit: (text: string) => boolean;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const typing = useRef(false);
  useEffect(() => {
    if (input.current && !typing.current) input.current.value = value;
  }, [value]);
  const commit = () => {
    const el = input.current;
    typing.current = false;
    if (el && el.value.trim() !== value && !onCommit(el.value.trim())) el.value = value;
  };
  return (
    <input
      ref={input}
      defaultValue={value}
      aria-label={label}
      title={label}
      className={`wm-input ${className}`}
      onInput={(e) => {
        typing.current = true;
        onTry?.(e.currentTarget.value.trim());
      }}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && commit()}
    />
  );
}

function PercentInput({
  value,
  label,
  onTry,
  onCommit,
}: {
  value: number;
  label: string;
  onTry?: (value: number) => void;
  onCommit: (value: number) => void;
}): React.JSX.Element {
  return (
    <span className="w-11 shrink-0">
      <DraftInput
        value={`${Math.round(value)}%`}
        label={label}
        className="px-1! text-center"
        onTry={(text) => Number.isFinite(Number.parseFloat(text)) && onTry?.(clamp(Number.parseFloat(text), 0, 100))}
        onCommit={(text) => {
          const number = Number.parseFloat(text);
          if (Number.isFinite(number)) onCommit(clamp(number, 0, 100));
          return Number.isFinite(number);
        }}
      />
    </span>
  );
}

/** Hex code and opacity of one color. */
function ColorInputs({
  color,
  name,
  onTry,
  onCommit,
}: {
  color: RgbColor;
  name: string;
  onTry: (color: RgbColor) => void;
  onCommit: (color: RgbColor) => void;
}): React.JSX.Element {
  const read = (text: string): RgbColor | null => {
    const next = toColor(text);
    // A plain code says nothing about opacity, so that stays as it is
    return next && next.a === 1 && color.a > 0 ? { ...next, a: color.a } : next;
  };
  return (
    <>
      <span className="min-w-0 flex-1">
        <DraftInput
          value={toHex(color).slice(1).toUpperCase()}
          label={`${name} hex`}
          onTry={(text) => {
            const next = read(text);
            if (next) onTry(next);
          }}
          onCommit={(text) => {
            const next = read(text);
            if (next) onCommit(next);
            return Boolean(next);
          }}
        />
      </span>
      <PercentInput
        value={color.a * 100}
        label={`${name} opacity`}
        onTry={(a) => onTry({ ...color, a: a / 100 })}
        onCommit={(a) => onCommit({ ...color, a: a / 100 })}
      />
    </>
  );
}

/** Shade square, hue and opacity. `onChange` runs during a drag, `onCommit` once at its end. */
function ColorArea({
  color,
  onChange,
  onCommit,
}: {
  color: RgbColor;
  onChange: (color: RgbColor) => void;
  onCommit: (color: RgbColor) => void;
}): React.JSX.Element {
  // Kept here because grey and black have no hue of their own to read back
  const [hsv, setHsv] = useState(() => toHsv(color));
  const latest = useRef(color);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    latest.current = color;
    if (toHex(fromHsv(hsv, 1)) !== toHex(color)) {
      const next = toHsv(color);
      setHsv(next.s === 0 ? { ...next, h: hsv.h } : next);
    }
  }, [color]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const change = (nextHsv: typeof hsv, a = latest.current.a) => {
    setHsv(nextHsv);
    // Picking a shade for something see-through would otherwise show nothing
    const shadePicked = nextHsv !== hsv;
    latest.current = fromHsv(nextHsv, shadePicked && a === 0 ? 1 : a);
    onChange(latest.current);
  };
  const commit = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    onCommit(latest.current);
  };
  // A run of key presses becomes one step in the history
  const commitSoon = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(commit, 300);
  };
  const pick = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    change({
      ...hsv,
      s: clamp((e.clientX - box.left) / box.width, 0, 1),
      v: 1 - clamp((e.clientY - box.top) / box.height, 0, 1),
    });
  };
  const solid = toHex(fromHsv(hsv, 1));

  return (
    <div className="space-y-2.5">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Shade"
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        className="wm-focus relative h-32 touch-none rounded-xl"
        style={{
          cursor: "crosshair",
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && pick(e)}
        onPointerUp={commit}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.1 : 0.01;
          const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
          if (!move) return;
          e.preventDefault();
          change({ ...hsv, s: clamp(hsv.s + move[0]!, 0, 1), v: clamp(hsv.v + move[1]!, 0, 1) });
          commitSoon();
        }}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: solid }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={359}
        aria-label="Hue"
        className="wm-range"
        style={{ background: "linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
        value={Math.round(hsv.h)}
        onChange={(e) => change({ ...hsv, h: Number(e.target.value) })}
        onPointerUp={commit}
        onKeyUp={commitSoon}
      />
      <input
        type="range"
        min={0}
        max={100}
        aria-label="Opacity"
        className="wm-range"
        style={{ background: `linear-gradient(90deg, transparent, ${solid}), ${CHECKERS}` }}
        value={Math.round(color.a * 100)}
        onChange={(e) => change(hsv, Number(e.target.value) / 100)}
        onPointerUp={commit}
        onKeyUp={commitSoon}
      />
    </div>
  );
}

function GradientEditor({
  gradient,
  onChange,
  onCommit,
}: {
  gradient: Gradient;
  onChange: (gradient: Gradient) => void;
  onCommit: (gradient: Gradient) => void;
}): React.JSX.Element {
  const [picked, setPicked] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(gradient);
  latest.current = gradient;
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const { stops } = gradient;
  const index = Math.min(picked, stops.length - 1);
  const current = stops[index]!;

  const withStop = (i: number, patch: Partial<Gradient["stops"][number]>): Gradient => ({
    ...gradient,
    stops: stops.map((stop, j) => (j === i ? { ...stop, ...patch } : stop)),
  });
  /** Stops are kept in order between edits, so the picked one may get another number. */
  const commit = (next: Gradient, keep = next.stops[index]) => {
    if (timer.current) clearTimeout(timer.current);
    const sorted = sortStops(next.stops);
    setPicked(Math.max(0, keep ? sorted.indexOf(keep) : 0));
    onCommit({ ...next, stops: sorted });
  };
  const add = (at: number) => {
    const stop = { at: Math.round(at), color: colorAt(stops, at) };
    commit({ ...gradient, stops: [...stops, stop] }, stop);
  };
  const remove = (i: number) => {
    if (stops.length > 2) commit({ ...gradient, stops: stops.filter((_, j) => j !== i) }, stops[i === 0 ? 1 : i - 1]);
  };
  const placeOf = (clientX: number) => {
    const box = bar.current!.getBoundingClientRect();
    return clamp(((clientX - box.left) / box.width) * 100, 0, 100);
  };
  const widestGap = () => {
    const sorted = sortStops(stops);
    const gaps = sorted.slice(1).map((stop, i) => ({ size: stop.at - sorted[i]!.at, middle: (stop.at + sorted[i]!.at) / 2 }));
    return gaps.reduce((best, gap) => (gap.size > best.size ? gap : best)).middle;
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-1.5">
        {gradient.kind === "linear" ? (
          <label className="flex flex-1 items-center gap-2">
            <span className="wm-label">Angle</span>
            <span className="w-16">
              <DraftInput
                value={`${angleOf(gradient.prelude)}°`}
                label="Angle"
                className="px-1! text-center"
                onTry={(text) =>
                  Number.isFinite(Number.parseFloat(text)) &&
                  onChange({ ...gradient, prelude: `${Number.parseFloat(text)}deg` })
                }
                onCommit={(text) => {
                  const angle = Number.parseFloat(text);
                  if (Number.isFinite(angle)) commit({ ...gradient, prelude: `${angle}deg` });
                  return Number.isFinite(angle);
                }}
              />
            </span>
          </label>
        ) : (
          <span className="flex-1" />
        )}
        <button
          type="button"
          className="wm-action"
          title="Swap direction"
          aria-label="Swap direction"
          onClick={() =>
            commit({ ...gradient, stops: stops.map((stop) => ({ ...stop, at: 100 - stop.at })).reverse() })
          }
        >
          <ArrowLeftRight className="h-3.5 w-3.5" />
        </button>
        {gradient.kind === "linear" && (
          <button
            type="button"
            className="wm-action"
            title="Turn by 45°"
            aria-label="Turn by 45 degrees"
            onClick={() => commit({ ...gradient, prelude: `${(angleOf(gradient.prelude) + 45) % 360}deg` })}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="px-2.5 pt-8">
        <div
          ref={bar}
          title="Click to add a color"
          className="relative h-7 cursor-copy rounded-lg ring-1 ring-black/10 dark:ring-white/15"
          style={{ background: `${barCss(stops)}, ${CHECKERS}` }}
          onClick={(e) => e.target === e.currentTarget && add(placeOf(e.clientX))}
        >
          {stops.map((stop, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Color stop at ${Math.round(stop.at)}%`}
              aria-pressed={i === index}
              className="wm-stop"
              style={{ left: `${stop.at}%` }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setPicked(i);
              }}
              onPointerMove={(e) => {
                if (e.currentTarget.hasPointerCapture(e.pointerId) && e.movementX !== 0) {
                  onChange(withStop(i, { at: Math.round(placeOf(e.clientX)) }));
                }
              }}
              onPointerUp={() => commit(latest.current, latest.current.stops[i])}
              onKeyDown={(e) => {
                if (e.key === "Delete" || e.key === "Backspace") return remove(i);
                const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                if (!step) return;
                e.preventDefault();
                setPicked(i);
                onChange(withStop(i, { at: clamp(stop.at + step * (e.shiftKey ? 10 : 1), 0, 100) }));
                if (timer.current) clearTimeout(timer.current);
                timer.current = setTimeout(() => commit(latest.current, latest.current.stops[i]), 300);
              }}
            >
              <span style={over(toCss(stop.color))} />
            </button>
          ))}
        </div>
      </div>

      <ColorArea
        key={index}
        color={current.color}
        onChange={(color) => onChange(withStop(index, { color }))}
        onCommit={(color) => commit(withStop(index, { color }))}
      />

      <div className="flex items-center justify-between">
        <span className="wm-label">Stops</span>
        <button type="button" className="wm-action" title="Add a color" aria-label="Add a color" onClick={() => add(widestGap())}>
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <ul className="space-y-1.5">
        {stops.map((stop, i) => (
          <li
            key={i}
            onFocus={() => setPicked(i)}
            className={`flex items-center gap-1 rounded-xl p-1 [&_.wm-input]:px-1! [&_.wm-input]:text-center [&_.wm-input]:text-[11px]! ${i === index ? "bg-blue-600/10" : ""}`}
          >
            <PercentInput
              value={stop.at}
              label={`Stop ${i + 1} position`}
              onTry={(at) => onChange(withStop(i, { at }))}
              onCommit={(at) => {
                const next = withStop(i, { at });
                commit(next, next.stops[i]);
              }}
            />
            <button
              type="button"
              aria-label={`Edit stop ${i + 1}`}
              onClick={() => setPicked(i)}
              className="wm-focus h-5 w-5 shrink-0 rounded-md ring-1 ring-black/15 dark:ring-white/25"
              style={over(toCss(stop.color))}
            />
            <ColorInputs
              color={stop.color}
              name={`Stop ${i + 1}`}
              onTry={(color) => onChange(withStop(i, { color }))}
              onCommit={(color) => {
                const next = withStop(i, { color });
                commit(next, next.stops[i]);
              }}
            />
            <button
              type="button"
              className="wm-action disabled:opacity-35"
              disabled={stops.length <= 2}
              title="Remove this color"
              aria-label={`Remove stop ${i + 1}`}
              onClick={() => remove(i)}
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface FillFieldProps {
  label: string;
  /** "color" is the plain color in `prop`; "background" can also be a gradient. */
  kind: "color" | "background";
  prop?: string;
  styles: Record<string, string>;
  /** Changes with every edit, undo and redo. */
  revision: string;
  onCommit: (properties: Record<string, string>) => void;
  /** Shows a color while it is being dragged. */
  onTry?: (properties: Record<string, string>) => void;
  onEditImage?: () => void;
}

/** One color of an element as a row, which opens a picker under it. */
export function FillField({
  label,
  kind,
  prop = "background-color",
  styles,
  revision,
  onCommit,
  onTry,
  onEditImage,
}: FillFieldProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const image = kind === "background" ? (styles["background-image"] ?? "none") : "none";
  const saved = readFill(styles[prop] ?? "", image);
  const [draft, setDraft] = useState<Fill | null>(null);
  useEffect(() => setDraft(null), [revision, image, styles[prop]]);
  const fill = draft ?? saved;

  const toStyles = (next: Fill): Record<string, string> => {
    if (next.kind === "gradient") return { "background-image": gradientCss(next.gradient) };
    return {
      [prop]: next.kind === "solid" ? toCss(next.color) : "transparent",
      ...(image !== "none" ? { "background-image": "none" } : {}),
    };
  };
  const show = (next: Fill) => {
    setDraft(next);
    onTry?.(toStyles(next));
  };
  const commit = (next: Fill) => {
    setDraft(next);
    onCommit(toStyles(next));
  };
  /** Something to start from when the type changes. */
  const baseColor = (): RgbColor => {
    if (fill.kind === "solid") return fill.color;
    if (kind === "color") return toColor(styles[prop] ?? "") ?? { ...WHITE, a: 0 };
    if (fill.kind === "gradient") return (fill.gradient.stops.find(({ color }) => color.a > 0) ?? { color: WHITE }).color;
    const under = toColor(styles["background-color"] ?? "");
    return under && under.a > 0 ? under : WHITE;
  };
  const setType = (type: (typeof FILL_TYPES)[number]["id"]) => {
    if (type === "solid") return commit({ kind: "solid", color: baseColor() });
    const color = baseColor();
    const stops =
      fill.kind === "gradient"
        ? fill.gradient.stops
        : [
            { at: 0, color },
            { at: 100, color: { ...color, a: 0 } },
          ];
    commit({ kind: "gradient", gradient: { kind: type, prelude: type === "linear" ? "90deg" : "", stops } });
  };

  const type = fill.kind === "gradient" ? fill.gradient.kind : fill.kind;
  const names = { none: "None", image: "Image", custom: "Custom", linear: "Linear", radial: "Radial", solid: "" };
  const preview =
    fill.kind === "solid"
      ? over(toCss(fill.color))
      : fill.kind === "gradient"
        ? { background: `${gradientCss(fill.gradient)}, ${CHECKERS}` }
        : { background: CHECKERS };

  return (
    <div role="group" aria-label={label} className="space-y-1.5">
      <span className="wm-label">{label}</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Pick ${label.toLowerCase()}`}
          title={`Pick ${label.toLowerCase()}`}
          onClick={() => setOpen((v) => !v)}
          className="wm-focus h-8 w-8 shrink-0 rounded-[10px] ring-1 ring-black/15 dark:ring-white/25"
          style={preview}
        />
        {fill.kind === "solid" ? (
          <ColorInputs
            color={fill.color}
            name={label}
            onTry={(color) => onTry?.(toStyles({ kind: "solid", color }))}
            onCommit={(color) => commit({ kind: "solid", color })}
          />
        ) : (
          <button type="button" className="wm-input flex-1 cursor-pointer text-left" onClick={() => setOpen((v) => !v)}>
            {names[type]}
          </button>
        )}
        {kind === "background" &&
          (fill.kind === "none" ? (
            <button
              type="button"
              className="wm-action"
              title="Add a background"
              aria-label="Add a background"
              onClick={() => {
                setType("solid");
                setOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              className="wm-action"
              title="Make it transparent"
              aria-label="Make it transparent"
              onClick={() => commit({ kind: "none" })}
            >
              <Minus className="h-4 w-4" />
            </button>
          ))}
      </div>

      {open && (
        <div className="space-y-2.5 rounded-xl border border-(--line) bg-(--card) p-2.5">
          {kind === "background" && (
            <div role="group" aria-label="Fill type" className="wm-seg shadow-none!">
              {FILL_TYPES.map(({ id, label: name }) => (
                <button key={id} type="button" aria-pressed={type === id} onClick={() => type !== id && setType(id)}>
                  {name}
                </button>
              ))}
              {onEditImage && (
                <button type="button" aria-pressed={type === "image"} onClick={onEditImage}>
                  Image
                </button>
              )}
            </div>
          )}
          {fill.kind === "gradient" ? (
            <GradientEditor
              gradient={fill.gradient}
              onChange={(gradient) => show({ kind: "gradient", gradient })}
              onCommit={(gradient) => commit({ kind: "gradient", gradient })}
            />
          ) : fill.kind === "solid" || kind === "color" ? (
            <ColorArea
              color={baseColor()}
              onChange={(color) => show({ kind: "solid", color })}
              onCommit={(color) => commit({ kind: "solid", color })}
            />
          ) : (
            <p className="wm-muted">
              {fill.kind === "none"
                ? "Transparent. Pick a type to add a background."
                : fill.kind === "image"
                  ? "This element shows a picture. Another type takes its place."
                  : "This page uses a background that cannot be edited here. Another type takes its place."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
