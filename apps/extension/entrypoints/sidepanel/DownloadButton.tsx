import React, { useState } from "react";
import { Download } from "lucide-react";
import { WmButton } from "@webmorph/ui";
import { sendExtensionMessage } from "./store.js";

/** Saves the picked picture or drawing as a file. */
export function DownloadButton({ label }: { label: string }): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function download(): Promise<void> {
    setBusy(true);
    setNote("");
    try {
      const res = await sendExtensionMessage<{ name: string; dataUrl?: string; url?: string }>({ type: "GET_PICTURE_FILE" });
      if (!res.ok || !res.data) throw new Error(res.error?.message ?? "This could not be downloaded.");
      const { name, dataUrl, url } = res.data;
      if (dataUrl) {
        const link = document.createElement("a");
        const file = URL.createObjectURL(await (await fetch(dataUrl)).blob());
        link.href = file;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(file), 10_000);
      } else if (url) {
        // In the background: the panel follows the tab in front, and would take the explanation away with it
        await chrome.tabs.create({ url, active: false });
        setNote("This website keeps its pictures locked for other tools, so it was opened in a new tab. Right-click it there and press “Save image as”.");
      }
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <WmButton size="xs" className="w-full" disabled={busy} onClick={() => void download()}>
        <Download className="h-3.5 w-3.5" /> {busy ? "Downloading..." : label}
      </WmButton>
      {note && (
        <p role="status" className="wm-muted">
          {note}
        </p>
      )}
    </div>
  );
}
