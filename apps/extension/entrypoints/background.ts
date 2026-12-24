import {
  ExtensionMessageSchema,
  type BreakpointName,
  type ExtensionResponse,
} from "@webmorph/shared-schema";
import { createActionableError } from "@webmorph/diagnostics";
import { isRestrictedUrl } from "@webmorph/dom-engine";
import type { CaptureStart, ChangeReport, Rect } from "../change-report.js";
import { emulateViewport, onEmulationCancelled, stopAllEmulation, withPageCamera } from "../device-emulation.js";

/** Wide enough to read when printed, small enough for the 10 MB of session storage. */
const REPORT_IMAGE_WIDTH = 1400;
// shortcut: later areas are listed without pictures, raise it if reports often have more
const REPORT_MAX_PICTURED_AREAS = 12;

export default defineBackground(() => {
  // A side panel is only ever opened for one tab, so there is none for the others
  void chrome.sidePanel.setOptions({ enabled: false });
  // Only for its side effect: this worker starts with the browser, so the lines around this one always ran
  chrome.runtime.onStartup.addListener(() => {});
  // API keys are in storage; page scripts and content scripts have no business there
  void chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  void chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });

  chrome.action.onClicked.addListener((tab) => void openFromIcon(tab).catch(console.error));

  /** Opens the panel on the right, unless the user already has it somewhere else for this page. */
  async function openFromIcon(tab: chrome.tabs.Tab): Promise<void> {
    if (!tab.id) return;
    // Before anything else: Chrome opens the side panel only straight from a click, so looking around first is too late
    await Promise.all([
      chrome.sidePanel.setOptions({
        tabId: tab.id,
        enabled: true,
        path: `sidepanel.html?place=side&tab=${tab.id}`,
      }),
      chrome.sidePanel.open({ tabId: tab.id }),
    ]);
    const [panelWindow, docked] = await Promise.all([findPanelWindow(), readDockedTabs()]);
    if (panelWindow || docked.includes(tab.id)) await closeSidePanel(tab);
    if (panelWindow) await chrome.windows.update(panelWindow.windowId, { focused: true });
    // The click is what lets Tweako into a page, so a panel that was already open can go on there
    await chrome.runtime.sendMessage({ type: "CONTENT_EVENT", event: "TAB_ALLOWED" }).catch(() => {});
  }

  async function findPanelWindow(): Promise<chrome.runtime.ExtensionContext | undefined> {
    const open = await chrome.runtime.getContexts({ contextTypes: ["TAB" as chrome.runtime.ContextType] });
    return open.find((ctx) => ctx.documentUrl?.includes("place=window"));
  }

  async function openPanelWindow(tab: chrome.tabs.Tab | null, breakpoint?: BreakpointName): Promise<void> {
    // First: a side panel that closes later gives the focus back to the browser, which then covers the window
    await closeSidePanel(tab);
    await closeDock(tab);
    const existing = await findPanelWindow();
    if (existing) {
      await chrome.windows.update(existing.windowId, { focused: true });
      return;
    }
    const url = `sidepanel.html?place=window${breakpoint ? `&breakpoint=${breakpoint}` : ""}`;
    await chrome.windows.create({ url, type: "popup", width: 420, height: 820 });
  }

  async function closeSidePanel(tab: chrome.tabs.Tab | null): Promise<void> {
    if (tab?.id) await chrome.sidePanel.setOptions({ tabId: tab.id, enabled: false });
  }

  async function closeDock(tab: chrome.tabs.Tab | null): Promise<void> {
    if (!tab?.id || !(await readDockedTabs()).includes(tab.id)) return;
    await rememberDockedTab(tab.id, false);
    await chrome.tabs.sendMessage(tab.id, { type: "CLOSE_PANEL" }).catch(() => {});
  }

  // A panel docked in the page is gone after a link is followed; the page still knows it had one
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status !== "complete") return;
    void readDockedTabs().then((tabs) => {
      // Fails on another site, where the user has to click the icon again
      if (tabs.includes(tabId)) return injectEditor(tabId).catch(() => rememberDockedTab(tabId, false));
      return undefined;
    });
  });
  async function readDockedTabs(): Promise<number[]> {
    return ((await chrome.storage.session.get("docked_tabs"))["docked_tabs"] as number[] | undefined) ?? [];
  }
  async function rememberDockedTab(tabId: number, docked: boolean): Promise<void> {
    const others = (await readDockedTabs()).filter((id) => id !== tabId);
    await chrome.storage.session.set({ docked_tabs: docked ? [...others, tabId] : others });
  }
  async function injectEditor(tabId: number): Promise<void> {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content-scripts/content.js"] });
  }

  // The panel holds this port while a preview runs, so closing the panel also restores the page
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name === "device-preview") port.onDisconnect.addListener(() => void stopAllEmulation());
  });
  onEmulationCancelled(() => {
    chrome.runtime.sendMessage({ type: "CONTENT_EVENT", event: "DEVICE_PREVIEW_ENDED" }).catch(() => {});
  });

  /** The page being edited: the tab a side panel or docked panel belongs to, else the active tab of the last browser window. */
  async function getTargetTab(sender: chrome.runtime.MessageSender): Promise<chrome.tabs.Tab | null> {
    if (sender.tab && sender.frameId) return sender.tab;
    const own = !sender.tab && /[?&]tab=(\d+)/.exec(sender.url ?? "");
    if (own) return chrome.tabs.get(Number(own[1])).catch(() => null);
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
      // First use on this page
      try {
        await injectEditor(tab.id);
        const retryResponse = (await chrome.tabs.sendMessage(tab.id, message)) as ExtensionResponse;
        return retryResponse ?? { ok: true };
      } catch (err) {
        if (/cannot access|cannot be scripted|must request permission/i.test(String(err))) {
          return {
            ok: false,
            error: createActionableError(
              "MISSING_PERMISSIONS",
              "Click the Tweako icon in the Chrome toolbar to edit this page.",
            ),
          };
        }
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

    // Chrome already delivers these to every open panel
    if (rawMessage && typeof rawMessage === "object" && (rawMessage as { type?: string }).type === "CONTENT_EVENT") {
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

    if (msg.type === "OPEN_PANEL_WINDOW" || msg.type === "SET_PANEL_DOCK" || msg.type === "CLOSE_PANEL") {
      const place = async (): Promise<ExtensionResponse> => {
        const tab = await getTargetTab(sender);
        if (msg.type === "CLOSE_PANEL") await closeDock(tab);
        else if (msg.type === "OPEN_PANEL_WINDOW") await openPanelWindow(tab, msg.breakpoint);
        else {
          const res = await relayToTab(tab, msg);
          if (!res.ok || !tab?.id) return res;
          await rememberDockedTab(tab.id, true);
          await closeSidePanel(tab);
        }
        return { ok: true };
      };
      place()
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
            const { title, url, pixelRatio, areas, rects, asked } = started.data as CaptureStart;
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
              asked: msg.withPrompts ? asked : [],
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
        .then((tab) => {
          // Chrome takes the picture of whatever tab is in front, which must not be somebody else's page
          if (!tab?.active) throw new Error("The tab being edited is not in front");
          return chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 70 });
        })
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
