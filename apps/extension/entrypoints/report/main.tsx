import React from "react";
import ReactDOM from "react-dom/client";
import { ArrowRight, Download } from "lucide-react";
import type { ChangeItem } from "@webmorph/patch-engine";
import { WmButton } from "@webmorph/ui";
import type { ChangeReport } from "../../change-report.js";
import "./report.css";

function Value({ children, strong }: { children: string; strong?: boolean }): React.JSX.Element {
  return (
    <span className={`[overflow-wrap:anywhere] ${strong ? "font-semibold text-zinc-900" : "text-zinc-600"}`}>
      {/^#[0-9a-f]{6}$/i.test(children) && (
        <span
          className="mr-1.5 inline-block h-3 w-3 rounded-[4px] align-[-1px] ring-1 ring-black/20"
          style={{ background: children }}
        />
      )}
      {children || "empty"}
    </span>
  );
}

function Change({ item }: { item: ChangeItem }): React.JSX.Element {
  return (
    <div className="grid grid-cols-[9.5rem_1fr] gap-3 py-1.5">
      <dt className="text-zinc-600">{item.label}</dt>
      <dd>
        {item.note ? (
          <Value strong>{item.note}</Value>
        ) : (
          <>
            {item.before !== undefined && (
              <>
                <Value>{item.before}</Value>
                <ArrowRight aria-label="changed to" className="mx-2 inline h-3.5 w-3.5 align-[-2px] text-blue-600" />
              </>
            )}
            <Value strong>{item.after ?? ""}</Value>
          </>
        )}
      </dd>
    </div>
  );
}

function Picture({ label, src, fallback }: { label: string; src?: string; fallback: string }): React.JSX.Element {
  return (
    <figure className="min-w-0">
      <figcaption className="mb-1.5 text-xs font-semibold text-zinc-600">{label}</figcaption>
      {src ? (
        <img
          src={src}
          alt={`${label} the changes`}
          className="max-h-[150mm] w-full rounded-lg border border-zinc-200 bg-white object-contain object-top"
        />
      ) : (
        <div className="grid min-h-24 place-items-center rounded-lg border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-600">
          {fallback}
        </div>
      )}
    </figure>
  );
}

function Report({ report }: { report: ChangeReport }): React.JSX.Element {
  const elements = report.areas.flatMap((area) => area.changes);
  const count = elements.reduce((sum, change) => sum + change.items.length, 0);
  const date = new Date(report.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return (
    <div className="report-body min-h-screen bg-zinc-100 text-[13px] leading-relaxed text-zinc-900">
      <div className="sticky top-0 z-1 flex items-center justify-between gap-4 border-b border-zinc-200 bg-white px-6 py-3 print:hidden">
        <p className="text-zinc-600">In the print window, set the destination to “Save as PDF”.</p>
        <WmButton variant="primary" size="md" onClick={() => window.print()}>
          <Download className="h-4 w-4" /> Save as PDF
        </WmButton>
      </div>

      <main className="report-page mx-auto max-w-4xl space-y-5 p-6">
        <header className="rounded-2xl bg-linear-120 from-[#0a6cf0] to-[#5b3fe4] p-6 text-white">
          <h1 className="text-2xl font-bold leading-tight text-balance">{report.title || new URL(report.url).hostname}</h1>
          <p className="mt-1 text-white/90 [overflow-wrap:anywhere]">{report.url}</p>
          <p className="mt-4 font-semibold">
            Change report, {date}. {count} {count === 1 ? "change" : "changes"} on {elements.length}{" "}
            {elements.length === 1 ? "element" : "elements"}.
          </p>
        </header>

        {report.areas.map((area, i) => (
          <section key={i} className="break-inside-avoid rounded-2xl border border-zinc-200 bg-white p-5">
            <div className="break-inside-avoid">
              <h2 className="mb-3 text-base font-bold">{area.title}</h2>
              {(area.before || area.after) && (
                <div className="grid grid-cols-2 gap-4">
                  <Picture label="Before" src={area.before} fallback="This part was not on the page" />
                  <Picture label="After" src={area.after} fallback="This part was removed" />
                </div>
              )}
            </div>
            <div className="mt-4 space-y-3">
              {area.changes.map((change, j) => (
                <div key={j} className="break-inside-avoid">
                  <h3 className="font-semibold text-blue-700">{change.name}</h3>
                  <dl className="divide-y divide-zinc-100">
                    {change.items.map((item, k) => (
                      <Change key={k} item={item} />
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          </section>
        ))}

        {report.asked.length > 0 && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-5">
            <h2 className="mb-3 text-base font-bold">What the AI was asked</h2>
            <ol className="space-y-3">
              {report.asked.map(({ prompt, answer }, i) => (
                <li key={i} className="break-inside-avoid border-l-2 border-violet-400 pl-3 [overflow-wrap:anywhere]">
                  <p className="whitespace-pre-wrap font-semibold">“{prompt}”</p>
                  <p className="text-zinc-600">{answer}</p>
                </li>
              ))}
            </ol>
          </section>
        )}
      </main>
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root")!);
void chrome.storage.session.get("change_report").then((stored) => {
  const report = stored.change_report as ChangeReport | undefined;
  if (!report) {
    root.render(
      <p className="p-10 text-center text-sm">
        This report is no longer available. Open the website and make it again from the History tab.
      </p>,
    );
    return;
  }
  // Chrome suggests the title as the PDF's file name
  document.title = `Change report - ${new URL(report.url).hostname}`;
  root.render(<Report report={report} />);
});
