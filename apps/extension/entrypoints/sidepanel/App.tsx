import React, { useEffect, useRef, useState } from "react";
import {
  Activity,
  Code2,
  Eye,
  GitBranch,
  Globe,
  History,
  Layers,
  Mic,
  MicOff,
  Moon,
  MousePointer2,
  PlusSquare,
  Power,
  Redo2,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Undo2,
  X,
} from "lucide-react";
import type {
  BreakpointName,
  DiagnosticsReport,
  EditOperation,
  ElementType,
  FeedbackComment,
  ProjectRecord,
  RevisionRecord,
  SectionType,
} from "@webmorph/shared-schema";
import type { LayerTreeNode } from "@webmorph/dom-engine";
import {
  requestRemoteAIEditPlan,
  tryDeterministicLocalPlan,
  type ConversationMemory,
} from "@webmorph/ai-engine";
import type { CollectedAIContext } from "@webmorph/context-engine";
import { VIEWPORT_PRESETS } from "@webmorph/responsive-engine";
import { PersistenceEngine } from "@webmorph/persistence-engine";
import type { ExportArtifact, ExportFormat } from "@webmorph/code-exporter";
import { createId, t } from "@webmorph/utils";
import { WmBadge, WmButton, WmCollapsibleSection } from "@webmorph/ui";
import {
  sendExtensionMessage,
  useSidePanelStore,
  validateGatewayUrl,
  type EditorRemoteState,
  type SidePanelTab,
} from "./store.js";

const persistence = new PersistenceEngine();

const ELEMENT_CATALOG: Array<{ type: ElementType; label: string }> = [
  { type: "heading", label: "Heading" },
  { type: "paragraph", label: "Paragraph" },
  { type: "button", label: "Button" },
  { type: "link", label: "Link" },
  { type: "image", label: "Image" },
  { type: "icon", label: "Icon" },
  { type: "badge", label: "Badge" },
  { type: "divider", label: "Divider" },
  { type: "spacer", label: "Spacer" },
  { type: "container", label: "Container" },
  { type: "flex-container", label: "Flex Container" },
  { type: "grid-container", label: "Grid Container" },
  { type: "card", label: "Card" },
  { type: "list", label: "List" },
  { type: "video", label: "Video" },
  { type: "input", label: "Input" },
  { type: "textarea", label: "Textarea" },
  { type: "select", label: "Select" },
  { type: "checkbox", label: "Checkbox" },
  { type: "radio", label: "Radio" },
  { type: "accordion", label: "Accordion" },
  { type: "tabs", label: "Tabs" },
];

const SECTION_CATALOG: SectionType[] = [
  "hero",
  "features",
  "services",
  "about",
  "testimonials",
  "pricing",
  "faq",
  "cta",
  "product-showcase",
  "product-grid",
  "gallery",
  "team",
  "statistics",
  "newsletter",
  "contact",
  "header",
  "footer",
];

const EXPORT_FORMATS: Array<{ id: ExportFormat; label: string }> = [
  { id: "html", label: "HTML" },
  { id: "css", label: "CSS" },
  { id: "responsive-css", label: "Responsive CSS" },
  { id: "json-patch", label: "JSON Patch" },
  { id: "react-jsx", label: "React JSX" },
  { id: "react-tsx", label: "React TSX" },
  { id: "nextjs", label: "Next.js" },
  { id: "tailwind", label: "Tailwind CSS" },
  { id: "shopify-liquid", label: "Shopify Liquid" },
  { id: "vue", label: "Vue SFC" },
  { id: "revision-report", label: "Revision Report" },
  { id: "diff", label: "Diff" },
];

