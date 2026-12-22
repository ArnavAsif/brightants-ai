import React, { useState } from "react";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "xs" | "sm" | "md";
}

export function WmButton({
  variant = "secondary",
  size = "sm",
  className = "",
  type = "button",
  ...rest
}: ButtonProps): React.JSX.Element {
  const variantClasses: Record<NonNullable<ButtonProps["variant"]>, string> = {
    primary:
      "bg-blue-600 text-white hover:bg-blue-700 border-transparent shadow-xs disabled:opacity-50",
    secondary:
      "bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 border-zinc-200 dark:border-zinc-700 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-50",
    ghost:
      "bg-transparent text-zinc-700 dark:text-zinc-300 border-transparent hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40",
    danger:
      "bg-red-600 text-white hover:bg-red-700 border-transparent disabled:opacity-50",
  };
  const sizeClasses: Record<NonNullable<ButtonProps["size"]>, string> = {
    xs: "px-2 py-1 text-[11px] rounded",
    sm: "px-2.5 py-1.5 text-xs rounded-md",
    md: "px-3.5 py-2 text-sm rounded-md",
  };

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 font-medium border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 cursor-pointer ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...rest}
    />
  );
}

export interface BadgeProps {
  children: React.ReactNode;
  tone?: "neutral" | "info" | "success" | "warn" | "danger";
  className?: string;
}

export function WmBadge({
  children,
  tone = "neutral",
  className = "",
}: BadgeProps): React.JSX.Element {
  const tones: Record<NonNullable<BadgeProps["tone"]>, string> = {
    neutral: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700",
    info: "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800",
    success: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
    warn: "bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-800",
    danger: "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300 border-red-200 dark:border-red-800",
  };
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded border ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export interface CollapsibleSectionProps {
  title: string;
  defaultOpen?: boolean;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

export function WmCollapsibleSection({
  title,
  defaultOpen = true,
  rightSlot,
  children,
}: CollapsibleSectionProps): React.JSX.Element {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-500 cursor-pointer"
        >
          <span aria-hidden="true" className="text-[10px]">
            {open ? "▾" : "▸"}
          </span>
          <span>{title}</span>
        </button>
        {rightSlot}
      </div>
      {open && <div className="px-3 pb-3 space-y-2">{children}</div>}
    </section>
  );
}

export interface DiffViewerProps {
  diffText: string;
}

export function WmDiffViewer({ diffText }: DiffViewerProps): React.JSX.Element {
  const lines = diffText.split("\n");
  return (
    <pre
      aria-label="Unified code diff"
      className="text-[11px] font-mono overflow-x-auto rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-200 p-2 leading-relaxed"
    >
      {lines.map((line, idx) => {
        const cls = line.startsWith("+") && !line.startsWith("+++")
          ? "bg-emerald-950/60 text-emerald-300"
          : line.startsWith("-") && !line.startsWith("---")
            ? "bg-red-950/60 text-red-300"
            : line.startsWith("@@")
              ? "text-blue-400"
              : "text-zinc-300";
        return (
          <div key={idx} className={`px-1 ${cls}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}
