import React, { useEffect, useRef, useState } from "react";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, ChevronDown, ChevronUp } from "lucide-react";
import { normalizeColorToHex } from "@webmorph/utils";

const CHOICES: Record<string, string[]> = {
  display: ["block", "inline-block", "flex", "inline-flex", "grid", "inline", "none"],
  "flex-direction": ["row", "column", "row-reverse", "column-reverse"],
  "justify-content": ["normal", "flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"],
  "align-items": ["normal", "stretch", "flex-start", "center", "flex-end", "baseline"],
  overflow: ["visible", "hidden", "auto", "scroll", "clip"],
  "font-weight": ["300", "400", "500", "600", "700", "800", "900"],
  position: ["static", "relative", "absolute", "fixed", "sticky"],
};

const ALIGNMENTS = [
  { value: "left", Icon: AlignLeft },
  { value: "center", Icon: AlignCenter },
  { value: "right", Icon: AlignRight },
  { value: "justify", Icon: AlignJustify },
];

const COLOR_PROPS = new Set(["color", "background-color"]);
/** Without a unit these are ratios, so one step is a tenth. */
const RATIO_PROPS = new Set(["opacity", "line-height"]);
const NUMBER = /^(-?\d*\.?\d+)([a-z%]*)$/;

function toLabel(prop: string): string {
  const words = prop.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function colorText(value: string): string {
  if (value === "transparent" || /^rgba\(.*,\s*0\)$/.test(value)) return "None";
  return /^rgb\(/.test(value) ? (normalizeColorToHex(value) ?? value) : value;
}

type Commit = (prop: string, value: string) => void;

/**
 * Commits on Enter or blur, and only when the value really changed.
 * Numbers also step with the arrow keys (Shift for 10); a run of steps commits once.
 */
function ValueInput({
  prop,
  value,
  compact,
  onCommit,
}: {
  prop: string;
  value: string;
  compact?: boolean;
  onCommit: Commit;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (input.current && !timer.current) input.current.value = value;
  }, [value]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const commit = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const next = input.current?.value.trim() ?? value;
    if (next !== value) onCommit(prop, next);
  };
  const step = (amount: number) => {
    const el = input.current;
    const match = el && NUMBER.exec(el.value.trim());
    if (!match) return;
    const size = !match[2] && RATIO_PROPS.has(prop) ? 0.1 : 1;
    el.value = `${Number((Number(match[1]) + amount * size).toFixed(2))}${match[2]}`;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(commit, 300);
  };

  return (
    <span className="group relative block min-w-0 flex-1">
      <input
        ref={input}
        defaultValue={value}
        title={value}
        className={`wm-input ${compact ? "px-1! text-center" : ""}`}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if ((e.key === "ArrowUp" || e.key === "ArrowDown") && NUMBER.test(e.currentTarget.value.trim())) {
            e.preventDefault();
            step((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
          }
        }}
      />
      {!compact && NUMBER.test(value) && (
        // Mouse shortcut only: the keyboard has the arrow keys
        <span aria-hidden="true" className="absolute inset-y-1 right-1 flex flex-col text-zinc-500 dark:text-zinc-400">
          {([1, -1] as const).map((dir) => {
            const Icon = dir > 0 ? ChevronUp : ChevronDown;
            return (
              <button
                key={dir}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.preventDefault();
                  step(dir * (e.shiftKey ? 10 : 1));
                }}
                className="grid w-5 flex-1 cursor-pointer place-items-center rounded hover:bg-blue-600/10 hover:text-blue-600 dark:hover:text-blue-300"
              >
                <Icon className="h-3 w-3" />
              </button>
            );
          })}
        </span>
      )}
    </span>
  );
}

