import React, { useEffect, useRef, useState } from "react";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, ChevronDown, ChevronUp } from "lucide-react";

const CHOICES: Record<string, string[]> = {
  display: ["block", "inline-block", "flex", "inline-flex", "grid", "inline", "none"],
  "flex-direction": ["row", "column", "row-reverse", "column-reverse"],
  "justify-content": ["normal", "flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"],
  "align-items": ["normal", "stretch", "flex-start", "center", "flex-end", "baseline"],
  overflow: ["visible", "hidden", "auto", "scroll", "clip"],
  "font-weight": ["300", "400", "500", "600", "700", "800", "900"],
  position: ["static", "relative", "absolute", "fixed", "sticky"],
};

const WEIGHT_NAMES: Record<string, string> = {
  "300": "Light",
  "400": "Regular",
  "500": "Medium",
  "600": "Semi-bold",
  "700": "Bold",
  "800": "Extra bold",
  "900": "Black",
};

/** Plain words for what CSS calls something else. */
const LABELS: Record<string, string> = {
  "font-weight": "Boldness",
  "line-height": "Line spacing",
  padding: "Space inside",
  margin: "Space outside",
};

const ALIGNMENTS = [
  { value: "left", Icon: AlignLeft },
  { value: "center", Icon: AlignCenter },
  { value: "right", Icon: AlignRight },
  { value: "justify", Icon: AlignJustify },
];

/** A bare number means something of its own here; everywhere else it is a size. */
const PLAIN_NUMBER_PROPS = new Set(["opacity", "line-height", "z-index"]);
/** Without a unit these are ratios, so one step is a tenth. */
const RATIO_PROPS = new Set(["opacity", "line-height"]);
const NUMBER = /^(-?\d*\.?\d+)([a-z%]*)$/;

function toLabel(prop: string): string {
  if (LABELS[prop]) return LABELS[prop];
  const words = prop.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type Commit = (prop: string, value: string) => void;

/** Typing 40 over 80px means 40px. */
function withUnit(prop: string, text: string, value: string): string {
  const unit = NUMBER.exec(value)?.[2] || (PLAIN_NUMBER_PROPS.has(prop) ? "" : "px");
  return Number(text) && NUMBER.exec(text)?.[2] === "" ? `${text}${unit}` : text;
}

/**
 * Commits on Enter or blur, and only when the value really changed.
 * Numbers also step with the arrow keys (Shift for 10); a run of steps commits once.
 */
function ValueInput({
  prop,
  value,
  compact,
  onTry,
  onCommit,
}: {
  prop: string;
  value: string;
  compact?: boolean;
  onTry?: Commit;
  onCommit: Commit;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typing = useRef(false);

  useEffect(() => {
    if (input.current && !timer.current && !typing.current) input.current.value = value;
  }, [value]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const commit = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    typing.current = false;
    if (!input.current) return;
    const next = withUnit(prop, input.current.value.trim(), value);
    input.current.value = next;
    if (next !== value) onCommit(prop, next);
  };
  const show = (text: string) => {
    const next = withUnit(prop, text.trim(), value);
    // Halfway through a word the page keeps the last thing that made sense
    if (next && CSS.supports(prop, next)) onTry?.(prop, next);
  };
  const step = (amount: number) => {
    const el = input.current;
    const match = el && NUMBER.exec(el.value.trim());
    if (!match) return;
    const size = !match[2] && RATIO_PROPS.has(prop) ? 0.1 : 1;
    el.value = `${Number((Number(match[1]) + amount * size).toFixed(2))}${match[2]}`;
    show(el.value);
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
        onInput={(e) => {
          typing.current = true;
          show(e.currentTarget.value);
        }}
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

interface FieldProps {
  /** Shows a value on the page while it is being typed. */
  onTry?: Commit;
  onCommit: Commit;
}

export function StyleField({ prop, value, onTry, onCommit }: FieldProps & { prop: string; value: string }): React.JSX.Element {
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
            <option key={c} value={c}>
              {(prop === "font-weight" && WEIGHT_NAMES[c]) || c}
            </option>
          ))}
        </select>
      ) : (
        <ValueInput prop={prop} value={value} onTry={onTry} onCommit={onCommit} />
      )}
    </label>
  );
}

export function StyleGrid({
  props,
  styles,
  onTry,
  onCommit,
}: FieldProps & {
  props: readonly string[];
  styles: Record<string, string>;
}): React.JSX.Element {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {props.map((prop) => (
        <StyleField key={prop} prop={prop} value={styles[prop] ?? ""} onTry={onTry} onCommit={onCommit} />
      ))}
    </div>
  );
}

const SIDES = ["top", "right", "bottom", "left"] as const;

/** Padding or margin as one row of four sides, optionally edited together. */
export function SpacingRow({
  name,
  styles,
  onTry,
  onCommit,
}: {
  name: "padding" | "margin";
  styles: Record<string, string>;
  onTry: (properties: Record<string, string>) => void;
  onCommit: (properties: Record<string, string>) => void;
}): React.JSX.Element {
  const [linked, setLinked] = useState(false);
  const sides = (prop: string, value: string) =>
    linked ? Object.fromEntries(SIDES.map((s) => [`${name}-${s}`, value])) : { [prop]: value };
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
              onTry={(prop, value) => onTry(sides(prop, value))}
              onCommit={(prop, value) => onCommit(sides(prop, value))}
            />
            <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">{toLabel(side)}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/** One piece of text of an element, shown on the page while it is typed and saved when the box is left. */
export function TextBox({
  text,
  label,
  onTry,
  onCommit,
}: {
  text: string;
  label: string;
  onTry: (text: string) => void;
  onCommit: (text: string) => void;
}): React.JSX.Element {
  const box = useRef<HTMLTextAreaElement>(null);
  const typing = useRef(false);
  useEffect(() => {
    if (box.current && !typing.current) box.current.value = text;
  }, [text]);
  return (
    <textarea
      ref={box}
      rows={text.length > 60 ? 3 : 1}
      aria-label={label}
      defaultValue={text}
      onInput={(e) => {
        typing.current = true;
        onTry(e.currentTarget.value);
      }}
      onBlur={(e) => {
        typing.current = false;
        if (e.target.value !== text) onCommit(e.target.value);
      }}
      className="wm-input"
    />
  );
}
