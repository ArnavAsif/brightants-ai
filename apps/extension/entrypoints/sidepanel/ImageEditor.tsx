import React, { useRef, useState } from "react";
import { ImagePlus, Sparkles, Upload } from "lucide-react";
import { requestAIImage } from "@webmorph/ai-engine";
import type { AIImageRequest, ElementInspection } from "@webmorph/shared-schema";
import { WmButton } from "@webmorph/ui";

const MAX_EDGE = 1600;
const RATIOS = { "1:1": 1, "3:4": 3 / 4, "4:3": 4 / 3, "9:16": 9 / 16, "16:9": 16 / 9, "21:9": 21 / 9 } as const;

function closestRatio(width: number, height: number): AIImageRequest["aspectRatio"] {
  const target = Math.log((width || 16) / (height || 9));
  const distance = (ratio: number) => Math.abs(Math.log(ratio) - target);
  return (Object.keys(RATIOS) as Array<keyof typeof RATIOS>).reduce((best, key) =>
    distance(RATIOS[key]) < distance(RATIOS[best]) ? key : best,
  );
}

/** Shrinks a picture to web size so it can live inside the page and the undo history. */
async function toWebImage(url: string): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode().catch(() => {
    throw new Error("This file could not be read as an image.");
  });
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.86);
}

function currentImage(sel: ElementInspection, pageUrl: string): string | null {
  const src =
    sel.tagName === "img"
      ? sel.attributes["src"]
      : /url\(["']?(.*?)["']?\)/.exec(sel.computedStyles["background-image"] ?? "")?.[1];
  if (!src) return null;
  try {
    return new URL(src, pageUrl).href;
  } catch {
    return null;
  }
}

export interface ImageEditorProps {
  sel: ElementInspection;
  pageUrl: string;
  pageTitle: string;
  /** null while AI calls are switched off or the gateway URL is invalid. */
  gateway: { url: string; token?: string } | null;
  onReplace: (src: string, label: string) => Promise<void>;
  onAltChange: (alt: string) => void;
}

export function ImageEditor({ sel, pageUrl, pageTitle, gateway, onReplace, onAltChange }: ImageEditorProps): React.JSX.Element {
  const fileInput = useRef<HTMLInputElement>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState<"upload" | "generate" | null>(null);
  const [error, setError] = useState("");
  const isImg = sel.tagName === "img";
  const current = currentImage(sel, pageUrl);

  async function run(kind: "upload" | "generate", work: () => Promise<void>): Promise<void> {
    setBusy(kind);
    setError("");
    try {
      await work();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(/failed to fetch/i.test(message) ? "Cannot reach the AI gateway. Check its URL in Settings." : message);
    } finally {
      setBusy(null);
    }
  }

  const upload = (file: File | undefined) => {
    if (!file) return;
    void run("upload", async () => {
      const url = URL.createObjectURL(file);
      try {
        await onReplace(await toWebImage(url), `Upload ${file.name}`);
      } finally {
        URL.revokeObjectURL(url);
      }
    });
  };

  const generate = () => {
    if (!gateway || !prompt.trim() || busy) return;
    void run("generate", async () => {
      const res = await requestAIImage({
        gatewayUrl: gateway.url,
        authToken: gateway.token,
        request: {
          prompt: prompt.trim(),
          aspectRatio: closestRatio(sel.boundingBox.width, sel.boundingBox.height),
          siteTitle: pageTitle.slice(0, 200) || undefined,
        },
      });
      if (!res.dataUrl) throw new Error(res.error);
      await onReplace(await toWebImage(res.dataUrl), "Generate image with AI");
    });
  };

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          upload(e.dataTransfer.files[0]);
        }}
        className="group relative flex h-32 w-full cursor-pointer items-center justify-center overflow-hidden rounded-xl border-[1.5px] border-dashed border-zinc-300 bg-zinc-50/70 text-zinc-500 hover:border-blue-500 focus-visible:outline-2 focus-visible:outline-blue-500 dark:border-zinc-700 dark:bg-zinc-950/50 dark:text-zinc-300"
      >
        {current && <img src={current} alt="" className="absolute inset-0 h-full w-full object-contain" />}
        <span
          className={`relative flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${
            current
              ? "bg-zinc-950/80 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
              : ""
          }`}
        >
          <ImagePlus className="h-4 w-4" />
          {busy === "upload" ? "Adding..." : isImg || current ? "Drop or choose a new image" : "Add a background image"}
        </span>
      </button>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        aria-label="Image file"
        className="hidden"
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className="flex gap-1.5">
        <WmButton size="xs" className="shrink-0" disabled={busy !== null} onClick={() => fileInput.current?.click()}>
          <Upload className="h-3.5 w-3.5" /> Upload
        </WmButton>
        <input
          key={sel.editorId}
          placeholder="or paste an image URL"
          aria-label="Image URL"
          className="wm-input"
          onKeyDown={(e) => {
            const url = e.currentTarget.value.trim();
            if (e.key === "Enter" && url) void run("upload", () => onReplace(url, "Replace image"));
          }}
        />
      </div>

      <div className="flex gap-1.5">
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && generate()}
          disabled={!gateway}
          placeholder={gateway ? "Describe an image to generate" : "AI is off in Settings"}
          aria-label="Describe an image to generate"
          className="wm-input disabled:opacity-50"
        />
        <WmButton size="xs" variant="primary" className="shrink-0" disabled={!gateway || !prompt.trim() || busy !== null} onClick={generate}>
          <Sparkles className="h-3.5 w-3.5" /> {busy === "generate" ? "Creating..." : "Create"}
        </WmButton>
      </div>

      {error && (
        <p role="alert" className="text-[11px] leading-relaxed text-red-600 dark:text-red-300">
          {error}
        </p>
      )}

      {isImg && (
        <label className="block space-y-1">
          <span className="wm-label">Alt text (for accessibility and SEO)</span>
          <input
            key={`${sel.editorId}-${sel.attributes["alt"]}`}
            defaultValue={sel.attributes["alt"] ?? ""}
            className="wm-input"
            onBlur={(e) => e.target.value !== (sel.attributes["alt"] ?? "") && onAltChange(e.target.value)}
          />
        </label>
      )}
    </div>
  );
}
