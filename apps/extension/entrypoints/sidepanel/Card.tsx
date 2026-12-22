import React, { useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";

export type Tone = "blue" | "violet" | "green" | "orange" | "pink" | "cyan" | "red" | "slate";

export interface CardProps {
  title: string;
  Icon: LucideIcon;
  tone: Tone;
  /** Leave out for a card that is always open. */
  defaultOpen?: boolean;
  /** Shown at the right of the title of an always-open card. */
  right?: React.ReactNode;
  children: React.ReactNode;
}

export function Card({ title, Icon, tone, defaultOpen, right, children }: CardProps): React.JSX.Element {
  const collapsible = defaultOpen !== undefined;
  const [open, setOpen] = useState(defaultOpen ?? true);
  const heading = (
    <>
      <span className="wm-chip">
        <Icon className="h-4 w-4" />
      </span>
      <span className="wm-heading min-w-0 flex-1 truncate text-left">{title}</span>
    </>
  );
  return (
    <section className={`wm-card tone-${tone}`}>
      {collapsible ? (
        <h2>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="wm-focus flex w-full items-center gap-2.5 rounded-[14px] p-2.5"
          >
            {heading}
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform dark:text-zinc-400 ${open ? "rotate-180" : ""}`}
            />
          </button>
        </h2>
      ) : (
        <div className="flex items-center gap-2.5 p-2.5">
          <h2 className="contents">{heading}</h2>
          {right}
        </div>
      )}
      {open && <div className="space-y-2.5 px-3 pb-3">{children}</div>}
    </section>
  );
}

/** What a tab shows while there is nothing to work on. */
export function EmptyState({
  Icon,
  tone,
  title,
  text,
}: {
  Icon: LucideIcon;
  tone: Tone;
  title: string;
  text: string;
}): React.JSX.Element {
  return (
    <div className={`tone-${tone} mx-auto flex max-w-60 flex-col items-center gap-3 px-4 py-10 text-center`}>
      <span className="wm-chip h-14 w-14 rounded-2xl">
        <Icon className="h-7 w-7" />
      </span>
      <h2 className="wm-heading">{title}</h2>
      <p className="wm-muted">{text}</p>
    </div>
  );
}

/** Decorative curves behind the header and the foot of the rail. */
export function Waves({ className }: { className: string }): React.JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className={`pointer-events-none absolute ${className}`}>
      <path d="M0 0C38 10 88 34 100 100H0Z" fill="#67d9f8" opacity=".35" />
      <path d="M0 24C40 32 82 56 96 100H0Z" fill="#4f9bff" opacity=".55" />
      <path d="M0 52C34 58 68 76 82 100H0Z" fill="#1a62ec" />
    </svg>
  );
}
