import React, { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { firstFamily, GOOGLE_FONTS } from "@webmorph/utils";

/** On nearly every computer or phone, so nothing has to be loaded. */
const COMMON_FONTS: Record<string, string> = {
  "System font": "system-ui, sans-serif",
  Arial: "Arial, sans-serif",
  Helvetica: "Helvetica, Arial, sans-serif",
  Verdana: "Verdana, sans-serif",
  Tahoma: "Tahoma, sans-serif",
  "Trebuchet MS": '"Trebuchet MS", sans-serif',
  "Segoe UI": '"Segoe UI", system-ui, sans-serif',
  Impact: "Impact, sans-serif",
  Georgia: "Georgia, serif",
  "Times New Roman": '"Times New Roman", serif',
  Garamond: "Garamond, serif",
  "Courier New": '"Courier New", monospace',
  Consolas: "Consolas, monospace",
  "Comic Sans MS": '"Comic Sans MS", cursive',
};

interface Choice {
  name: string;
  css: string;
  /** Can be shown in its own look without asking Google for it. */
  installed?: boolean;
}

const COMMON: Choice[] = Object.entries(COMMON_FONTS).map(([name, css]) => ({ name, css, installed: true }));
const GOOGLE: Choice[] = Object.entries(GOOGLE_FONTS).flatMap(([generic, names]) =>
  names.map((name) => ({ name, css: `"${name}", ${generic}` })),
);

export function FontPicker({
  value,
  fonts,
  onCommit,
}: {
  value: string;
  fonts: { page: string[]; blocked: string[] };
  onCommit: (css: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const current = firstFamily(value);
  const currentName = current === "system-ui" ? "System font" : current;

  const wanted = query.trim().toLowerCase();
  const others = [...COMMON, ...GOOGLE];
  const onPage: Choice[] = fonts.page.map(
    (name) => others.find((font) => font.name === name) ?? { name, css: `"${name}", sans-serif` },
  );
  const groups = [
    { title: "On this page", list: onPage },
    { title: "On most devices", list: COMMON },
    { title: "Google Fonts", list: GOOGLE },
  ].map((group) => ({ ...group, list: group.list.filter(({ name }) => name.toLowerCase().includes(wanted)) }));
  const exact = groups.flatMap(({ list }) => list).find(({ name }) => name.toLowerCase() === wanted);
  const typed = query.trim().replace(/[;{}"'\\]/g, "");

  const pick = (css: string) => {
    setOpen(false);
    setQuery("");
    if (css !== value) onCommit(css);
  };

  return (
    <div role="group" aria-label="Font" className="space-y-1">
      <span className="wm-label">Font</span>
      <button
        type="button"
        aria-expanded={open}
        title={value}
        onClick={() => setOpen((v) => !v)}
        className="wm-input flex items-center justify-between gap-2 text-left"
      >
        <span className="truncate">{currentName || "Pick a font"}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {fonts.blocked.includes(current) && (
        <p role="alert" className="text-[11px] leading-relaxed text-orange-800 dark:text-orange-200">
          {current} could not be loaded here: this website may not allow fonts from Google. Pick one from “On this page”
          or “On most devices”.
        </p>
      )}
      {open && (
        <div
          className="space-y-1.5 rounded-xl border border-(--line) bg-(--card) p-2"
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        >
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && typed) pick(exact?.css ?? `"${typed}", sans-serif`);
            }}
            aria-label="Search or type a font name"
            placeholder="Search or type a font name"
            className="wm-input"
          />
          <div className="max-h-56 overflow-y-auto">
            {typed && !exact && (
              <button type="button" className="wm-option" onClick={() => pick(`"${typed}", sans-serif`)}>
                Use “{typed}”
              </button>
            )}
            {groups.map(({ title, list }) =>
              list.length === 0 ? null : (
                <div key={title}>
                  <div className="wm-muted px-2 pb-0.5 pt-2 font-semibold">{title}</div>
                  {list.map(({ name, css, installed }) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={name === currentName}
                      className="wm-option"
                      style={installed ? { fontFamily: css } : undefined}
                      onClick={() => pick(css)}
                    >
                      <span className="truncate">{name}</span>
                      {name === currentName && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  ))}
                </div>
              ),
            )}
          </div>
          <p className="wm-muted">
            Google Fonts are loaded from Google when you pick one. A font you type only shows where it is installed.
          </p>
        </div>
      )}
    </div>
  );
}