function ColorInput({ prop, value, onCommit }: { prop: string; value: string; onCommit: Commit }): React.JSX.Element {
  const swatch = useRef<HTMLInputElement>(null);
  const text = colorText(value);

  // React maps onChange to "input", which fires on every pixel of a drag; "change" fires once on close
  useEffect(() => {
    const el = swatch.current;
    if (!el) return undefined;
    const commit = () => onCommit(prop, el.value);
    el.addEventListener("change", commit);
    return () => el.removeEventListener("change", commit);
  }, [prop, onCommit]);

  return (
    <span className="relative flex [&_.wm-input]:pl-8.5">
      <span
        className="absolute left-1.5 top-1.5 z-1 h-5 w-5 overflow-hidden rounded-md ring-1 ring-black/15 focus-within:ring-2 focus-within:ring-blue-500 dark:ring-white/25"
        style={{
          background:
            text === "None" ? "repeating-conic-gradient(#cfd6e4 0 25%, #ffffff 0 50%) 0 0 / 8px 8px" : value,
        }}
      >
        <input
          ref={swatch}
          key={value}
          type="color"
          aria-label={`Pick ${prop}`}
          defaultValue={normalizeColorToHex(value) ?? "#ffffff"}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
      <ValueInput prop={prop} value={text} onCommit={onCommit} />
    </span>
  );
}

export function StyleField({ prop, value, onCommit }: { prop: string; value: string; onCommit: Commit }): React.JSX.Element {
  const label = <span className="wm-label">{toLabel(prop)}</span>;

  if (prop === "text-align") {
    const current = value === "start" ? "left" : value === "end" ? "right" : value;
    return (
      <div className="min-w-0 space-y-1">
        {label}
        <div role="group" aria-label={toLabel(prop)} className="wm-seg h-8 gap-0! p-0.5! shadow-none! border border-(--line)">
          {ALIGNMENTS.map(({ value: option, Icon }) => (
            <button
              key={option}
              type="button"
              aria-label={toLabel(option)}
              title={toLabel(option)}
              aria-pressed={current === option}
              onClick={() => onCommit(prop, option)}
              className="h-full! px-0!"
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          ))}
        </div>
      </div>
    );
  }

  const choices = CHOICES[prop];
  return (
    <label className="block min-w-0 space-y-1">
      {label}
      {choices ? (
        <select className="wm-input" value={value} onChange={(e) => onCommit(prop, e.target.value)}>
          {!choices.includes(value) && <option value={value}>{value || "—"}</option>}
          {choices.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      ) : COLOR_PROPS.has(prop) ? (
        <ColorInput prop={prop} value={value} onCommit={onCommit} />
      ) : (
        <ValueInput prop={prop} value={value} onCommit={onCommit} />
      )}
    </label>
  );
}

export function StyleGrid({
  props,
  styles,
  onCommit,
}: {
  props: readonly string[];
  styles: Record<string, string>;
  onCommit: Commit;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {props.map((prop) => (
        <StyleField key={prop} prop={prop} value={styles[prop] ?? ""} onCommit={onCommit} />
      ))}
    </div>
  );
}

const SIDES = ["top", "right", "bottom", "left"] as const;

/** Padding or margin as one row of four sides, optionally edited together. */
export function SpacingRow({
  name,
  styles,
  onCommit,
}: {
  name: "padding" | "margin";
  styles: Record<string, string>;
  onCommit: (properties: Record<string, string>) => void;
}): React.JSX.Element {
  const [linked, setLinked] = useState(false);
  return (
    <div role="group" aria-label={toLabel(name)} className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="wm-label">{toLabel(name)}</span>
        <label className="wm-muted flex cursor-pointer items-center gap-1.5">
          All sides
          <input type="checkbox" className="wm-switch" checked={linked} onChange={(e) => setLinked(e.target.checked)} />
        </label>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {SIDES.map((side) => (
          <label key={side} className="min-w-0 space-y-0.5 text-center">
            <ValueInput
              compact
              prop={`${name}-${side}`}
              value={styles[`${name}-${side}`] ?? ""}
              onCommit={(prop, value) =>
                onCommit(linked ? Object.fromEntries(SIDES.map((s) => [`${name}-${s}`, value])) : { [prop]: value })
              }
            />
            <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">{toLabel(side)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
