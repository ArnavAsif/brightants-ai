import {
  ExtensionMessageSchema,
  PanelDockSchema,
  type BreakpointName,
  type ExtensionResponse,
  type PanelDock,
} from "@webmorph/shared-schema";
import { createActionableError } from "@webmorph/diagnostics";
import { isRestrictedUrl } from "@webmorph/dom-engine";
import type { CaptureStart, ChangeReport, Rect } from "../change-report.js";
import { emulateViewport, onEmulationCancelled, stopAllEmulation, withPageCamera } from "../device-emulation.js";

const DOCK_STORAGE_KEY = "brightants_panel_dock";
/** Wide enough to read when printed, small enough for the 10 MB of session storage. */
const REPORT_IMAGE_WIDTH = 1400;
// shortcut: later areas are listed without pictures, raise it if reports often have more
const REPORT_MAX_PICTURED_AREAS = 12;

export default defineBackground(() => {
  async function readDock(): Promise<PanelDock> {
    const stored = await chrome.storage.local.get(DOCK_STORAGE_KEY);
    return PanelDockSchema.catch("side").parse(stored[DOCK_STORAGE_KEY]);
  }

  // The toolbar icon opens the panel wherever the user last placed it
  async function applyToolbarBehavior(): Promise<void> {
    const dock = await readDock();
    await chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: dock === "side" }).catch(() => {
      // ignore if unsupported in older Chromium builds
    });
  }
  void applyToolbarBehavior();
  // Fires only while openPanelOnActionClick is off
  chrome.action.onClicked.addListener((tab) => {
    void readDock().then(async (dock) => {
      if (dock === "window") return openPanelWindow();
      const closing = await relayToTab(tab, { type: "CLOSE_PANEL" });
      if ((closing.data as { closed?: boolean } | undefined)?.closed) return;
      // Pages Chrome protects cannot hold a dock, so the icon still opens something useful there
      if (!closing.ok) return openPanelWindow();
      await relayToTab(tab, { type: "SET_PANEL_DOCK", dock });
    });
  });

  async function openPanelWindow(breakpoint?: BreakpointName): Promise<void> {
    // Relative on purpose: getURL() returns a one-off address that Chrome refuses to open as a window
    const url = `sidepanel.html?dock=window${breakpoint ? `&breakpoint=${breakpoint}` : ""}`;
    const open = await chrome.runtime.getContexts({ contextTypes: ["TAB" as chrome.runtime.ContextType] });
    const existing = open.find((ctx) => ctx.documentUrl?.includes("dock=window"));
    if (existing) {
      await chrome.windows.update(existing.windowId, { focused: true });
      return;
    }
    await chrome.windows.create({ url, type: "popup", width: 420, height: 820 });
  }

  // The panel holds this port while a preview runs, so closing the panel also restores the page
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name === "device-preview") port.onDisconnect.addListener(() => void stopAllEmulation());
  });
  onEmulationCancelled(() => {
    chrome.runtime.sendMessage({ type: "CONTENT_EVENT", event: "DEVICE_PREVIEW_ENDED" }).catch(() => {});
  });

  chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.set({
      webmorph_initialized_at: Date.now(),
      webmorph_version: chrome.runtime.getManifest().version,
    });
  });

  /** The page being edited: the host of a docked panel, else the active tab of the last browser window. */
  async function getTargetTab(sender: chrome.runtime.MessageSender): Promise<chrome.tabs.Tab | null> {
    if (sender.tab && sender.frameId) return sender.tab;
    const win = await chrome.windows.getLastFocused({ populate: true, windowTypes: ["normal"] });
    return win.tabs?.find((tab) => tab.active) ?? null;
  }

  async function relayToTab(tab: chrome.tabs.Tab | null, message: unknown): Promise<ExtensionResponse> {
    if (!tab?.id) {
      return { ok: false, error: createActionableError("DISCONNECTED_COMPONENT", "No active tab found") };
    }
    const url = tab.url ?? "";
    const restricted = isRestrictedUrl(url);
    if (restricted.restricted) {
      return { ok: false, error: createActionableError("RESTRICTED_WEBSITE", restricted.reason) };
    }

    try {
      const response = (await chrome.tabs.sendMessage(tab.id, message)) as ExtensionResponse;
      return response ?? { ok: true };
    } catch {
      // Service worker recovery or first-time activation on tab without content script
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content-scripts/content.js"],
        });
        const retryResponse = (await chrome.tabs.sendMessage(tab.id, message)) as ExtensionResponse;
        return retryResponse ?? { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: createActionableError(
            "DISCONNECTED_COMPONENT",
            `Unable to connect to active tab: ${err instanceof Error ? err.message : String(err)}`,
          ),
        };
      }
    }
  }

  chrome.runtime.onMessage.addListener((rawMessage, sender, sendResponse) => {
    // Strictly verify message sender belongs to this extension
    if (sender.id !== chrome.runtime.id) {
      sendResponse({
        ok: false,
        error: createActionableError("SECURITY_BLOCKED", "Untrusted external message sender rejected"),
      });
      return false;
    }

    // Handle content-script pushed state updates
    if (rawMessage && typeof rawMessage === "object" && (rawMessage as { type?: string }).type === "CONTENT_EVENT") {
      // Broadcast to side panel listeners
      chrome.runtime.sendMessage(rawMessage).catch(() => {});
      sendResponse({ ok: true });
      return false;
    }

    const parsed = ExtensionMessageSchema.safeParse(rawMessage);
    if (!parsed.success) {
      sendResponse({
        ok: false,
        error: createActionableError(
          "VALIDATION_ERROR",
          parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
        ),
      });
      return false;
    }

    const msg = parsed.data;

    if (msg.type === "SET_PANEL_DOCK") {
      const setDock = async (): Promise<ExtensionResponse> => {
        // A device preview needs the panel outside the page; that is temporary, so keep the saved place
        if (!msg.breakpoint) {
          await chrome.storage.local.set({ [DOCK_STORAGE_KEY]: msg.dock });
          await applyToolbarBehavior();
        }
        if (msg.dock === "window") await openPanelWindow(msg.breakpoint);
        const res = await relayToTab(await getTargetTab(sender), msg);
        // Side panel and window work without a page; docking inside one does not
        return msg.dock === "side" || msg.dock === "window" ? { ok: true } : res;
      };
      setDock()
        .then(sendResponse)
        .catch((err) =>
          sendResponse({ ok: false, error: createActionableError("DISCONNECTED_COMPONENT", String(err)) }),
        );
      return true;
    }

    if (msg.type === "SET_BREAKPOINT") {
      const preview = async (): Promise<ExtensionResponse> => {
        const tab = await getTargetTab(sender);
        const url = isRestrictedUrl(tab?.url ?? "");
        if (!tab?.id || url.restricted) return relayToTab(tab, msg);
        await emulateViewport(tab.id, msg.customWidth ?? null);
        // Give the page a moment to run its own resize handlers before auditing it
        await new Promise((resolve) => setTimeout(resolve, 350));
        return relayToTab(tab, msg);
      };
      preview()
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            error: createActionableError(
              "DISCONNECTED_COMPONENT",
              `Device preview could not start: ${err instanceof Error ? err.message : String(err)}`,
            ),
          }),
        );
      return true;
    }

    if (msg.type === "CREATE_CHANGE_REPORT") {
      const create = async (): Promise<ExtensionResponse> => {
        const tab = await getTargetTab(sender);
        if (!tab?.id || isRestrictedUrl(tab.url ?? "").restricted) return relayToTab(tab, msg);
        const step = (name: "start" | "original" | "end") =>
          relayToTab(tab, { type: "CHANGE_REPORT_STEP", step: name });

        return withPageCamera(tab.id, async (shoot) => {
          try {
            const started = await step("start");
            if (!started.ok) return started;
            const { title, url, pixelRatio, areas, rects } = started.data as CaptureStart;
            const shootAll = async (list: (Rect | null)[]) => {
              const shots: (string | undefined)[] = [];
              for (const rect of list.slice(0, REPORT_MAX_PICTURED_AREAS)) {
                const scale = rect && Math.min(1, REPORT_IMAGE_WIDTH / (rect.width * pixelRatio));
                shots.push(rect && scale ? await shoot({ ...rect, scale }) : undefined);
              }
              return shots;
            };
            const after = await shootAll(rects);
            const original = await step("original");
            if (!original.ok) return original;
            const before = await shootAll(original.data as (Rect | null)[]);

            const report: ChangeReport = {
              title,
              url,
              createdAt: Date.now(),
              areas: areas.map((area, i) => ({ ...area, before: before[i], after: after[i] })),
            };
            await chrome.storage.session.set({ change_report: report });
            await chrome.tabs.create({ url: "report.html", index: tab.index + 1, windowId: tab.windowId });
            return { ok: true };
          } finally {
            await step("end");
          }
        });
      };
      create()
        .then(sendResponse)
        .catch((err) =>
          sendResponse({
            ok: false,
            error: createActionableError(
              "DISCONNECTED_COMPONENT",
              `The report could not be made: ${err instanceof Error ? err.message : String(err)}`,
            ),
          }),
        );
      return true;
    }

    if (msg.type === "CAPTURE_TAB_SCREENSHOT") {
      getTargetTab(sender)
        .then((tab) =>
          chrome.tabs.captureVisibleTab(tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT, {
            format: "jpeg",
            quality: 70,
          }),
        )
        .then((dataUrl) => sendResponse({ ok: true, data: { dataUrl } }))
        .catch((err) =>
          sendResponse({
            ok: false,
            error: createActionableError(
              "MISSING_PERMISSIONS",
              err instanceof Error ? err.message : "Failed to capture tab screenshot",
            ),
          }),
        );
      return true;
    }

    getTargetTab(sender)
      .then((tab) => relayToTab(tab, msg))
      .then((res) => sendResponse(res))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: createActionableError("DISCONNECTED_COMPONENT", String(err)),
        }),
      );
    return true;
  });
});
