import React, { useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import type { PatchTransaction } from "@webmorph/shared-schema";
import { describeTransaction, type ChangeItem } from "@webmorph/patch-engine";
import { WmButton } from "@webmorph/ui";

const FIRST = 5;
const STEP = 10;

/** The first few of a list, with the rest behind a button. */
export function MoreList<T>({ items, render }: { items: T[]; render: (item: T) => React.ReactNode }): React.JSX.Element {
  const [shown, setShown] = useState(FIRST);
  const left = items.length - shown;
  return (
    <>
      <ol className="space-y-1.5">{items.slice(0, shown).map(render)}</ol>
      {items.length > FIRST && (
        <div className="flex gap-1.5">
          {left > 0 && (
            <WmButton size="xs" className="flex-1" onClick={() => setShown(shown + STEP)}>
              See more ({left})
            </WmButton>
          )}
          {shown > FIRST && (
            <WmButton size="xs" className="flex-1" onClick={() => setShown(FIRST)}>
              Show less
            </WmButton>
          )}
        </div>
      )}
    </>
  );
}

function Value({ item }: { item: ChangeItem }): React.JSX.Element | null {
  if (item.after === undefined) return null;
  return (
    <span className="[overflow-wrap:anywhere]">
      {/^#[0-9a-f]{6}$/i.test(item.after) && (
        <span
          className="mr-1 inline-block h-2.5 w-2.5 rounded-[3px] ring-1 ring-black/20 dark:ring-white/30"
          style={{ background: item.after }}
        />
      )}
      {item.after}
    </span>
  );
}

/** One step of the history: what and where at a glance, the rest after a press. */
export function HistoryRow({ tx }: { tx: PatchTransaction }): React.JSX.Element {
  const { title, where, details } = describeTransaction(tx);
  const isAi = tx.source === "ai";
  const items = details.flatMap((entry) => entry.items);
  const only = items.length === 1 && !isAi ? items[0]! : null;
  const hasMore = isAi || items.length > 1 || (only?.after?.length ?? 0) > 40;
  const time = new Date(tx.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

  const head = (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1 leading-snug">
        {isAi && tx.aiPrompt ? (
          <>
            <p className="line-clamp-2 font-medium [overflow-wrap:anywhere] group-open:line-clamp-none">
              <Sparkles aria-label="Asked the AI:" className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-violet-600 dark:text-violet-300" />
              “{tx.aiPrompt}”
            </p>
            <p className="wm-muted mt-0.5 line-clamp-1 group-open:line-clamp-none">{title}</p>
          </>
        ) : (
          <>
            <p className="truncate font-medium">
              {title}
              {only?.after !== undefined && (
                <span className="font-normal">
                  : <Value item={only} />
                </span>
              )}
            </p>
            <p className="wm-muted truncate">{where}</p>
          </>
        )}
      </div>
      <time className="wm-muted shrink-0 tabular-nums">{time}</time>
      {hasMore && <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform group-open:rotate-180" />}
    </div>
  );
  const box = "rounded-xl border border-(--line) bg-(--card) text-xs";
  if (!hasMore) return <li className={`${box} px-2.5 py-2`}>{head}</li>;
  return (
    <li className={box}>
      <details className="group">
        <summary className="wm-focus cursor-pointer list-none rounded-xl px-2.5 py-2">{head}</summary>
        <div className="select-text space-y-2 border-t border-(--line) px-2.5 py-2">
          {details.map((entry, i) => (
            <div key={i}>
              <p className="font-semibold">{entry.name}</p>
              {entry.items.map((item, j) => (
                <div key={j} className="flex justify-between gap-3">
                  <span className="wm-muted shrink-0">{item.label}</span>
                  <Value item={item} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </details>
    </li>
  );
}
