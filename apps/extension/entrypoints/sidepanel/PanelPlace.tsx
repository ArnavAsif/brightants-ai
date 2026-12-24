import React, { useEffect, useRef, useState } from "react";
import { AppWindow, Move, PanelBottom, PanelLeft, PanelRight } from "lucide-react";
import type { BreakpointName } from "@webmorph/shared-schema";
import { t, type Locale } from "@webmorph/utils";
import { sendExtensionMessage } from "./store.js";

const params = new URLSearchParams(location.search);
/** Where this copy runs: the toolbar "popup", Chrome's "side" panel, a "window", or docked in the page ("left", "bottom"). */
const PLACE = params.get("place");
export const IS_POPUP = PLACE === "popup";
export const IS_DOCKED = PLACE === "left" || PLACE === "bottom";
/** The one tab a side panel or docked panel belongs to; the popup and the window work on the tab in front. */
export let panelTabId = Number(params.get("tab")) || null;
if (IS_DOCKED) void chrome.tabs.getCurrent().then((tab) => (panelTabId = tab?.id ?? null));
/** Device preview to start with, when the panel moved to a window for it. */
export const INITIAL_BREAKPOINT = params.get("breakpoint") as BreakpointName | null;

document.documentElement.classList.toggle("wm-popup", IS_POPUP);

const closeDock = () => sendExtensionMessage({ type: "CLOSE_PANEL" });

export async function closePanel(): Promise<void> {
  if (IS_DOCKED) return void closeDock();
  // The page cannot tell this from the popup closing by itself at the first click on the page
  if (IS_POPUP) await sendExtensionMessage({ type: "TOGGLE_EDITOR", enabled: false });
  window.close();
}

async function currentTabId(): Promise<number | undefined> {
  if (IS_DOCKED) return (await chrome.tabs.getCurrent())?.id;
  if (panelTabId) return panelTabId;
  const win = await chrome.windows.getLastFocused({ populate: true, windowTypes: ["normal"] });
  return win.tabs?.find((tab) => tab.active)?.id;
}

const heldPages = new Map<number, chrome.runtime.Port>();
/** Keeps the editor on in the current page for as long as this panel is open. A window can hold several pages. */
export async function holdPage(): Promise<void> {
  const tabId = IS_POPUP ? undefined : await currentTabId();
  if (!tabId || heldPages.has(tabId)) return;
  const port = chrome.tabs.connect(tabId, { name: "panel", frameId: 0 });
  heldPages.set(tabId, port);
  port.onDisconnect.addListener(() => heldPages.delete(tabId));
}

let lastMove = -Infinity;
// Not mouseenter: Chrome also sends that when the panel changes under a mouse that is somewhere else
document.addEventListener("mousemove", ({ timeStamp }) => {
  if (timeStamp - lastMove < 250) return;
  lastMove = timeStamp;
  for (const port of heldPages.values()) port.postMessage("mouse-here");
});

/** Opens another place for the panel; the page being edited must not take this for closing. */
async function leaveFor(open: () => Promise<void>): Promise<void> {
  const port = heldPages.get((await currentTabId()) ?? 0);
  port?.postMessage("moving");
  try {
    await open();
  } catch (err) {
    port?.postMessage("staying");
    throw err;
  }
}

/** Opens Chrome's side panel for the tab in front only, so Chrome hides it on every other tab. */
export const openSidePanel = () => leaveFor(showSidePanel);
async function showSidePanel(): Promise<void> {
  const tabId = await currentTabId();
  if (!tabId) throw new Error("No active tab found");
  // All at once: Chrome opens the side panel only straight from a click, and may close the popup right after it
  await Promise.all([
    chrome.sidePanel.setOptions({ tabId, enabled: true, path: `sidepanel.html?place=side&tab=${tabId}` }),
    chrome.sidePanel.open({ tabId }),
    closeDock(),
  ]);
}

const move = (message: Parameters<typeof sendExtensionMessage>[0]) =>
  leaveFor(async () => {
    const res = await sendExtensionMessage(message);
    if (res.error) throw new Error(res.error.message);
  });
export const openPanelWindow = (breakpoint?: BreakpointName) => move({ type: "OPEN_PANEL_WINDOW", breakpoint });

const PLACES = [
  { place: "side", Icon: PanelRight, open: openSidePanel },
  { place: "left", Icon: PanelLeft, open: () => move({ type: "SET_PANEL_DOCK", dock: "left" }) },
  { place: "bottom", Icon: PanelBottom, open: () => move({ type: "SET_PANEL_DOCK", dock: "bottom" }) },
  { place: "window", Icon: AppWindow, open: () => openPanelWindow() },
] as const;

export function PanelPlaceMenu({
  locale,
  onError,
}: {
  locale: Locale;
  onError: (error: { code: string; message: string; actionableHint?: string }) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const Current = PLACES.find((p) => p.place === PLACE)?.Icon ?? Move;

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

  async function moveTo({ place, open: openPlace }: (typeof PLACES)[number]): Promise<void> {
    setOpen(false);
    if (place === PLACE) return;
    try {
      await openPlace();
      // A docked panel has been taken off the page by now
      if (!IS_DOCKED) window.close();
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
          {PLACES.map((option) => (
            <button
              key={option.place}
              type="button"
              role="menuitemradio"
              aria-checked={option.place === PLACE}
              onClick={() => void moveTo(option)}
              className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-xs focus-visible:outline-2 focus-visible:outline-blue-500 ${
                option.place === PLACE
                  ? "bg-blue-600/12 font-semibold text-blue-700 dark:text-blue-300"
                  : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
              }`}
            >
              <option.Icon className="h-4 w-4" />
              {t(locale, `panel.${option.place}`)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
