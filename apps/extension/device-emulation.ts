/**
 * Real device preview: Chrome lays the tab out at the requested width, so media queries,
 * vw units and the page's own scripts all react, while the page keeps its edits.
 */
const emulated = new Set<number>();

export async function emulateViewport(tabId: number, width: number | null): Promise<void> {
  const target = { tabId };
  if (width === null) {
    if (emulated.delete(tabId)) await chrome.debugger.detach(target).catch(() => {});
    return;
  }

  // Un-emulated size of the tab, used to shrink wide devices until they fit
  const tab = await chrome.tabs.get(tabId);
  const scale = Math.min(1, (tab.width || width) / width);
  if (!emulated.has(tabId)) {
    await chrome.debugger.attach(target, "1.3");
    emulated.add(tabId);
  }
  await chrome.debugger.sendCommand(target, "Emulation.setDeviceMetricsOverride", {
    width,
    height: Math.round((tab.height || 800) / scale),
    deviceScaleFactor: 0,
    // Chrome's mobile mode zooms out to fit overflowing content, which would hide the very bugs being looked for
    mobile: false,
    scale,
  });
  await chrome.debugger.sendCommand(target, "Emulation.setScrollbarsHidden", { hidden: width <= 1024 });
}

export async function stopAllEmulation(): Promise<void> {
  await Promise.all([...emulated].map((tabId) => emulateViewport(tabId, null)));
}

/** Runs when the user presses Cancel on Chrome's debugging bar, or the tab goes away. */
export function onEmulationCancelled(callback: () => void): void {
  chrome.debugger.onDetach.addListener(({ tabId }) => {
    if (tabId !== undefined && emulated.delete(tabId)) callback();
  });
}
