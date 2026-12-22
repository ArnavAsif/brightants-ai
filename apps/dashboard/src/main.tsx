import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import type { ProjectRecord } from "@webmorph/shared-schema";
import { WmBadge, WmButton } from "@webmorph/ui";
import {
  createSupabaseBrowserClient,
  isSupabaseBrowserConfigured,
} from "./utils/supabase/client.js";
import "./style.css";

interface HealthInfo {
  databaseMode?: string;
  defaultProvider?: string;
  defaultModel?: string;
  supabase?: { configured: boolean; tablesReady: boolean; message: string };
}

function DashboardApp(): React.JSX.Element {
  const [apiUrl, setApiUrl] = useState(
    (import.meta.env.VITE_API_URL as string | undefined) ?? "http://127.0.0.1:8787",
  );
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [providers, setProviders] = useState<Array<{ provider: string; configured: boolean }>>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("https://example.com");
  const [statusMsg, setStatusMsg] = useState("Connect to the local BrightAnts AI API gateway.");

  async function refresh() {
    try {
      const [hRes, pRes, provRes] = await Promise.all([
        fetch(`${apiUrl}/health`),
        fetch(`${apiUrl}/api/projects`),
        fetch(`${apiUrl}/api/providers`),
      ]);
      if (hRes.ok) {
        setHealth((await hRes.json()) as HealthInfo);
      }
      if (pRes.ok) {
        const data = (await pRes.json()) as { projects: ProjectRecord[] };
        setProjects(data.projects);
      }
      if (provRes.ok) {
        const data = (await provRes.json()) as {
          providers: Array<{ provider: string; configured: boolean }>;
        };
        setProviders(data.providers);
      }
      setStatusMsg("Connected to BrightAnts AI API");
    } catch {
      if (isSupabaseBrowserConfigured()) {
        try {
          const sb = createSupabaseBrowserClient();
          const { data, error } = await sb.from("projects").select("*");
          if (!error && data) {
            setProjects(
              data.map((r) => ({
                id: String(r.id),
                name: String(r.name),
                origin: String(r.origin),
                baseUrl: String(r.base_url),
                archived: Boolean(r.archived),
                createdAt: Number(r.created_at),
                updatedAt: Number(r.updated_at),
              })),
            );
            setStatusMsg("Connected directly to Supabase (API gateway offline).");
            return;
          }
        } catch {
          // ignore
        }
      }
      setStatusMsg("API offline — start `pnpm --filter @webmorph/api dev` to sync projects.");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || !newUrl.trim()) return;
    try {
      const origin = new URL(newUrl).origin;
      const res = await fetch(`${apiUrl}/api/projects`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim(), origin, baseUrl: newUrl.trim() }),
      });
      if (res.ok) {
        setNewName("");
        await refresh();
      }
    } catch {
      setStatusMsg("Please enter a valid http(s) URL.");
    }
  }

  return (
    <div className="max-w-5xl mx-auto p-6 space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
        <div>
          <h1 className="text-xl font-bold">BrightAnts AI Dashboard</h1>
          <p className="text-xs text-zinc-400">
            Manage client projects, revision approvals, and AI provider gateway status.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded border border-zinc-700 bg-zinc-900"
          />
          <WmButton variant="primary" onClick={refresh}>
            Reconnect
          </WmButton>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
        <span>{statusMsg}</span>
        {health?.databaseMode && (
          <WmBadge tone={health.databaseMode === "supabase" ? "success" : "warn"}>
            DB: {health.databaseMode}
          </WmBadge>
        )}
        {health?.supabase?.message && !health.supabase.tablesReady && (
          <span className="text-amber-400">{health.supabase.message}</span>
        )}
      </div>

      <section className="grid md:grid-cols-2 gap-4">
        <div className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/50 space-y-3">
          <h2 className="text-sm font-semibold">AI Providers</h2>
          <div className="flex flex-wrap gap-2">
            {providers.length === 0 ? (
              <span className="text-xs text-zinc-500">No gateway status loaded yet.</span>
            ) : (
              providers.map((p) => (
                <WmBadge key={p.provider} tone={p.configured ? "success" : "neutral"}>
                  {p.provider}: {p.configured ? "ready" : "unconfigured"}
                </WmBadge>
              ))
            )}
          </div>
        </div>

        <form
          onSubmit={createProject}
          className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/50 space-y-3"
        >
          <h2 className="text-sm font-semibold">New Client Project</h2>
          <div className="grid grid-cols-2 gap-2">
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Client Project Name"
              className="px-2.5 py-1.5 text-xs rounded border border-zinc-700 bg-zinc-950"
            />
            <input
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://client-site.com"
              className="px-2.5 py-1.5 text-xs rounded border border-zinc-700 bg-zinc-950"
            />
          </div>
          <WmButton type="submit" variant="primary">
            Create Project
          </WmButton>
        </form>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Projects ({projects.length})</h2>
        {projects.length === 0 ? (
          <div className="p-6 rounded-lg border border-dashed border-zinc-800 text-center text-xs text-zinc-500">
            No projects registered yet. Create one above or save a revision from the Chrome Extension.
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-3">
            {projects.map((p) => (
              <div key={p.id} className="p-4 rounded-lg border border-zinc-800 bg-zinc-900/40 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{p.name}</span>
                  <WmBadge tone="info">{p.origin}</WmBadge>
                </div>
                <div className="text-xs text-zinc-400 truncate">{p.baseUrl}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

const root = document.getElementById("root");
if (root) {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <DashboardApp />
    </React.StrictMode>,
  );
}
