import React, { useEffect, useRef, useState } from "react";
import { AppWindow, PanelBottom, PanelLeft, PanelRight, PanelTop, Sidebar } from "lucide-react";
import type { BreakpointName, PanelDock } from "@webmorph/shared-schema";
import { t, type Locale } from "@webmorph/utils";
import { sendExtensionMessage } from "./store.js";

const params = new URLSearchParams(location.search);
/** Where this copy of the panel is running. */
export const CURRENT_DOCK = (params.get("dock") ?? "side") as PanelDock;
/** Device preview to start with, when the panel was moved out of the page for it. */
export const INITIAL_BREAKPOINT = params.get("breakpoint") as BreakpointName | null;
export const IS_DOCKED_IN_PAGE = CURRENT_DOCK !== "side" && CURRENT_DOCK !== "window";

const OPTIONS: Array<{ dock: PanelDock; Icon: typeof PanelLeft }> = [
  { dock: "side", Icon: Sidebar },
  { dock: "window", Icon: AppWindow },
  { dock: "left", Icon: PanelLeft },
  { dock: "right", Icon: PanelRight },
  { dock: "top", Icon: PanelTop },
  { dock: "bottom", Icon: PanelBottom },
];

export function closePanel(): void {
  if (IS_DOCKED_IN_PAGE) void sendExtensionMessage({ type: "CLOSE_PANEL" });
  else window.close();
}

export function PanelDockMenu({
  locale,
  onError,
}: {
  locale: Locale;
  onError: (error: { code: string; message: string; actionableHint?: string }) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const Current = OPTIONS.find((o) => o.dock === CURRENT_DOCK)?.Icon ?? Sidebar;

  useEffect(() => {
    if (!open) return undefined;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function moveTo(dock: PanelDock): Promise<void> {
    setOpen(false);
    if (dock === CURRENT_DOCK) return;
    try {
      // Chrome only opens the side panel straight from a click, so this cannot go through the background script
      if (dock === "side") {
        void chrome.sidePanel.setOptions({ enabled: true, path: "sidepanel.html" });
        const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"] });
        await chrome.sidePanel.open({ windowId: win.id! });
      }
      const res = await sendExtensionMessage({ type: "SET_PANEL_DOCK", dock });
      if (!res.ok) {
        if (res.error) onError(res.error);
        return;
      }
      if (!IS_DOCKED_IN_PAGE) window.close();
    } catch (err) {
      onError({ code: "DISCONNECTED_COMPONENT", message: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        className="wm-iconbtn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t(locale, "panel.position")}
        title={t(locale, "panel.position")}
        onClick={() => setOpen((v) => !v)}
      >
        <Current className="h-4 w-4" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-2 w-52 rounded-2xl border border-(--line) bg-(--card) p-1.5 shadow-xl"
        >
          {OPTIONS.map(({ dock, Icon }) => (
            <button
              key={dock}
              type="button"
              role="menuitemradio"
              aria-checked={dock === CURRENT_DOCK}
              onClick={() => void moveTo(dock)}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-blue-500 ${
                dock === CURRENT_DOCK
                  ? "bg-blue-600/12 font-semibold text-blue-700 dark:text-blue-300"
                  : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t(locale, `panel.${dock}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