export function App(): React.JSX.Element {
  const store = useSidePanelStore();
  const { theme, locale, activeTab, editor, domTree, lastError } = store;

  const [layerQuery, setLayerQuery] = useState("");
  const [aiInput, setAiInput] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [insertPos, setInsertPos] = useState<"before" | "after" | "inside-end" | "section-end">("after");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("nextjs");
  const [exportArtifact, setExportArtifact] = useState<ExportArtifact | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [comments, setComments] = useState<FeedbackComment[]>([]);
  const [newCommentText, setNewCommentText] = useState("");
  const [activeBreakpoint, setActiveBreakpoint] = useState<BreakpointName>("global");
  const [responsiveIssues, setResponsiveIssues] = useState<Array<{ selector: string; message: string }>>([]);
  const [customCssProp, setCustomCssProp] = useState("");
  const [customCssVal, setCustomCssVal] = useState("");
  const [contextTokens, setContextTokens] = useState({ used: 0, budget: 4000 });
  const [gatewayStatus, setGatewayStatus] = useState<{
    state: "idle" | "checking" | "ok" | "error";
    message: string;
  }>({ state: "idle", message: "" });

  const abortRef = useRef<AbortController | null>(null);
  const memoryRef = useRef<ConversationMemory>({});

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    // Restore persisted gateway URL, auth token, privacy, theme & locale across restarts
    void store.hydratePersistedSettings();
    // Sync initial state from active tab & listen for live content-script events
    refreshState();
    loadProjects();

    if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
      const listener = (msg: { type?: string; event?: string; payload?: EditorRemoteState }) => {
        if (msg?.type === "CONTENT_EVENT" && msg.event === "STATE_UPDATED" && msg.payload) {
          store.setEditorState(msg.payload);
        }
      };
      chrome.runtime.onMessage.addListener(listener);
      return () => chrome.runtime.onMessage.removeListener(listener);
    }
    return undefined;
  }, []);

  async function refreshState(): Promise<void> {
    const res = await sendExtensionMessage<EditorRemoteState>({ type: "GET_EDITOR_STATE" });
    if (res.ok && res.data) {
      store.setEditorState(res.data);
      const treeRes = await sendExtensionMessage<LayerTreeNode>({ type: "GET_DOM_TREE", maxDepth: 6 });
      if (treeRes.ok && treeRes.data) store.setDomTree(treeRes.data);
    } else if (res.error) {
      store.setLastError(res.error);
    }
  }

  async function loadProjects(): Promise<void> {
    try {
      const list = await persistence.listProjects();
      setProjects(list);
      if (list[0]) {
        const cmts = await persistence.listComments(list[0].id);
        setComments(cmts);
      }
    } catch {
      // IndexedDB unavailable in restricted preview
    }
  }

  async function toggleEditor(): Promise<void> {
    const res = await sendExtensionMessage<EditorRemoteState>({
      type: "TOGGLE_EDITOR",
      enabled: !editor.enabled,
    });
    if (res.ok && res.data) {
      store.setEditorState(res.data);
      if (res.data.enabled) {
        const treeRes = await sendExtensionMessage<LayerTreeNode>({ type: "GET_DOM_TREE", maxDepth: 6 });
        if (treeRes.ok && treeRes.data) store.setDomTree(treeRes.data);
      }
    } else if (res.error) {
      store.setLastError(res.error);
    }
  }

  async function applyOps(operations: EditOperation[], label: string): Promise<void> {
    const res = await sendExtensionMessage<{ state: EditorRemoteState }>({
      type: "APPLY_OPERATIONS",
      operations,
      label,
      source: "manual",
      previewOnly: false,
    });
    if (res.ok && res.data?.state) {
      store.setEditorState(res.data.state);
    } else if (res.error) {
      store.setLastError(res.error);
    }
  }

  async function setStyleProp(prop: string, value: string): Promise<void> {
    if (!editor.selected) return;
    if (activeBreakpoint !== "global") {
      await applyOps(
        [
          {
            type: "addResponsiveRule",
            target: "selected-element",
            breakpoint: activeBreakpoint,
            properties: { [prop]: value },
          },
        ],
        `Responsive ${activeBreakpoint}: ${prop}`,
      );
      return;
    }
    await applyOps(
      [{ type: "setStyle", target: "selected-element", properties: { [prop]: value }, important: false }],
      `Set ${prop}: ${value}`,
    );
  }

  async function handleAiSubmit(promptOverride?: string): Promise<void> {
    const prompt = (promptOverride ?? aiInput).trim();
    if (!prompt || aiBusy) return;
    setAiInput("");

    const userMsgId = createId("msg");
    const assistantMsgId = createId("msg");
    store.addChatEntry({ id: userMsgId, role: "user", content: prompt });
    store.addChatEntry({
      id: assistantMsgId,
      role: "assistant",
      content: "Analyzing page context & design system...",
      status: "streaming",
    });

    setAiBusy(true);
    abortRef.current = new AbortController();

    try {
      const ctxRes = await sendExtensionMessage<CollectedAIContext>({
        type: "COLLECT_AI_CONTEXT",
        scope: store.aiScope,
        prompt,
      });

      if (!ctxRes.ok || !ctxRes.data) {
        store.updateChatEntry(assistantMsgId, {
          content: ctxRes.error?.message ?? "Could not collect page context. Activate the editor first.",
          status: "error",
        });
        return;
      }

      const context = ctxRes.data;
      setContextTokens({ used: context.estimatedTokens, budget: context.tokenBudget });

      // 1. Try deterministic local solver first (instant, zero token cost, works in local-only mode)
      const localPlan = tryDeterministicLocalPlan(prompt, context, memoryRef.current);
      if (localPlan) {
        if (localPlan.requiresClarification || localPlan.operations.length === 0) {
          store.updateChatEntry(assistantMsgId, {
            content: localPlan.clarificationQuestion ?? localPlan.summary,
            plan: localPlan,
            status: "ready",
          });
          return;
        }
        const prevRes = await sendExtensionMessage<{ state?: EditorRemoteState }>({
          type: "PREVIEW_AI_PLAN",
          plan: localPlan,
        });
        if (prevRes.ok && prevRes.data?.state) store.setEditorState(prevRes.data.state);
        store.updateChatEntry(assistantMsgId, {
          content: `${localPlan.summary} (${localPlan.operations.length} change${localPlan.operations.length === 1 ? "" : "s"} previewing live)`,
          plan: localPlan,
          status: "ready",
        });
        return;
      }

      if (store.privacy.localOnlyMode || !store.privacy.allowAiContextSharing) {
        store.updateChatEntry(assistantMsgId, {
          content:
            "Local-only privacy mode is enabled. This complex request requires a configured AI gateway, or try a direct editing prompt (size, color, icon, sticky, section, spacing).",
          status: "error",
        });
        return;
      }

      const gatewayCheck = validateGatewayUrl(store.aiGatewayUrl);
      if (!gatewayCheck.valid || !gatewayCheck.normalized) {
        store.updateChatEntry(assistantMsgId, {
          content: gatewayCheck.error ?? "Invalid AI Gateway URL. Update it in the Diag tab.",
          status: "error",
        });
        return;
      }

      // 2. Request structured plan from AI Gateway with SSE streaming
      let streamed = "";
      const remote = await requestRemoteAIEditPlan({
        gatewayUrl: gatewayCheck.normalized,
        authToken: store.aiGatewayToken.trim() || undefined,
        prompt,
        locale,
        modelConfig: store.modelConfig,
        context,
        conversationHistory: store.chat.map((c) => ({ role: c.role, content: c.content })),
        callbacks: {
          signal: abortRef.current.signal,
          onToken: (delta) => {
            streamed += delta;
            store.updateChatEntry(assistantMsgId, { content: streamed.slice(-400), status: "streaming" });
          },
        },
      });

      if (remote.error || !remote.plan) {
        store.updateChatEntry(assistantMsgId, {
          content: remote.error ?? "AI gateway did not return a valid structured edit plan.",
          status: "error",
        });
        return;
      }

      if (remote.plan.requiresClarification || remote.plan.operations.length === 0) {
        store.updateChatEntry(assistantMsgId, {
          content:
            remote.plan.clarificationQuestion ??
            `${remote.plan.summary} — Please reply with more detail (for example, which icon name or style you want).`,
          plan: remote.plan,
          status: "ready",
        });
        return;
      }

      const prevRes = await sendExtensionMessage<{ state?: EditorRemoteState }>({
        type: "PREVIEW_AI_PLAN",
        plan: remote.plan,
      });
      if (prevRes.ok && prevRes.data?.state) store.setEditorState(prevRes.data.state);
      store.updateChatEntry(assistantMsgId, {
        content: `${remote.plan.summary} (${remote.plan.operations.length} change${remote.plan.operations.length === 1 ? "" : "s"} previewing live)`,
        plan: remote.plan,
        status: "ready",
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "AI request failed or cancelled";
      const isNetworkDown =
        /failed to fetch|networkerror|load failed|err_connection_refused/i.test(rawMsg);
      store.updateChatEntry(assistantMsgId, {
        content: isNetworkDown
          ? `Cannot reach BrightAnts AI Gateway at ${store.aiGatewayUrl}. Check your Vercel Gateway URL in the Diag tab (or start the local API server for localhost).`
          : rawMsg,
        status: "error",
      });
    } finally {
      setAiBusy(false);
      abortRef.current = null;
    }
  }

  function startVoiceInput(): void {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      store.setLastError({
        code: "UNSUPPORTED_BROWSER_FEATURE",
        message: "Web Speech API is not supported in this browser environment.",
      });
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = locale === "bn" ? "bn-BD" : "en-US";
    rec.interimResults = false;
    setVoiceActive(true);
    rec.onresult = (e) => {
      const transcript = e.results[0]?.[0]?.transcript ?? "";
      // Place transcript into prompt box for review before executing potentially destructive edits
      setAiInput(transcript);
      setVoiceActive(false);
    };
    rec.onerror = () => setVoiceActive(false);
    rec.onend = () => setVoiceActive(false);
    rec.start();
  }

  async function saveCurrentRevision(): Promise<void> {
    if (!editor.url) return;
    let project = projects.find((p) => editor.url.startsWith(p.origin));
    if (!project) {
      project = await persistence.createProject({
        name: editor.title || new URL(editor.url).hostname,
        url: editor.url,
      });
    }
    const page = await persistence.ensurePage({
      projectId: project.id,
      url: editor.url,
      title: editor.title,
    });
    const rev = await persistence.createRevision({
      projectId: project.id,
      pageId: page.id,
      name: `Revision ${new Date().toLocaleTimeString()}`,
      transactions: editor.history.transactions,
    });
    setRevisions((prev) => [rev, ...prev]);
    await loadProjects();
  }

  async function runExport(fmt: ExportFormat): Promise<void> {
    setExportFormat(fmt);
    const res = await sendExtensionMessage<ExportArtifact>({ type: "EXPORT_CHANGES", format: fmt });
    if (res.ok && res.data) setExportArtifact(res.data);
  }

  async function refreshDiagnostics(): Promise<void> {
    const res = await sendExtensionMessage<DiagnosticsReport>({ type: "GET_DIAGNOSTICS" });
    if (res.ok && res.data) store.setDiagnosticsReport(res.data);
  }

  function renderLayerNode(node: LayerTreeNode, depth = 0): React.JSX.Element | null {
    const q = layerQuery.trim().toLowerCase();
    const matchesSelf =
      !q ||
      node.label.toLowerCase().includes(q) ||
      node.tagName.toLowerCase().includes(q) ||
      node.selector.toLowerCase().includes(q);
    const childEls = node.children
      .map((c) => renderLayerNode(c, depth + 1))
      .filter((x): x is React.JSX.Element => x !== null);
    if (!matchesSelf && childEls.length === 0) return null;

    const isSelected = editor.selected?.editorId === node.editorId;
    return (
      <div key={node.editorId}>
        <div
          style={{ paddingLeft: `${depth * 12 + 6}px` }}
          className={`flex items-center justify-between py-1 pr-2 text-[11px] rounded cursor-pointer ${
            isSelected
              ? "bg-blue-600 text-white"
              : "hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200"
          }`}
          onClick={async () => {
            const res = await sendExtensionMessage<EditorRemoteState>({
              type: "SELECT_ELEMENT",
              target: node.editorId,
            });
            if (res.ok && res.data) store.setEditorState(res.data);
          }}
        >
          <span className="truncate font-mono">
            <span className="opacity-60">&lt;{node.tagName}&gt;</span> {node.label}
          </span>
          <span className="flex items-center gap-1 shrink-0 ml-2">
            {node.locked && <WmBadge tone="warn">L</WmBadge>}
            {node.hidden && <WmBadge tone="neutral">H</WmBadge>}
          </span>
        </div>
        {childEls}
      </div>
    );
  }

  // Dedicated Client Meeting Mode (Phase 14)
  if (editor.mode === "client-meeting") {
    return (
      <div className="min-h-screen flex flex-col bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 p-4 space-y-4">
        <header className="flex items-center justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
          <div>
            <h1 className="text-sm font-semibold">{t(locale, "client.title")}</h1>
            <p className="text-[11px] text-zinc-500">{editor.title || editor.url}</p>
          </div>
          <WmButton
            size="xs"
            onClick={() => sendExtensionMessage({ type: "SET_MODE", mode: "edit" })}
          >
            {t(locale, "client.exit")}
          </WmButton>
        </header>

        <div className="flex items-center gap-2">
          <WmButton
            variant={store.compareOriginal ? "primary" : "secondary"}
            onClick={async () => {
              store.setCompareOriginal(true);
              await sendExtensionMessage({ type: "TOGGLE_COMPARE", showOriginal: true });
            }}
          >
            {t(locale, "client.showOriginal")}
          </WmButton>
          <WmButton
            variant={!store.compareOriginal ? "primary" : "secondary"}
            onClick={async () => {
              store.setCompareOriginal(false);
              await sendExtensionMessage({ type: "TOGGLE_COMPARE", showOriginal: false });
            }}
          >
            {t(locale, "client.showModified")}
          </WmButton>
          <WmButton variant="primary" onClick={saveCurrentRevision}>
            {t(locale, "client.approve")}
          </WmButton>
        </div>

        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Client Feedback ({comments.length})
          </h2>
          <div className="flex gap-2">
            <input
              value={newCommentText}
              onChange={(e) => setNewCommentText(e.target.value)}
              placeholder="Record client comment or approval note..."
              className="flex-1 px-2.5 py-1.5 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
            />
            <WmButton
              variant="primary"
              onClick={async () => {
                if (!newCommentText.trim()) return;
                const proj = projects[0] ?? (await persistence.createProject({ name: editor.title || "Client Site", url: editor.url || "https://example.com" }));
                const created = await persistence.addComment({
                  projectId: proj.id,
                  pageUrl: editor.url,
                  scope: editor.selected ? "element" : "page",
                  targetSelector: editor.selected?.selector,
                  author: "Client",
                  body: newCommentText.trim(),
                  status: "pending",
                  annotations: [],
                });
                setComments((prev) => [...prev, created]);
                setNewCommentText("");
              }}
            >
              {t(locale, "client.addComment")}
            </WmButton>
          </div>
          <div className="space-y-1.5">
            {comments.map((c) => (
              <div
                key={c.id}
                className="p-2 rounded border border-zinc-200 dark:border-zinc-800 flex items-center justify-between"
              >
                <div>
                  <div className="text-xs font-medium">{c.body}</div>
                  <div className="text-[10px] text-zinc-500">
                    {c.author} · {c.scope} {c.targetSelector ? `(${c.targetSelector})` : ""}
                  </div>
                </div>
                <WmBadge tone={c.status === "approved" ? "success" : "info"}>{c.status}</WmBadge>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  const tabs: Array<{ id: SidePanelTab; label: string; icon: React.ReactNode }> = [
    { id: "layers", label: t(locale, "tabs.layers"), icon: <Layers className="w-3.5 h-3.5" /> },
    { id: "properties", label: t(locale, "tabs.properties"), icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
    { id: "ai", label: t(locale, "tabs.ai"), icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: "components", label: t(locale, "tabs.components"), icon: <PlusSquare className="w-3.5 h-3.5" /> },
    { id: "responsive", label: "Resp", icon: <Smartphone className="w-3.5 h-3.5" /> },
    { id: "revisions", label: t(locale, "tabs.revisions"), icon: <History className="w-3.5 h-3.5" /> },
    { id: "export", label: t(locale, "tabs.export"), icon: <Code2 className="w-3.5 h-3.5" /> },
    { id: "diagnostics", label: "Diag", icon: <Activity className="w-3.5 h-3.5" /> },
  ];

  const sel = editor.selected;

  return (
    <div className="h-screen flex flex-col bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 select-none">
      {/* Top Bar */}
      <header className="flex items-center justify-between px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-5 h-5 rounded bg-blue-600 text-white flex items-center justify-center font-bold text-[11px]">
            B
          </div>
          <span className="font-semibold text-xs truncate">{t(locale, "app.name")}</span>
          <WmBadge tone={editor.enabled ? "success" : "neutral"}>
            {editor.enabled ? "LIVE" : "OFF"}
          </WmBadge>
        </div>

        <div className="flex items-center gap-1">
          <WmButton
            size="xs"
            variant={editor.enabled ? "danger" : "primary"}
            onClick={toggleEditor}
            title={editor.enabled ? t(locale, "toolbar.deactivate") : t(locale, "toolbar.activate")}
          >
            <Power className="w-3 h-3" />
            <span>{editor.enabled ? "Stop" : "Edit"}</span>
          </WmButton>
          <WmButton
            size="xs"
            variant="ghost"
            disabled={editor.history.undoCount === 0}
            onClick={async () => {
              const r = await sendExtensionMessage<EditorRemoteState>({ type: "UNDO" });
              if (r.ok && r.data) store.setEditorState(r.data);
            }}
            title={t(locale, "toolbar.undo")}
            aria-label={t(locale, "toolbar.undo")}
          >
            <Undo2 className="w-3.5 h-3.5" />
          </WmButton>
          <WmButton
            size="xs"
            variant="ghost"
            disabled={editor.history.redoCount === 0}
            onClick={async () => {
              const r = await sendExtensionMessage<EditorRemoteState>({ type: "REDO" });
              if (r.ok && r.data) store.setEditorState(r.data);
            }}
            title={t(locale, "toolbar.redo")}
            aria-label={t(locale, "toolbar.redo")}
          >
            <Redo2 className="w-3.5 h-3.5" />
          </WmButton>
          <WmButton
            size="xs"
            variant="ghost"
            onClick={() => store.setLocale(locale === "en" ? "bn" : "en")}
            title="Switch Language (English / বাংলা)"
            aria-label="Switch Language"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="text-[10px] uppercase">{locale}</span>
          </WmButton>
          <WmButton
            size="xs"
            variant="ghost"
            onClick={() => store.setTheme(theme === "dark" ? "light" : "dark")}
            title="Toggle Theme"
            aria-label="Toggle Theme"
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </WmButton>
        </div>
      </header>

      {/* Mode & Compare Sub-Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 shrink-0 gap-1">
        <div className="flex items-center gap-1">
          {(["edit", "interact", "preview", "client-meeting"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={async () => {
                const r = await sendExtensionMessage<EditorRemoteState>({ type: "SET_MODE", mode: m });
                if (r.ok && r.data) store.setEditorState(r.data);
              }}
              className={`px-2 py-0.5 text-[10px] rounded font-medium cursor-pointer ${
                editor.mode === m
                  ? "bg-blue-600 text-white"
                  : "text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-800"
              }`}
            >
              {m === "client-meeting" ? "Client" : m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={async () => {
            const next = !store.compareOriginal;
            store.setCompareOriginal(next);
            await sendExtensionMessage({ type: "TOGGLE_COMPARE", showOriginal: next });
          }}
          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded border cursor-pointer ${
            store.compareOriginal
              ? "border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-300"
              : "border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400"
          }`}
        >
          <Eye className="w-3 h-3" />
          <span>{store.compareOriginal ? "Original" : "Compare"}</span>
        </button>
      </div>

      {/* Actionable Error Banner */}
      {lastError && (
        <div
          role="alert"
          className="px-3 py-2 bg-red-50 dark:bg-red-950/50 border-b border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[11px] flex items-start justify-between gap-2"
        >
          <div>
            <div className="font-semibold">{lastError.code}: {lastError.message}</div>
            {lastError.actionableHint && <div className="opacity-80 mt-0.5">{lastError.actionableHint}</div>}
          </div>
          <button type="button" onClick={() => store.setLastError(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Tab Strip */}
      <nav
        aria-label="Editor panels"
        className="grid grid-cols-8 border-b border-zinc-200 dark:border-zinc-800 shrink-0"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              store.setActiveTab(tab.id);
              if (tab.id === "diagnostics") refreshDiagnostics();
              if (tab.id === "export") runExport(exportFormat);
            }}
            className={`flex flex-col items-center justify-center py-1.5 gap-0.5 text-[10px] border-b-2 cursor-pointer transition-colors ${
              activeTab === tab.id
                ? "border-blue-600 text-blue-600 dark:text-blue-400 font-semibold"
                : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            }`}
          >
            {tab.icon}
            <span className="truncate max-w-full px-0.5">{tab.label}</span>
          </button>
        ))}
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto">
        {/* LAYERS TAB */}
        {activeTab === "layers" && (
          <div className="p-2 space-y-2">
            <div className="flex gap-1.5">
              <input
                value={layerQuery}
                onChange={(e) => setLayerQuery(e.target.value)}
                placeholder={t(locale, "layers.searchPlaceholder")}
                className="flex-1 px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
              />
              <WmButton
                size="xs"
                onClick={async () => {
                  const res = await sendExtensionMessage<LayerTreeNode>({ type: "GET_DOM_TREE", maxDepth: 6 });
                  if (res.ok && res.data) store.setDomTree(res.data);
                }}
              >
                Refresh
              </WmButton>
            </div>
            {domTree ? renderLayerNode(domTree) : (
              <p className="text-xs text-zinc-500 p-4 text-center">{t(locale, "layers.empty")}</p>
            )}
          </div>
        )}

        {/* PROPERTIES TAB (15 Sections) */}
        {activeTab === "properties" && (
          <div>
            {!sel ? (
              <div className="p-6 text-center space-y-2 text-zinc-500">
                <MousePointer2 className="w-6 h-6 mx-auto opacity-50" />
                <p className="text-xs">{t(locale, "props.noSelection")}</p>
              </div>
            ) : (
              <>
                {/* Breadcrumbs & Quick Actions */}
                <div className="px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold truncate">{sel.selector}</span>
                    <div className="flex items-center gap-1">
                      <WmBadge tone="info">{sel.capability}</WmBadge>
                      <WmButton
                        size="xs"
                        variant="ghost"
                        onClick={() => sendExtensionMessage({ type: "RESET_ELEMENT", target: "selected-element" })}
                        title={t(locale, "props.resetElement")}
                      >
                        <RotateCcw className="w-3 h-3" />
                      </WmButton>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1 text-[10px] text-zinc-500">
                    {sel.breadcrumbs.map((b, i) => (
                      <button
                        key={b.editorId}
                        type="button"
                        onClick={async () => {
                          const r = await sendExtensionMessage<EditorRemoteState>({
                            type: "SELECT_ELEMENT",
                            target: b.editorId,
                          });
                          if (r.ok && r.data) store.setEditorState(r.data);
                        }}
                        className="hover:text-blue-500 cursor-pointer"
                      >
                        {i > 0 ? "› " : ""}{b.tagName}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 1. Content */}
                <WmCollapsibleSection title={t(locale, "props.content")}>
                  <textarea
                    rows={2}
                    defaultValue={sel.textContent}
                    key={`txt-${sel.editorId}-${sel.textContent}`}
                    onBlur={(e) => {
                      if (e.target.value !== sel.textContent) {
                        applyOps(
                          [
                            {
                              type: "setText",
                              target: "selected-element",
                              text: e.target.value,
                              preserveNestedMarkup: true,
                            },
                          ],
                          "Update element text",
                        );
                      }
                    }}
                    className="w-full px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                  />
                  {sel.tagName === "img" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        placeholder="Image URL"
                        defaultValue={sel.attributes["src"] ?? ""}
                        onBlur={(e) =>
                          applyOps(
                            [{ type: "replaceImage", target: "selected-element", src: e.target.value }],
                            "Replace image src",
                          )
                        }
                        className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                      />
                      <input
                        placeholder="Alt text"
                        defaultValue={sel.attributes["alt"] ?? ""}
                        onBlur={(e) =>
                          applyOps(
                            [{ type: "setAttribute", target: "selected-element", attributes: { alt: e.target.value } }],
                            "Update image alt",
                          )
                        }
                        className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1">
                    <WmButton
                      size="xs"
                      onClick={() =>
                        applyOps(
                          [
                            {
                              type: "setStyle",
                              target: "selected-element",
                              properties: { display: "inline-flex", "align-items": "center", gap: "8px" },
                              important: false,
                            },
                            {
                              type: "insertIcon",
                              target: "selected-element",
                              position: "inside-end",
                              icon: "arrow-right",
                              size: 16,
                              strokeWidth: 2,
                              ariaHidden: true,
                            },
                          ],
                          "Add arrow icon",
                        )
                      }
                    >
                      + Arrow Icon
                    </WmButton>
                    <WmButton
                      size="xs"
                      onClick={() =>
                        applyOps(
                          [{ type: "duplicateElement", target: "selected-element", position: "after" }],
                          "Duplicate element",
                        )
                      }
                    >
                      Duplicate
                    </WmButton>
                    <WmButton
                      size="xs"
                      variant="danger"
                      onClick={() =>
                        applyOps(
                          [{ type: "removeElement", target: "selected-element", softHide: false }],
                          "Delete element",
                        )
                      }
                    >
                      Delete
                    </WmButton>
                  </div>
                </WmCollapsibleSection>

                {/* 2. Layout */}
                <WmCollapsibleSection title={t(locale, "props.layout")} defaultOpen={false}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["display", "flex-direction", "justify-content", "align-items", "gap", "overflow"] as const).map(
                      (prop) => (
                        <label key={prop} className="space-y-0.5">
                          <span className="text-[10px] text-zinc-500">{prop}</span>
                          <input
                            defaultValue={sel.computedStyles[prop] ?? ""}
                            key={`${sel.editorId}-${prop}-${sel.computedStyles[prop]}`}
                            onBlur={(e) => setStyleProp(prop, e.target.value)}
                            className="w-full px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                          />
                        </label>
                      ),
                    )}
                  </div>
                </WmCollapsibleSection>

                {/* 3. Dimensions */}
                <WmCollapsibleSection title={t(locale, "props.dimensions")} defaultOpen={false}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["width", "height", "min-width", "max-width", "min-height", "max-height"] as const).map(
                      (prop) => (
                        <label key={prop} className="space-y-0.5">
                          <span className="text-[10px] text-zinc-500">{prop}</span>
                          <input
                            defaultValue={sel.computedStyles[prop] ?? ""}
                            key={`${sel.editorId}-${prop}-${sel.computedStyles[prop]}`}
                            onBlur={(e) => setStyleProp(prop, e.target.value)}
                            className="w-full px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                          />
                        </label>
                      ),
                    )}
                  </div>
                </WmCollapsibleSection>

                {/* 4. Typography */}
                <WmCollapsibleSection title={t(locale, "props.typography")}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["font-size", "font-weight", "line-height", "letter-spacing", "text-align", "font-family"] as const).map(
                      (prop) => (
                        <label key={prop} className="space-y-0.5">
                          <span className="text-[10px] text-zinc-500">{prop}</span>
                          <input
                            defaultValue={sel.computedStyles[prop] ?? ""}
                            key={`${sel.editorId}-${prop}-${sel.computedStyles[prop]}`}
                            onBlur={(e) => setStyleProp(prop, e.target.value)}
                            className="w-full px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                          />
                        </label>
                      ),
                    )}
                  </div>
                </WmCollapsibleSection>

                {/* 5. Spacing */}
                <WmCollapsibleSection title={t(locale, "props.spacing")}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-right", "margin-bottom", "margin-left"] as const).map(
                      (prop) => (
                        <label key={prop} className="space-y-0.5">
                          <span className="text-[10px] text-zinc-500">{prop}</span>
                          <input
                            defaultValue={sel.computedStyles[prop] ?? ""}
                            key={`${sel.editorId}-${prop}-${sel.computedStyles[prop]}`}
                            onBlur={(e) => setStyleProp(prop, e.target.value)}
                            className="w-full px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                          />
                        </label>
                      ),
                    )}
                  </div>
                </WmCollapsibleSection>

                {/* 6. Colors & Background */}
                <WmCollapsibleSection title={`${t(locale, "props.colors")} & ${t(locale, "props.background")}`}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["color", "background-color", "background-image", "opacity"] as const).map((prop) => (
                      <label key={prop} className="space-y-0.5">
                        <span className="text-[10px] text-zinc-500">{prop}</span>
                        <input
                          defaultValue={sel.computedStyles[prop] ?? ""}
                          key={`${sel.editorId}-${prop}-${sel.computedStyles[prop]}`}
                          onBlur={(e) => setStyleProp(prop, e.target.value)}
                          className="w-full px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                        />
                      </label>
                    ))}
                  </div>
                </WmCollapsibleSection>

                {/* 7. Border & Effects */}
                <WmCollapsibleSection title={`${t(locale, "props.border")} & ${t(locale, "props.effects")}`} defaultOpen={false}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["border", "border-radius", "box-shadow", "filter"] as const).map((prop) => (
                      <label key={prop} className="space-y-0.5">
                        <span className="text-[10px] text-zinc-500">{prop}</span>
                        <input
                          defaultValue={sel.computedStyles[prop] ?? ""}
                          key={`${sel.editorId}-${prop}-${sel.computedStyles[prop]}`}
                          onBlur={(e) => setStyleProp(prop, e.target.value)}
                          className="w-full px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                        />
                      </label>
                    ))}
                  </div>
                </WmCollapsibleSection>

                {/* 8. Position & Transform */}
                <WmCollapsibleSection title={`${t(locale, "props.position")} & ${t(locale, "props.transform")}`} defaultOpen={false}>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(["position", "top", "left", "z-index", "transform", "transform-origin"] as const).map((prop) => (
                      <label key={prop} className="space-y-0.5">
                        <span className="text-[10px] text-zinc-500">{prop}</span>
                        <input
                          defaultValue={sel.computedStyles[prop] ?? ""}
                          key={`${sel.editorId}-${prop}-${sel.computedStyles[prop]}`}
                          onBlur={(e) => setStyleProp(prop, e.target.value)}
                          className="w-full px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                        />
                      </label>
                    ))}
                  </div>
                </WmCollapsibleSection>

                {/* 9. Animation */}
                <WmCollapsibleSection title={t(locale, "props.animation")} defaultOpen={false}>
                  <div className="flex flex-wrap gap-1">
                    {(["fade-in", "slide-up", "scale-in", "hover-lift", "scroll-reveal", "sticky"] as const).map(
                      (preset) => (
                        <WmButton
                          key={preset}
                          size="xs"
                          onClick={() =>
                            applyOps(
                              [
                                {
                                  type: "addAnimation",
                                  target: "selected-element",
                                  preset,
                                  durationMs: 450,
                                  delayMs: 0,
                                  easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                                  iterations: 1,
                                  direction: "normal",
                                  fillMode: "both",
                                  trigger: preset === "scroll-reveal" ? "scroll" : preset === "hover-lift" ? "hover" : "load",
                                  respectReducedMotion: true,
                                },
                              ],
                              `Add ${preset} animation`,
                            )
                          }
                        >
                          {preset}
                        </WmButton>
                      ),
                    )}
                  </div>
                </WmCollapsibleSection>

                {/* 10. Accessibility */}
                <WmCollapsibleSection title={t(locale, "props.accessibility")} defaultOpen={false}>
                  <div className="text-[11px] space-y-1">
                    <div>Role: <span className="font-mono">{sel.accessibility.role ?? "implicit"}</span></div>
                    <div>Focusable: <span className="font-mono">{String(sel.accessibility.focusable)}</span></div>
                    {sel.accessibility.warnings.length > 0 ? (
                      sel.accessibility.warnings.map((w, i) => (
                        <div key={i} className="text-amber-600 dark:text-amber-400">⚠ {w}</div>
                      ))
                    ) : (
                      <div className="text-emerald-600 dark:text-emerald-400">No immediate accessibility issues</div>
                    )}
                  </div>
                </WmCollapsibleSection>

                {/* 11. Advanced CSS */}
                <WmCollapsibleSection title={t(locale, "props.advancedCss")} defaultOpen={false}>
                  <div className="flex gap-1">
                    <input
                      value={customCssProp}
                      onChange={(e) => setCustomCssProp(e.target.value)}
                      placeholder="property"
                      className="w-1/2 px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                    />
                    <input
                      value={customCssVal}
                      onChange={(e) => setCustomCssVal(e.target.value)}
                      placeholder="value"
                      className="w-1/2 px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                    />
                  </div>
                  <WmButton
                    size="xs"
                    variant="primary"
                    onClick={() => {
                      if (!customCssProp.trim() || !customCssVal.trim()) return;
                      setStyleProp(customCssProp.trim(), customCssVal.trim());
                      setCustomCssProp("");
                      setCustomCssVal("");
                    }}
                  >
                    Apply Declaration
                  </WmButton>
                </WmCollapsibleSection>
              </>
            )}
          </div>
        )}

        {/* AI ASSISTANT TAB */}
        {activeTab === "ai" && (
          <div className="flex flex-col h-full p-3 space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <select
                aria-label="AI Provider"
                value={store.modelConfig.provider}
                onChange={(e) => {
                  const nextProvider = e.target.value as typeof store.modelConfig.provider;
                  const defaultModelByProvider: Record<typeof nextProvider, string> = {
                    gemini: "auto",
                    openai: "gpt-4.1-mini",
                    anthropic: "claude-3-5-sonnet-latest",
                    "openai-compatible": "gpt-4.1-mini",
                    ollama: "llama3.2",
                  };
                  store.setModelConfig({
                    provider: nextProvider,
                    model: defaultModelByProvider[nextProvider],
                  });
                }}
                className="px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="openai-compatible">OpenAI-Compatible</option>
                <option value="ollama">Local Ollama</option>
              </select>
              <select
                aria-label="Context Scope"
                value={store.aiScope}
                onChange={(e) => store.setAiScope(e.target.value as typeof store.aiScope)}
                className="px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              >
                <option value="selected-element">Selected Element</option>
                <option value="current-section">Current Section</option>
                <option value="current-viewport">Current Viewport</option>
                <option value="current-page">Current Page</option>
              </select>
            </div>

            {store.modelConfig.provider === "gemini" ? (
              <select
                aria-label="Gemini Model"
                value={store.modelConfig.model}
                onChange={(e) => store.setModelConfig({ model: e.target.value })}
                className="w-full px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px]"
              >
                <option value="auto">Auto (Hydrogen → Helium → 3.8 Flash → 3.5 Flash Lite)</option>
                <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Best UI + Fast)</option>
                <option value="gemini-helium">Gemini Helium (Deep Redesign)</option>
                <option value="gemini-3.8-flash">Gemini 3.8 Flash (Smart + Fast)</option>
                <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite (High Quota 500/day)</option>
                <option value="gemini-3.1-flash-lite">Gemini 3.1 Flash Lite (High Quota 500/day)</option>
                <option value="gemini-3-flash-preview">Gemini 3 Flash</option>
              </select>
            ) : (
              <input
                aria-label="AI Model"
                value={store.modelConfig.model}
                onChange={(e) => store.setModelConfig({ model: e.target.value })}
                placeholder="Model ID"
                className="w-full px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-mono"
              />
            )}

            <div className="flex items-center justify-between text-[10px] text-zinc-500">
              <span>{t(locale, "ai.contextUsage")}: {contextTokens.used}/{contextTokens.budget} tokens</span>
              <button type="button" onClick={() => store.clearChat()} className="hover:underline cursor-pointer">
                {t(locale, "ai.clear")}
              </button>
            </div>

            {store.privacy.localOnlyMode && (
              <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[11px]">
                {t(locale, "ai.localOnly")}
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-2 min-h-[180px]">
              {store.chat.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-2 rounded-md text-xs space-y-1.5 ${
                    msg.role === "user"
                      ? "bg-blue-600/10 border border-blue-500/20 ml-4"
                      : "bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 mr-2"
                  }`}
                >
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                  {msg.plan &&
                    msg.status === "ready" &&
                    !msg.plan.requiresClarification &&
                    msg.plan.operations.length > 0 && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <WmButton
                          size="xs"
                          variant="primary"
                          onClick={async () => {
                            const res = await sendExtensionMessage<{ state: EditorRemoteState }>({
                              type: "COMMIT_PREVIEW",
                            });
                            if (res.ok && res.data?.state) store.setEditorState(res.data.state);
                            store.updateChatEntry(msg.id, { status: "applied" });
                          }}
                        >
                          {t(locale, "ai.apply")}
                        </WmButton>
                        <WmButton
                          size="xs"
                          variant="danger"
                          onClick={async () => {
                            const res = await sendExtensionMessage<EditorRemoteState>({
                              type: "REJECT_PREVIEW",
                            });
                            if (res.ok && res.data) store.setEditorState(res.data);
                            store.updateChatEntry(msg.id, { status: "rejected" });
                          }}
                        >
                          {t(locale, "ai.reject")}
                        </WmButton>
                      </div>
                    )}
                  {msg.plan && (msg.plan.requiresClarification || msg.plan.operations.length === 0) && (
                    <WmBadge tone="info">Clarification needed</WmBadge>
                  )}
                  {msg.status === "applied" && (
                    <div className="flex items-center gap-1.5 pt-1">
                      <WmBadge tone="success">Applied</WmBadge>
                      <WmButton
                        size="xs"
                        variant="secondary"
                        onClick={async () => {
                          const res = await sendExtensionMessage<EditorRemoteState>({ type: "UNDO" });
                          if (res.ok && res.data) store.setEditorState(res.data);
                        }}
                      >
                        {t(locale, "ai.undoAi")}
                      </WmButton>
                    </div>
                  )}
                  {msg.status === "rejected" && <WmBadge tone="neutral">Rejected</WmBadge>}
                </div>
              ))}
            </div>

            <div className="space-y-1.5 pt-1 border-t border-zinc-200 dark:border-zinc-800">
              <textarea
                rows={2}
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleAiSubmit();
                  }
                }}
                placeholder={t(locale, "ai.placeholder")}
                className="w-full px-2.5 py-1.5 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
              />
              <div className="flex items-center justify-between gap-1.5">
                <WmButton
                  size="xs"
                  variant={voiceActive ? "danger" : "secondary"}
                  onClick={startVoiceInput}
                  title={t(locale, "ai.voiceStart")}
                >
                  {voiceActive ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  <span>{voiceActive ? t(locale, "ai.voiceStop") : t(locale, "ai.voiceStart")}</span>
                </WmButton>
                <div className="flex items-center gap-1">
                  {aiBusy && (
                    <WmButton size="xs" variant="danger" onClick={() => abortRef.current?.abort()}>
                      {t(locale, "ai.cancel")}
                    </WmButton>
                  )}
                  <WmButton size="xs" variant="primary" disabled={aiBusy} onClick={() => handleAiSubmit()}>
                    <Send className="w-3 h-3" />
                    <span>{t(locale, "ai.send")}</span>
                  </WmButton>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ADD ELEMENT & SECTION BUILDER TAB */}
        {activeTab === "components" && (
          <div className="p-3 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">Insert Position</span>
              <select
                value={insertPos}
                onChange={(e) => setInsertPos(e.target.value as typeof insertPos)}
                className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
              >
                <option value="before">Before Selected</option>
                <option value="after">After Selected</option>
                <option value="inside-end">Inside Selected</option>
                <option value="section-end">End of Section</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Elements ({ELEMENT_CATALOG.length})
              </h2>
              <div className="grid grid-cols-2 gap-1.5">
                {ELEMENT_CATALOG.map((item) => (
                  <WmButton
                    key={item.type}
                    size="xs"
                    className="justify-start"
                    onClick={() =>
                      applyOps(
                        [
                          {
                            type: "insertElement",
                            target: editor.selected ? "selected-element" : "document-body",
                            position: editor.selected ? insertPos : "inside-end",
                            elementType: item.type,
                            attributes: {},
                            styles: {},
                          },
                        ],
                        `Insert ${item.label}`,
                      )
                    }
                  >
                    + {item.label}
                  </WmButton>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Design-Matched Sections ({SECTION_CATALOG.length})
              </h2>
              <div className="grid grid-cols-2 gap-1.5">
                {SECTION_CATALOG.map((sec) => (
                  <WmButton
                    key={sec}
                    size="xs"
                    className="justify-start capitalize"
                    onClick={() =>
                      applyOps(
                        [
                          {
                            type: "insertSection",
                            target: editor.selected ? "selected-section" : "document-body",
                            position: editor.selected ? insertPos : "inside-end",
                            sectionType: sec,
                            matchDesignSystem: true,
                            isVisualMockup: sec === "newsletter" || sec === "contact",
                          },
                        ],
                        `Insert ${sec} section`,
                      )
                    }
                  >
                    + {sec.replace("-", " ")}
                  </WmButton>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* RESPONSIVE TAB */}
        {activeTab === "responsive" && (
          <div className="p-3 space-y-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              Breakpoint & Device Audit
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              {VIEWPORT_PRESETS.filter((p) => p.id !== "custom").map((preset) => (
                <WmButton
                  key={preset.id}
                  size="xs"
                  variant={activeBreakpoint === preset.id ? "primary" : "secondary"}
                  onClick={async () => {
                    setActiveBreakpoint(preset.id);
                    const res = await sendExtensionMessage<{
                      issues: Array<{ selector: string; message: string }>;
                    }>({
                      type: "SET_BREAKPOINT",
                      breakpoint: preset.id,
                      customWidth: preset.width ?? undefined,
                    });
                    if (res.ok && res.data) setResponsiveIssues(res.data.issues);
                  }}
                >
                  {preset.label}
                </WmButton>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500">
              Active rule scope: <strong>{activeBreakpoint}</strong>. Style edits made while a breakpoint is active generate scoped <code>@media</code> rules instead of overwriting global styles.
            </p>
            <div className="space-y-1">
              <h3 className="text-[11px] font-semibold uppercase text-zinc-500">
                Responsive Audit ({responsiveIssues.length})
              </h3>
              {responsiveIssues.length === 0 ? (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">No layout overflow or touch-target issues detected.</p>
              ) : (
                responsiveIssues.map((iss, idx) => (
                  <div key={idx} className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px]">
                    <span className="font-mono">{iss.selector}</span>: {iss.message}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* REVISIONS & PROJECTS TAB */}
        {activeTab === "revisions" && (
          <div className="p-3 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase text-zinc-500">Projects & Revisions</h2>
              <WmButton size="xs" variant="primary" onClick={saveCurrentRevision}>
                Save Snapshot
              </WmButton>
            </div>
            <div className="space-y-1.5">
              {editor.history.transactions.length === 0 ? (
                <p className="text-xs text-zinc-500">No edits recorded in this session yet.</p>
              ) : (
                editor.history.transactions.map((tx) => (
                  <div key={tx.transactionId} className="p-2 rounded border border-zinc-200 dark:border-zinc-800 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{tx.label}</span>
                      <WmBadge tone="info">{tx.source}</WmBadge>
                    </div>
                    <div className="text-[10px] text-zinc-500 mt-0.5">
                      {tx.operations.length} op(s) · {new Date(tx.timestamp).toLocaleTimeString()}
                    </div>
                  </div>
                ))
              )}
            </div>
            {revisions.length > 0 && (
              <div className="space-y-1.5">
                <h3 className="text-[11px] font-semibold uppercase text-zinc-500">Saved IndexedDB Revisions</h3>
                {revisions.map((r) => (
                  <div key={r.id} className="p-2 rounded border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs">
                    <span>{r.name}</span>
                    <WmBadge tone={r.status === "approved" ? "success" : "neutral"}>{r.status}</WmBadge>
                  </div>
                ))}
              </div>
            )}
            <WmButton
              size="xs"
              variant="danger"
              onClick={() => sendExtensionMessage({ type: "RESET_PAGE" })}
            >
              {t(locale, "props.resetPage")}
            </WmButton>
          </div>
        )}

        {/* EXPORT TAB */}
        {activeTab === "export" && (
          <div className="p-3 space-y-2.5">
            <div className="flex flex-wrap gap-1">
              {EXPORT_FORMATS.map((f) => (
                <WmButton
                  key={f.id}
                  size="xs"
                  variant={exportFormat === f.id ? "primary" : "secondary"}
                  onClick={() => runExport(f.id)}
                >
                  {f.label}
                </WmButton>
              ))}
            </div>
            {exportArtifact && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[11px]">{exportArtifact.filename}</span>
                    <WmBadge tone={exportArtifact.provenanceLabel === "verified-source-patch" ? "success" : "warn"}>
                      {exportArtifact.provenanceLabel}
                    </WmBadge>
                  </div>
                  <WmButton
                    size="xs"
                    onClick={() => navigator.clipboard?.writeText(exportArtifact.content)}
                  >
                    Copy
                  </WmButton>
                </div>
                <pre className="p-2 rounded bg-zinc-950 text-zinc-200 text-[11px] font-mono overflow-x-auto max-h-80">
                  {exportArtifact.content}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* DIAGNOSTICS, PRIVACY & LOCAL BRIDGE TAB */}
        {activeTab === "diagnostics" && (
          <div className="p-3 space-y-3">
            <div className="space-y-1.5">
              <h2 className="text-[11px] font-semibold uppercase text-zinc-500">Privacy & AI Gateway</h2>
              <label className="flex items-center justify-between text-xs">
                <span>Local-Only Mode (No AI network calls)</span>
                <input
                  type="checkbox"
                  checked={store.privacy.localOnlyMode}
                  onChange={(e) => store.updatePrivacy({ localOnlyMode: e.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between text-xs">
                <span>Allow Screenshot Sharing</span>
                <input
                  type="checkbox"
                  checked={store.privacy.allowScreenshotSharing}
                  onChange={(e) => store.updatePrivacy({ allowScreenshotSharing: e.target.checked })}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-500">AI Gateway URL (saved across restarts)</span>
                <input
                  value={store.aiGatewayUrl}
                  onChange={(e) => {
                    store.setAiGatewayUrl(e.target.value);
                    setGatewayStatus({ state: "idle", message: "" });
                  }}
                  placeholder="https://your-api.vercel.app or http://127.0.0.1:8787"
                  className="w-full px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-zinc-500">
                  Gateway Auth Token (optional Bearer token for Vercel)
                </span>
                <input
                  type="password"
                  value={store.aiGatewayToken}
                  onChange={(e) => store.setAiGatewayToken(e.target.value)}
                  placeholder="Optional BRIGHTANTS_API_TOKEN"
                  className="w-full px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
                />
              </label>
              <div className="flex items-center justify-between gap-2">
                <WmButton
                  size="xs"
                  variant="secondary"
                  disabled={gatewayStatus.state === "checking"}
                  onClick={async () => {
                    const checked = validateGatewayUrl(store.aiGatewayUrl);
                    if (!checked.valid || !checked.normalized) {
                      setGatewayStatus({
                        state: "error",
                        message: checked.error ?? "Invalid Gateway URL",
                      });
                      return;
                    }
                    store.setAiGatewayUrl(checked.normalized);
                    setGatewayStatus({ state: "checking", message: "Checking gateway..." });
                    try {
                      const hRes = await fetch(`${checked.normalized}/health`);
                      if (!hRes.ok) {
                        setGatewayStatus({
                          state: "error",
                          message: `Gateway returned HTTP ${hRes.status}`,
                        });
                        return;
                      }
                      const hJson = (await hRes.json()) as {
                        runtime?: string;
                        databaseMode?: string;
                        authRequired?: boolean;
                      };
                      const headers: Record<string, string> = {};
                      if (store.aiGatewayToken.trim()) {
                        headers["Authorization"] = `Bearer ${store.aiGatewayToken.trim()}`;
                      }
                      const pRes = await fetch(`${checked.normalized}/api/providers`, { headers });
                      if (pRes.status === 401) {
                        setGatewayStatus({
                          state: "error",
                          message: "Gateway reachable, but Bearer token is required or invalid (HTTP 401).",
                        });
                        return;
                      }
                      const pJson = pRes.ok
                        ? ((await pRes.json()) as {
                            providers?: Array<{ provider: string; configured: boolean }>;
                          })
                        : null;
                      const ready =
                        pJson?.providers?.filter((p) => p.configured).map((p) => p.provider) ?? [];
                      setGatewayStatus({
                        state: "ok",
                        message: `Connected (${hJson.runtime ?? "api"}, DB: ${hJson.databaseMode ?? "unknown"})${ready.length ? ` · Providers: ${ready.join(", ")}` : ""}`,
                      });
                    } catch {
                      setGatewayStatus({
                        state: "error",
                        message: `Cannot connect to ${checked.normalized}. Verify deployment URL and CORS.`,
                      });
                    }
                  }}
                >
                  Test Connection
                </WmButton>
                {gatewayStatus.message && (
                  <span
                    className={`text-[10px] truncate ${
                      gatewayStatus.state === "ok"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : gatewayStatus.state === "error"
                          ? "text-red-600 dark:text-red-400"
                          : "text-zinc-500"
                    }`}
                  >
                    {gatewayStatus.message}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1.5 border-t border-zinc-200 dark:border-zinc-800 pt-2">
              <h2 className="text-[11px] font-semibold uppercase text-zinc-500 flex items-center gap-1">
                <GitBranch className="w-3.5 h-3.5" /> Local Development Bridge (Independent)
              </h2>
              <input
                value={store.bridgeUrl}
                onChange={(e) => store.setBridgeConfig(e.target.value, store.bridgeToken)}
                placeholder="Local Bridge URL (http://127.0.0.1:4319)"
                className="w-full px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent"
              />
            </div>

            <div className="space-y-1.5 border-t border-zinc-200 dark:border-zinc-800 pt-2">
              <div className="flex items-center justify-between">
                <h2 className="text-[11px] font-semibold uppercase text-zinc-500">Diagnostics</h2>
                <WmButton size="xs" onClick={refreshDiagnostics}>Refresh</WmButton>
              </div>
              {store.diagnosticsReport && (
                <pre className="p-2 rounded bg-zinc-950 text-zinc-300 text-[10px] font-mono overflow-x-auto max-h-64">
                  {JSON.stringify(store.diagnosticsReport, null, 2)}
                </pre>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
