import React, { useEffect, useRef } from "react";
import { Mic, ShieldCheck } from "lucide-react";
import { PROVIDERS } from "@webmorph/ai-engine";
import { WmButton } from "@webmorph/ui";
import { useSidePanelStore } from "./store.js";

export const openSitePage = (page: "privacy" | "docs" | "support"): void =>
  void chrome.tabs.create({ url: `site/${page}.html` });

/** Asked before anything leaves the browser, once per receiver and again whenever CONSENT_VERSION changes. */
export function AiConsent(): React.JSX.Element | null {
  const { consentRequest, answerConsent, privacy } = useSidePanelStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const kind = consentRequest?.kind;

  useEffect(() => {
    if (kind) dialog.current?.showModal();
  }, [kind]);

  if (!kind) return null;
  const name = kind === "voice" ? "Google" : PROVIDERS[kind].name;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="consent-title"
      onCancel={(e) => {
        e.preventDefault();
        answerConsent(false);
      }}
      className="wm-card m-auto max-h-[92vh] w-[min(26rem,94vw)] overflow-y-auto p-4 text-xs leading-relaxed text-zinc-900 backdrop:bg-black/50 dark:text-zinc-100"
    >
      <div className="tone-green flex items-center gap-2.5">
        <span className="wm-chip">
          {kind === "voice" ? <Mic className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
        </span>
        <h2 id="consent-title" className="text-sm font-bold">
          {kind === "voice" ? "Use voice typing?" : `Send page content to ${name}?`}
        </h2>
      </div>

      {kind === "voice" ? (
        <p className="mt-3">
          Chrome turns your speech into text with Google&apos;s speech service, so your recording
          goes to Google. We receive and store nothing. You can check the text before you send it.
        </p>
      ) : (
        <>
          <p className="mt-3">
            To plan the edit you ask for, each AI request sends this straight from your browser to{" "}
            {name}:
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>what you type, and your last few messages in this chat</li>
            <li>
              the part of the page you chose: its HTML, visible text, styles, layout, the page
              address without its query, and the labels of your recent edits
            </li>
            {privacy.allowScreenshotSharing && (
              <li>a screenshot of the visible part of the tab (you turned this on)</li>
            )}
          </ul>
          <p className="mt-2">
            <b>Left out:</b> what is typed in form fields, passwords, cookies, browser storage and
            history. Emails, phone numbers, card numbers and keys are masked where we recognise
            them, but masking can miss things. Do not use AI on pages with private information.
          </p>
          <p className="mt-2">
            <b>Cost and storage:</b> {name} may charge your own account, and handles the data under
            its own terms. There is no server of ours in between, and we store nothing.
          </p>
        </>
      )}
      <p className="mt-2">
        You can take this back any time in Settings &gt; Privacy. Manual editing works without it.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        <WmButton size="xs" variant="primary" onClick={() => answerConsent(true)}>
          I agree
        </WmButton>
        <WmButton size="xs" onClick={() => answerConsent(false)}>
          No, thanks
        </WmButton>
        <WmButton size="xs" variant="ghost" onClick={() => openSitePage("privacy")}>
          Privacy policy
        </WmButton>
      </div>
    </dialog>
  );
}
