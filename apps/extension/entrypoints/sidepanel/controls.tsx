import React, { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { DraftInput } from "./FillPicker.js";

/** A slider with its number next to it. `onTry` runs while it moves, `onCommit` once at the end. */
export function SliderField({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  unit = "%",
  onTry,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onTry?: (value: number) => void;
  onCommit: (value: number) => void | Promise<unknown>;
}): React.JSX.Element {
  const [draft, setDraft] = useState<number | null>(null);
  const latest = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const commit = async (next = latest.current) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    latest.current = null;
    if (next === null) return;
    setDraft(next);
    await onCommit(next);
    // The page may have settled on something else, such as a smaller width; but do not disturb a new drag
    if (latest.current === null) setDraft(null);
  };
  const shown = draft ?? value;

  return (
    <div className="space-y-1">
      <span className="wm-label">{label}</span>
      <div className="flex items-center gap-2.5">
        <input
          type="range"
          aria-label={label}
          min={min}
          max={Math.max(max, value)}
          step={step}
          value={shown}
          className="wm-focus h-4 min-w-0 flex-1 cursor-pointer rounded-full accent-blue-600 dark:accent-blue-400"
          onChange={(e) => {
            latest.current = Number(e.target.value);
            setDraft(latest.current);
            onTry?.(latest.current);
          }}
          onPointerUp={() => void commit()}
          onKeyUp={() => {
            // A run of key presses becomes one step in the history
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void commit(), 300);
          }}
          onBlur={() => void commit()}
        />
        <span className="w-14 shrink-0">
          <DraftInput
            value={`${shown}${unit}`}
            label={`${label} value`}
            className="px-1! text-center"
            onTry={(text) => {
              const number = Number.parseFloat(text);
              if (Number.isFinite(number)) onTry?.(Math.max(min, number));
            }}
            onCommit={(text) => {
              const number = Number.parseFloat(text);
              if (!Number.isFinite(number)) return false;
              void commit(Math.max(min, number));
              return true;
            }}
          />
        </span>
      </div>
    </div>
  );
}

/** A row of buttons of which one can be on. */
export function ChoiceRow<T extends string>({
  label,
  value,
  options,
  disabled,
  onPick,
}: {
  label: string;
  value: T | null;
  options: ReadonlyArray<{ id: T; label: string; Icon?: LucideIcon }>;
  disabled?: boolean;
  onPick: (id: T) => void;
}): React.JSX.Element {
  return (
    <div className="space-y-1">
      <span className="wm-label">{label}</span>
      <div role="group" aria-label={label} className="wm-seg border border-(--line) shadow-none!">
        {options.map(({ id, label: name, Icon }) => (
          <button
            key={id}
            type="button"
            disabled={disabled}
            aria-pressed={value === id}
            onClick={() => onPick(id)}
            className="min-w-0 disabled:pointer-events-none disabled:opacity-40"
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
