import { ExtensionMessageSchema, type ExtensionResponse } from "@webmorph/shared-schema";
import { createActionableError } from "@webmorph/diagnostics";
import { isRestrictedUrl } from "@webmorph/dom-engine";

export default defineBackground(() => {
  // Open Side Panel directly when clicking the toolbar icon
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
      // ignore if unsupported in older Chromium builds
    });
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.set({
      webmorph_initialized_at: Date.now(),
      webmorph_version: chrome.runtime.getManifest().version,
    });
  });

  async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs[0] ?? null;
  }

  async function relayToActiveTab(message: unknown): Promise<ExtensionResponse> {
    const tab = await getActiveTab();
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

    if (msg.type === "CAPTURE_TAB_SCREENSHOT") {
      chrome.tabs
        .captureVisibleTab({ format: "png" })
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

    relayToActiveTab(msg)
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
