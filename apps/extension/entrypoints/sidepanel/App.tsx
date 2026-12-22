import React, { useEffect, useRef, useState } from "react";
import {
  Accessibility,
  AlignLeft,
  ArrowUp,
  BoxSelect,
  Braces,
  Camera,
  ChartColumn,
  Check,
  ChevronsUpDown,
  CircleDot,
  CircleQuestionMark,
  Code2,
  Columns3,
  Copy,
  CreditCard,
  DollarSign,
  Expand,
  Eye,
  FileText,
  EyeOff,
  GitBranch,
  Globe,
  Grid3x3,
  Hand,
  Heading,
  History,
  Image as ImageIcon,
  Images,
  Info,
  Layers,
  LayoutGrid,
  Link as LinkIcon,
  List,
  ListCollapse,
  Lock,
  LockOpen,
  Mail,
  Megaphone,
  Mic,
  MicOff,
  Minus,
  Monitor,
  MonitorSmartphone,
  Moon,
  MousePointer2,
  MousePointerClick,
  Move,
  Package,
  Palette,
  PanelBottom,
  PanelTop,
  PanelsTopLeft,
  PenLine,
  Phone,
  Pilcrow,
  Pin,
  Play,
  PlugZap,
  PlusSquare,
  Power,
  Presentation,
  Quote,
  RectangleHorizontal,
  Redo2,
  Rocket,
  RotateCcw,
  Ruler,
  Scaling,
  SeparatorHorizontal,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Smile,
  Sparkles,
  Square,
  SquareCheck,
  Star,
  Stethoscope,
  Sun,
  Tablet,
  Tag,
  TextCursorInput,
  Trash2,
  TriangleAlert,
  Type,
  Undo2,
  Users,
  Video,
  WandSparkles,
  Wrench,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type {
  AIEditPlan,
  BreakpointName,
  DiagnosticsReport,
  EditOperation,
  ElementType,
  FeedbackComment,
  PatchTransaction,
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
import { WmBadge, WmButton } from "@webmorph/ui";
import {
  sendExtensionMessage,
  useSidePanelStore,
  validateGatewayUrl,
  type ChatEntry,
  type EditorRemoteState,
  type SidePanelTab,
} from "./store.js";
import { Card, EmptyState, Waves, type Tone } from "./Card.js";
import { SpacingRow, StyleGrid } from "./fields.js";
import { ImageEditor } from "./ImageEditor.js";
import {
  INITIAL_BREAKPOINT,
  IS_DOCKED_IN_PAGE,
  PanelDockMenu,
  closePanel,
} from "./PanelDockMenu.js";

const persistence = new PersistenceEngine();

const ELEMENT_CATALOG: Array<{ type: ElementType; label: string; Icon: LucideIcon }> = [
  { type: "heading", label: "Heading", Icon: Heading },
  { type: "paragraph", label: "Paragraph", Icon: Pilcrow },
  { type: "button", label: "Button", Icon: RectangleHorizontal },
  { type: "link", label: "Link", Icon: LinkIcon },
  { type: "image", label: "Image", Icon: ImageIcon },
  { type: "icon", label: "Icon", Icon: Smile },
  { type: "badge", label: "Badge", Icon: Tag },
  { type: "divider", label: "Divider", Icon: Minus },
  { type: "spacer", label: "Spacer", Icon: SeparatorHorizontal },
  { type: "container", label: "Container", Icon: Square },
  { type: "flex-container", label: "Flex box", Icon: Columns3 },
  { type: "grid-container", label: "Grid box", Icon: Grid3x3 },
  { type: "card", label: "Card", Icon: CreditCard },
  { type: "list", label: "List", Icon: List },
  { type: "video", label: "Video", Icon: Video },
  { type: "input", label: "Input", Icon: TextCursorInput },
  { type: "textarea", label: "Textarea", Icon: AlignLeft },
  { type: "select", label: "Select", Icon: ChevronsUpDown },
  { type: "checkbox", label: "Checkbox", Icon: SquareCheck },
  { type: "radio", label: "Radio", Icon: CircleDot },
  { type: "accordion", label: "Accordion", Icon: ListCollapse },
  { type: "tabs", label: "Tabs", Icon: PanelsTopLeft },
];

const SECTION_CATALOG: Array<{ type: SectionType; label: string; Icon: LucideIcon }> = [
  { type: "hero", label: "Hero", Icon: Rocket },
  { type: "features", label: "Features", Icon: Star },
  { type: "services", label: "Services", Icon: Wrench },
  { type: "about", label: "About", Icon: Info },
  { type: "testimonials", label: "Testimonials", Icon: Quote },
  { type: "pricing", label: "Pricing", Icon: DollarSign },
  { type: "faq", label: "FAQ", Icon: CircleQuestionMark },
  { type: "cta", label: "Call to action", Icon: Megaphone },
  { type: "product-showcase", label: "Product", Icon: ShoppingBag },
  { type: "product-grid", label: "Products", Icon: LayoutGrid },
  { type: "gallery", label: "Gallery", Icon: Images },
  { type: "team", label: "Team", Icon: Users },
  { type: "statistics", label: "Stats", Icon: ChartColumn },
  { type: "newsletter", label: "Newsletter", Icon: Mail },
  { type: "contact", label: "Contact", Icon: Phone },
  { type: "header", label: "Header", Icon: PanelTop },
  { type: "footer", label: "Footer", Icon: PanelBottom },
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

const DEVICE_GROUPS = [
  {
    label: "Desktop",
    Icon: Monitor,
    tone: "blue",
    ids: ["desktop-1920", "desktop-1440", "laptop-1280"],
  },
  { label: "Tablet", Icon: Tablet, tone: "violet", ids: ["tablet-1024", "tablet-768"] },
  {
    label: "Mobile",
    Icon: Smartphone,
    tone: "green",
    ids: ["mobile-430", "mobile-390", "mobile-375"],
  },
] as const;

const AI_SUGGESTIONS: Array<{ text: string; Icon: LucideIcon; tone: Tone }> = [
  { text: "Make this section modern and premium", Icon: WandSparkles, tone: "violet" },
  { text: "Improve spacing and typography", Icon: Type, tone: "blue" },
  { text: "Switch this section to a dark theme", Icon: Moon, tone: "orange" },
];

const ANIMATIONS = [
  { preset: "fade-in", label: "Fade in", Icon: Sparkles, trigger: "load" },
  { preset: "slide-up", label: "Slide up", Icon: ArrowUp, trigger: "load" },
  { preset: "scale-in", label: "Scale in", Icon: Expand, trigger: "load" },
  { preset: "hover-lift", label: "Hover lift", Icon: MousePointerClick, trigger: "hover" },
  { preset: "scroll-reveal", label: "On scroll", Icon: Eye, trigger: "scroll" },
  { preset: "sticky", label: "Sticky", Icon: Pin, trigger: "load" },
] as const;

const MODES = [
  { id: "edit", label: "Edit", Icon: PenLine },
  { id: "interact", label: "Interact", Icon: Hand },
  { id: "preview", label: "Preview", Icon: Play },
  { id: "client-meeting", label: "Client", Icon: Presentation },
] as const;

type DesignTab = "content" | "style" | "layout" | "advanced";

const MAX_LISTED_ISSUES = 20;

export function App(): React.JSX.Element {
  const store = useSidePanelStore();
  const { theme, locale, activeTab, editor, domTree, lastError } = store;

  const [layerQuery, setLayerQuery] = useState("");
  const [aiInput, setAiInput] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [insertPos, setInsertPos] = useState<"before" | "after" | "inside-end" | "section-end">(
    "after",
  );
  const [exportFormat, setExportFormat] = useState<ExportFormat>("nextjs");
  const [exportArtifact, setExportArtifact] = useState<ExportArtifact | null>(null);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [reportBusy, setReportBusy] = useState(false);
  const [comments, setComments] = useState<FeedbackComment[]>([]);
  const [newCommentText, setNewCommentText] = useState("");
  const [activeBreakpoint, setActiveBreakpoint] = useState<BreakpointName>("global");
  const [responsiveIssues, setResponsiveIssues] = useState<
    Array<{ selector: string; message: string }>
  >([]);
  const [designTab, setDesignTab] = useState<DesignTab>("style");
  const [lockedIds, setLockedIds] = useState<ReadonlySet<string>>(new Set());
  const [customCssProp, setCustomCssProp] = useState("");
  const [customCssVal, setCustomCssVal] = useState("");
  const [contextTokens, setContextTokens] = useState({ used: 0, budget: 4000 });
  const [gatewayStatus, setGatewayStatus] = useState<{
    state: "idle" | "checking" | "ok" | "error";
    message: string;
  }>({ state: "idle", message: "" });

  const abortRef = useRef<AbortController | null>(null);
  const memoryRef = useRef<ConversationMemory>({});
  const previewPort = useRef<chrome.runtime.Port | null>(null);

  // The thing people want from a picture is to swap it, so open on that
  const selectedImageId = editor.selected?.tagName === "img" ? editor.selected.editorId : null;
  useEffect(() => {
    if (selectedImageId) setDesignTab("content");
  }, [selectedImageId]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  useEffect(() => {
    // Restore persisted gateway URL, auth token, privacy, theme & locale across restarts
    void store.hydratePersistedSettings();
    // Sync initial state from active tab & listen for live content-script events
    refreshState();
    loadProjects();
    if (INITIAL_BREAKPOINT) {
      store.setActiveTab("responsive");
      void previewDevice(INITIAL_BREAKPOINT);
    }

    if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
      const listener = (msg: { type?: string; event?: string; payload?: EditorRemoteState }) => {
        if (msg?.type === "CONTENT_EVENT" && msg.event === "STATE_UPDATED" && msg.payload) {
          store.setEditorState(msg.payload);
        }
        if (msg?.type === "CONTENT_EVENT" && msg.event === "DEVICE_PREVIEW_ENDED") {
          previewPort.current = null;
          setActiveBreakpoint("global");
          setResponsiveIssues([]);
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
      const treeRes = await sendExtensionMessage<LayerTreeNode>({
        type: "GET_DOM_TREE",
        maxDepth: 6,
      });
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
        const treeRes = await sendExtensionMessage<LayerTreeNode>({
          type: "GET_DOM_TREE",
          maxDepth: 6,
        });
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

  async function previewDevice(id: BreakpointName): Promise<void> {
    const width = VIEWPORT_PRESETS.find((p) => p.id === id)?.width ?? null;
    if (width && IS_DOCKED_IN_PAGE) {
      // Inside the page this panel would be squeezed to the device width too
      const moved = await sendExtensionMessage({
        type: "SET_PANEL_DOCK",
        dock: "window",
        breakpoint: id,
      });
      if (moved.error) store.setLastError(moved.error);
      return;
    }
    if (width) previewPort.current ??= chrome.runtime.connect({ name: "device-preview" });
    const res = await sendExtensionMessage<{ issues: typeof responsiveIssues }>({
      type: "SET_BREAKPOINT",
      breakpoint: id,
      customWidth: width ?? undefined,
    });
    if (!res.ok || !res.data) {
      if (res.error) store.setLastError(res.error);
      return;
    }
    if (!width) {
      previewPort.current?.disconnect();
      previewPort.current = null;
    }
    setActiveBreakpoint(id);
    setResponsiveIssues(res.data.issues);
  }

  async function selectTarget(target: string): Promise<void> {
    const res = await sendExtensionMessage<EditorRemoteState>({ type: "SELECT_ELEMENT", target });
    if (res.ok && res.data) store.setEditorState(res.data);
  }

  async function setStyles(properties: Record<string, string>): Promise<void> {
    if (!editor.selected) return;
    const summary = Object.entries(properties)
      .map(([prop, value]) => `${prop}: ${value}`)
      .join(", ");
    if (activeBreakpoint !== "global") {
      await applyOps(
        [
          {
            type: "addResponsiveRule",
            target: "selected-element",
            breakpoint: activeBreakpoint,
            properties,
          },
        ],
        `${activeBreakpoint}: ${summary}`,
      );
      return;
    }
    await applyOps(
      [{ type: "setStyle", target: "selected-element", properties, important: false }],
      `Set ${summary}`,
    );
  }

  const setStyleProp = (prop: string, value: string): void => void setStyles({ [prop]: value });

  async function toggleLock(editorId: string): Promise<void> {
    const locked = !lockedIds.has(editorId);
    const res = await sendExtensionMessage({ type: "LOCK_ELEMENT", editorId, locked });
    if (!res.ok) return;
    setLockedIds((prev) => {
      const next = new Set(prev);
      if (locked) next.add(editorId);
      else next.delete(editorId);
      return next;
    });
  }

  // The header buttons and Ctrl+Z undo AI edits too, so the page's history decides what a message shows
  const isInHistory = (msg: ChatEntry) =>
    editor.history.transactions.some((tx) => tx.transactionId === msg.transactionId);
  const isUndone = (msg: ChatEntry) =>
    Boolean(msg.transactionId) &&
    !isInHistory(msg) &&
    (msg.status === "applied" || (msg.status === "ready" && !editor.hasPendingPreview));

  async function runCommand(type: "UNDO" | "REDO"): Promise<void> {
    const r = await sendExtensionMessage<EditorRemoteState>({ type });
    if (r.ok && r.data) store.setEditorState(r.data);
  }

  async function toggleScreenshotSharing(enable: boolean): Promise<void> {
    const granted = enable ? await chrome.permissions.request({ origins: ["<all_urls>"] }) : false;
    store.updatePrivacy({ allowScreenshotSharing: granted });
  }

  /** Previews a plan on the page and reports what really happened, not what the AI intended. */
  async function previewPlan(entryId: string, plan: AIEditPlan, note = ""): Promise<void> {
    const res = await sendExtensionMessage<{
      transaction?: PatchTransaction;
      state?: EditorRemoteState;
    }>({
      type: "PREVIEW_AI_PLAN",
      plan,
    });
    if (res.data?.state) store.setEditorState(res.data.state);
    const records = res.data?.transaction?.operations ?? [];
    const applied = records.filter((o) => o.status === "applied").length;
    if (!res.ok || applied === 0) {
      const reason = res.error?.message ?? records.find((o) => o.error)?.error ?? "unknown reason";
      store.updateChatEntry(entryId, {
        content: `${note}Nothing was changed on the page: ${reason}. Re-select the element and try again.`,
        status: "error",
      });
      return;
    }
    // The page keeps earlier previews underneath this one, so their Apply/Reject buttons are settled
    for (const entry of useSidePanelStore.getState().chat) {
      if (entry.id !== entryId && entry.status === "ready" && entry.plan?.operations.length) {
        store.updateChatEntry(entry.id, { status: "applied" });
      }
    }
    const skipped =
      records.length - applied + plan.warnings.filter((w) => w.startsWith("Skipped")).length;
    store.updateChatEntry(entryId, {
      content: `${note}${plan.summary} (${applied} change${applied === 1 ? "" : "s"} previewing live${skipped > 0 ? `, ${skipped} skipped` : ""})`,
      plan,
      transactionId: res.data?.transaction?.transactionId,
      status: "ready",
    });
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
    let localPlan: AIEditPlan | null = null;

    try {
      const ctxRes = await sendExtensionMessage<CollectedAIContext>({
        type: "COLLECT_AI_CONTEXT",
        scope: store.aiScope,
        prompt,
      });

      if (!ctxRes.ok || !ctxRes.data) {
        store.updateChatEntry(assistantMsgId, {
          content:
            ctxRes.error?.message ?? "Could not collect page context. Activate the editor first.",
          status: "error",
        });
        return;
      }

      const context = ctxRes.data;
      setContextTokens({ used: context.estimatedTokens, budget: context.tokenBudget });

      // The keyword solver understands only one simple command, so it is the offline fallback, never the first choice
      localPlan = tryDeterministicLocalPlan(prompt, context, memoryRef.current);

      if (store.privacy.localOnlyMode || !store.privacy.allowAiContextSharing) {
        if (localPlan && localPlan.operations.length > 0) {
          await previewPlan(assistantMsgId, localPlan);
          return;
        }
        store.updateChatEntry(assistantMsgId, {
          content:
            localPlan?.clarificationQuestion ??
            "Local-only privacy mode is enabled. This complex request requires a configured AI gateway, or try a direct editing prompt (size, color, icon, sticky, section, spacing).",
          status: localPlan ? "ready" : "error",
        });
        return;
      }

      const gatewayCheck = validateGatewayUrl(store.aiGatewayUrl);
      if (!gatewayCheck.valid || !gatewayCheck.normalized) {
        store.updateChatEntry(assistantMsgId, {
          content: gatewayCheck.error ?? "Invalid AI Gateway URL. Update it in Settings.",
          status: "error",
        });
        return;
      }

      const shot = store.privacy.allowScreenshotSharing
        ? await sendExtensionMessage<{ dataUrl?: string }>({ type: "CAPTURE_TAB_SCREENSHOT" })
        : null;

      // Request structured plan from AI Gateway with SSE streaming
      let streamed = "";
      const remote = await requestRemoteAIEditPlan({
        gatewayUrl: gatewayCheck.normalized,
        authToken: store.aiGatewayToken.trim() || undefined,
        prompt,
        locale,
        modelConfig: store.modelConfig,
        context,
        conversationHistory: store.chat.map((c) => ({ role: c.role, content: c.content })),
        attachments: shot?.data?.dataUrl
          ? [{ kind: "screenshot", mimeType: "image/jpeg", dataUrl: shot.data.dataUrl }]
          : [],
        callbacks: {
          signal: abortRef.current.signal,
          onToken: (delta) => {
            streamed += delta;
            store.updateChatEntry(assistantMsgId, {
              content: streamed.slice(-400),
              status: "streaming",
            });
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

      await previewPlan(assistantMsgId, remote.plan);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : "AI request failed or cancelled";
      const isNetworkDown = /failed to fetch|networkerror|load failed|err_connection_refused/i.test(
        rawMsg,
      );
      if (isNetworkDown && localPlan && localPlan.operations.length > 0) {
        await previewPlan(
          assistantMsgId,
          localPlan,
          "AI gateway unreachable, used a basic local edit instead. ",
        );
        return;
      }
      store.updateChatEntry(assistantMsgId, {
        content: isNetworkDown
          ? `Cannot reach BrightAnts AI Gateway at ${store.aiGatewayUrl}. Check your Vercel Gateway URL in Settings (or start the local API server for localhost).`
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
      (
        window as unknown as {
          SpeechRecognition?: new () => unknown;
          webkitSpeechRecognition?: new () => unknown;
        }
      ).SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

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

  async function createChangeReport(): Promise<void> {
    setReportBusy(true);
    const res = await sendExtensionMessage({ type: "CREATE_CHANGE_REPORT" });
    setReportBusy(false);
    store.setLastError(res.error ?? null);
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
        <button
          type="button"
          style={{ paddingLeft: `${Math.min(depth, 8) * 10 + 6}px` }}
          className={`wm-focus flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-2 text-left text-[11.5px] ${
            isSelected
              ? "bg-linear-135 from-blue-600 to-indigo-600 text-white"
              : "text-zinc-800 hover:bg-blue-600/8 dark:text-zinc-200 dark:hover:bg-blue-400/12"
          }`}
          onClick={() => void selectTarget(node.editorId)}
        >
          <span
            className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
              isSelected ? "bg-white/20" : "bg-violet-500/12 text-violet-700 dark:text-violet-300"
            }`}
          >
            {node.tagName}
          </span>
          <span className="min-w-0 flex-1 truncate">
            {node.label.replace(/^[\w-]+\s*/, "") || node.selector}
          </span>
          {node.locked && <Lock aria-label="Locked" className="h-3 w-3 shrink-0" />}
          {node.hidden && <EyeOff aria-label="Hidden" className="h-3 w-3 shrink-0" />}
        </button>
        {childEls}
      </div>
    );
  }

  // Dedicated Client Meeting Mode (Phase 14)
  if (editor.mode === "client-meeting") {
    return (
      <div className="wm-app flex min-h-screen flex-col space-y-4 p-4 text-zinc-900 dark:text-zinc-100">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-base font-bold">{t(locale, "client.title")}</h1>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {editor.title || editor.url}
            </p>
          </div>
          <WmButton
            size="xs"
            onClick={() => sendExtensionMessage({ type: "SET_MODE", mode: "edit" })}
          >
            {t(locale, "client.exit")}
          </WmButton>
        </header>

        <div className="flex flex-wrap items-center gap-2">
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

        <section className="wm-card tone-violet space-y-3 p-3">
          <h2 className="wm-heading">Client Feedback ({comments.length})</h2>
          <div className="flex gap-2">
            <input
              value={newCommentText}
              onChange={(e) => setNewCommentText(e.target.value)}
              placeholder="Record client comment or approval note..."
              className="wm-input"
            />
            <WmButton
              variant="primary"
              onClick={async () => {
                if (!newCommentText.trim()) return;
                const proj =
                  projects[0] ??
                  (await persistence.createProject({
                    name: editor.title || "Client Site",
                    url: editor.url || "https://example.com",
                  }));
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
                className="rounded-xl border border-(--line) bg-(--card) p-2.5 flex items-center justify-between"
              >
                <div>
                  <div className="text-xs font-medium">{c.body}</div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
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

  const tabs: Array<{ id: SidePanelTab; label: string; Icon: LucideIcon; tone: Tone }> = [
    {
      id: "properties",
      label: t(locale, "tabs.properties"),
      Icon: SlidersHorizontal,
      tone: "blue",
    },
    { id: "ai", label: t(locale, "tabs.ai"), Icon: Sparkles, tone: "violet" },
    { id: "components", label: t(locale, "tabs.components"), Icon: PlusSquare, tone: "cyan" },
    { id: "layers", label: t(locale, "tabs.layers"), Icon: Layers, tone: "pink" },
    {
      id: "responsive",
      label: t(locale, "tabs.responsive"),
      Icon: MonitorSmartphone,
      tone: "green",
    },
    { id: "animate", label: t(locale, "tabs.animate"), Icon: Zap, tone: "orange" },
    { id: "revisions", label: t(locale, "tabs.revisions"), Icon: History, tone: "blue" },
    { id: "export", label: t(locale, "tabs.export"), Icon: Code2, tone: "pink" },
    { id: "diagnostics", label: t(locale, "tabs.settings"), Icon: Settings, tone: "slate" },
  ];

  const designTabs: Array<{ id: DesignTab; label: string }> = [
    { id: "content", label: t(locale, "props.content") },
    { id: "style", label: t(locale, "tabs.style") },
    { id: "layout", label: t(locale, "props.layout") },
    { id: "advanced", label: t(locale, "tabs.advanced") },
  ];

  const sel = editor.selected;
  const imageGateway = validateGatewayUrl(store.aiGatewayUrl);
  const noSelection = (
    <EmptyState
      Icon={MousePointer2}
      tone="blue"
      title={editor.enabled ? "Pick something to edit" : "Editor is off"}
      text={
        editor.enabled
          ? t(locale, "props.noSelection")
          : "Press Start editing, then click any element on the page."
      }
    />
  );

  return (
    <div className="wm-app flex h-screen select-none flex-col overflow-hidden text-zinc-900 dark:text-zinc-100">
      <header className="relative z-10 shrink-0">
        <Waves className="right-0 top-0 h-16 w-44 rotate-180 opacity-25 dark:opacity-20" />
        <div className="relative flex flex-wrap items-center gap-2.5 px-3 pb-1 pt-3 max-[359px]:gap-x-2">
          <div
            aria-hidden="true"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-linear-135 from-[#0a8bff] to-[#2a4be8] text-lg font-extrabold text-white shadow-md shadow-blue-600/30"
          >
            B
          </div>
          <div className="min-w-0 flex-1 md:flex-none">
            <div className="truncate text-sm font-bold leading-tight max-[359px]:text-[13px]">{t(locale, "app.name")}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] leading-tight">
              <span className="tabular-nums text-zinc-600 dark:text-zinc-300">
                v{chrome.runtime.getManifest().version}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-1.5 py-px font-semibold ${
                  editor.enabled
                    ? "bg-emerald-500/18 text-emerald-800 dark:text-emerald-300"
                    : "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${editor.enabled ? "bg-emerald-500" : "bg-zinc-400"}`}
                />
                {editor.enabled ? "Live" : "Off"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 max-[359px]:gap-0.5 md:order-3">
            <button
              type="button"
              className="wm-iconbtn"
              disabled={editor.history.undoCount === 0 && !editor.hasPendingPreview}
              onClick={() => void runCommand("UNDO")}
              title={t(locale, "toolbar.undo")}
              aria-label={t(locale, "toolbar.undo")}
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="wm-iconbtn"
              disabled={editor.history.redoCount === 0}
              onClick={() => void runCommand("REDO")}
              title={t(locale, "toolbar.redo")}
              aria-label={t(locale, "toolbar.redo")}
            >
              <Redo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              className={`wm-iconbtn ${store.compareOriginal ? "text-orange-600! ring-2 ring-orange-400 dark:text-orange-300!" : ""}`}
              aria-pressed={store.compareOriginal}
              onClick={async () => {
                const next = !store.compareOriginal;
                store.setCompareOriginal(next);
                await sendExtensionMessage({ type: "TOGGLE_COMPARE", showOriginal: next });
              }}
              title={
                store.compareOriginal ? "Showing the original page" : t(locale, "toolbar.compare")
              }
              aria-label={t(locale, "toolbar.compare")}
            >
              <Eye className="h-4 w-4" />
            </button>
            <PanelDockMenu locale={locale} onError={store.setLastError} />
            <button
              type="button"
              className="wm-iconbtn hover:text-red-600! dark:hover:text-red-300!"
              onClick={closePanel}
              title={t(locale, "panel.close")}
              aria-label={t(locale, "panel.close")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex basis-full items-center gap-1.5 md:order-2 md:ml-auto md:basis-auto">
            {editor.enabled ? (
              <>
                <div role="group" aria-label="Mode" className="wm-seg min-w-0 flex-1">
                  {MODES.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={editor.mode === id}
                      onClick={async () => {
                        const r = await sendExtensionMessage<EditorRemoteState>({
                          type: "SET_MODE",
                          mode: id,
                        });
                        if (r.ok && r.data) store.setEditorState(r.data);
                      }}
                    >
                      <Icon className="h-3.5 w-3.5 max-[359px]:hidden" />
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="wm-iconbtn text-red-600! dark:text-red-300!"
                  onClick={toggleEditor}
                  title={t(locale, "toolbar.deactivate")}
                  aria-label={t(locale, "toolbar.deactivate")}
                >
                  <Power className="h-4 w-4" />
                </button>
              </>
            ) : (
              <WmButton
                variant="primary"
                className="h-9 w-full rounded-xl!"
                onClick={toggleEditor}
                title={t(locale, "toolbar.activate")}
              >
                <Power className="h-4 w-4" />
                {t(locale, "toolbar.start")}
              </WmButton>
            )}
          </div>
        </div>
      </header>

      {lastError && (
        <div
          role="alert"
          className="wm-card tone-red mx-3 mt-2 flex shrink-0 items-start gap-2.5 p-2.5"
        >
          <span className="wm-chip">
            <TriangleAlert className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1 text-[11.5px] leading-snug">
            <div className="font-semibold">{lastError.message}</div>
            {lastError.actionableHint && (
              <div className="wm-muted mt-0.5">{lastError.actionableHint}</div>
            )}
          </div>
          <button
            type="button"
            className="wm-action"
            onClick={() => store.setLastError(null)}
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-2.5 p-3 pt-2.5">
        <div className="relative w-[62px] shrink-0 overflow-hidden rounded-2xl border border-(--line) bg-(--card)/75 shadow-(--lift)">
          <Waves className="wm-waves bottom-0 left-0 h-32 w-full opacity-75 dark:opacity-40" />
          <nav
            aria-label="Editor panels"
            className="wm-rail relative flex h-full flex-col gap-0.5 overflow-y-auto p-1"
          >
            {tabs.map(({ id, label, Icon, tone }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-current={activeTab === id ? "page" : undefined}
                title={label}
                onClick={() => {
                  store.setActiveTab(id);
                  if (id === "diagnostics") refreshDiagnostics();
                  if (id === "export") runExport(exportFormat);
                }}
                className={`wm-railbtn tone-${tone} ${
                  id === "diagnostics" ? `mt-auto ${activeTab === id ? "" : "bg-(--card)/85"}` : ""
                }`}
              >
                <Icon className="h-[19px] w-[19px]" />
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>

        <main className="-m-1 min-w-0 flex-1 overflow-y-auto p-1">
          {activeTab === "properties" &&
            (!sel ? (
              noSelection
            ) : (
              <div className="space-y-2.5">
                <div className="gap-2.5 space-y-2.5 md:flex md:items-center md:space-y-0">
                  <div className="wm-card tone-violet min-w-0 flex-1 p-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="wm-heading max-[389px]:hidden">Element</span>
                      <span className="truncate rounded-full bg-linear-135 from-violet-600 to-fuchsia-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {sel.tagName}
                      </span>
                      <div className="ml-auto flex">
                        <button
                          type="button"
                          className="wm-action"
                          title="Duplicate"
                          aria-label="Duplicate"
                          onClick={() =>
                            applyOps(
                              [
                                {
                                  type: "duplicateElement",
                                  target: "selected-element",
                                  position: "after",
                                },
                              ],
                              "Duplicate element",
                            )
                          }
                        >
                          <Copy className="h-[15px] w-[15px]" />
                        </button>
                        <button
                          type="button"
                          className="wm-action"
                          title={t(locale, "layers.hide")}
                          aria-label={t(locale, "layers.hide")}
                          onClick={() =>
                            applyOps(
                              [
                                {
                                  type: "removeElement",
                                  target: "selected-element",
                                  softHide: true,
                                },
                              ],
                              "Hide element",
                            )
                          }
                        >
                          <EyeOff className="h-[15px] w-[15px]" />
                        </button>
                        <button
                          type="button"
                          className="wm-action"
                          title={t(
                            locale,
                            lockedIds.has(sel.editorId) ? "layers.unlock" : "layers.lock",
                          )}
                          aria-label={t(
                            locale,
                            lockedIds.has(sel.editorId) ? "layers.unlock" : "layers.lock",
                          )}
                          onClick={() => void toggleLock(sel.editorId)}
                        >
                          {lockedIds.has(sel.editorId) ? (
                            <Lock className="h-[15px] w-[15px] text-orange-600 dark:text-orange-300" />
                          ) : (
                            <LockOpen className="h-[15px] w-[15px]" />
                          )}
                        </button>
                        <button
                          type="button"
                          className="wm-action"
                          title={t(locale, "props.resetElement")}
                          aria-label={t(locale, "props.resetElement")}
                          onClick={() =>
                            sendExtensionMessage({
                              type: "RESET_ELEMENT",
                              target: "selected-element",
                            })
                          }
                        >
                          <RotateCcw className="h-[15px] w-[15px]" />
                        </button>
                        <button
                          type="button"
                          className="wm-action text-red-600! hover:bg-red-500/12! dark:text-red-300!"
                          title="Delete"
                          aria-label="Delete"
                          onClick={() =>
                            applyOps(
                              [
                                {
                                  type: "removeElement",
                                  target: "selected-element",
                                  softHide: false,
                                },
                              ],
                              "Delete element",
                            )
                          }
                        >
                          <Trash2 className="h-[15px] w-[15px]" />
                        </button>
                      </div>
                    </div>
                    <div className="wm-muted mt-1 flex flex-wrap gap-x-1">
                      {sel.breadcrumbs.map((b, i) => (
                        <button
                          key={b.editorId}
                          type="button"
                          title={b.selector}
                          onClick={() => void selectTarget(b.editorId)}
                          className="wm-focus rounded hover:text-blue-600 dark:hover:text-blue-300"
                        >
                          {i > 0 ? "› " : ""}
                          {b.tagName}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    role="tablist"
                    aria-label="Design sections"
                    className="wm-seg shrink-0"
                    style={{ "--seg": "var(--brand-violet)" } as React.CSSProperties}
                  >
                    {designTabs.map(({ id, label }) => (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={designTab === id}
                        onClick={() => setDesignTab(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeBreakpoint !== "global" && (
                  <p className="tone-green wm-card px-3 py-2 text-[11.5px] font-medium">
                    Style changes apply to {activeBreakpoint.replace("-", " ")}px only
                  </p>
                )}

                <div className="wm-columns" key={designTab}>
                  {designTab === "content" && (
                    <>
                      {sel.tagName !== "img" && (
                        <Card title="Text" Icon={Type} tone="blue" defaultOpen>
                          <textarea
                            rows={3}
                            aria-label={t(locale, "props.content")}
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
                            className="wm-input"
                          />
                        </Card>
                      )}
                      <Card
                        title={t(locale, "props.image")}
                        Icon={ImageIcon}
                        tone="violet"
                        defaultOpen
                      >
                        <ImageEditor
                          key={sel.editorId}
                          sel={sel}
                          pageUrl={editor.url}
                          pageTitle={editor.title}
                          gateway={
                            !store.privacy.localOnlyMode && imageGateway.normalized
                              ? {
                                  url: imageGateway.normalized,
                                  token: store.aiGatewayToken.trim() || undefined,
                                }
                              : null
                          }
                          onReplace={(src, label) =>
                            applyOps([{ type: "replaceImage", target: sel.editorId, src }], label)
                          }
                          onAltChange={(alt) =>
                            void applyOps(
                              [
                                {
                                  type: "setAttribute",
                                  target: "selected-element",
                                  attributes: { alt },
                                },
                              ],
                              "Update image alt",
                            )
                          }
                        />
                      </Card>
                    </>
                  )}

                  {designTab === "style" && (
                    <>
                      <Card
                        title={t(locale, "props.typography")}
                        Icon={Type}
                        tone="blue"
                        defaultOpen
                      >
                        <StyleGrid
                          props={[
                            "font-family",
                            "font-weight",
                            "font-size",
                            "line-height",
                            "letter-spacing",
                            "text-align",
                          ]}
                          styles={sel.computedStyles}
                          onCommit={setStyleProp}
                        />
                      </Card>
                      <Card
                        title={t(locale, "props.colors")}
                        Icon={Palette}
                        tone="pink"
                        defaultOpen
                      >
                        <StyleGrid
                          props={["color", "background-color", "background-image", "opacity"]}
                          styles={sel.computedStyles}
                          onCommit={setStyleProp}
                        />
                      </Card>
                      <Card
                        title={t(locale, "props.spacing")}
                        Icon={Ruler}
                        tone="green"
                        defaultOpen
                      >
                        <SpacingRow
                          name="padding"
                          styles={sel.computedStyles}
                          onCommit={setStyles}
                        />
                        <SpacingRow
                          name="margin"
                          styles={sel.computedStyles}
                          onCommit={setStyles}
                        />
                      </Card>
                      <Card
                        title={t(locale, "props.border")}
                        Icon={Square}
                        tone="violet"
                        defaultOpen={false}
                      >
                        <StyleGrid
                          props={["border", "border-radius"]}
                          styles={sel.computedStyles}
                          onCommit={setStyleProp}
                        />
                      </Card>
                      <Card
                        title={t(locale, "props.effects")}
                        Icon={WandSparkles}
                        tone="orange"
                        defaultOpen={false}
                      >
                        <StyleGrid
                          props={["box-shadow", "filter"]}
                          styles={sel.computedStyles}
                          onCommit={setStyleProp}
                        />
                      </Card>
                    </>
                  )}

                  {designTab === "layout" && (
                    <>
                      <Card
                        title={t(locale, "props.layout")}
                        Icon={LayoutGrid}
                        tone="blue"
                        defaultOpen
                      >
                        <StyleGrid
                          props={[
                            "display",
                            "flex-direction",
                            "justify-content",
                            "align-items",
                            "gap",
                            "overflow",
                          ]}
                          styles={sel.computedStyles}
                          onCommit={setStyleProp}
                        />
                      </Card>
                      <Card
                        title={t(locale, "props.dimensions")}
                        Icon={Scaling}
                        tone="cyan"
                        defaultOpen
                      >
                        <StyleGrid
                          props={[
                            "width",
                            "height",
                            "min-width",
                            "max-width",
                            "min-height",
                            "max-height",
                          ]}
                          styles={sel.computedStyles}
                          onCommit={setStyleProp}
                        />
                      </Card>
                      <Card
                        title={t(locale, "props.position")}
                        Icon={Move}
                        tone="orange"
                        defaultOpen={false}
                      >
                        <StyleGrid
                          props={[
                            "position",
                            "z-index",
                            "top",
                            "left",
                            "transform",
                            "transform-origin",
                          ]}
                          styles={sel.computedStyles}
                          onCommit={setStyleProp}
                        />
                      </Card>
                    </>
                  )}

                  {designTab === "advanced" && (
                    <>
                      <Card
                        title={t(locale, "props.advancedCss")}
                        Icon={Braces}
                        tone="violet"
                        defaultOpen
                      >
                        <form
                          className="space-y-2.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!customCssProp.trim() || !customCssVal.trim()) return;
                            setStyleProp(customCssProp.trim(), customCssVal.trim());
                            setCustomCssProp("");
                            setCustomCssVal("");
                          }}
                        >
                          <div className="grid grid-cols-2 gap-2.5">
                            <input
                              value={customCssProp}
                              onChange={(e) => setCustomCssProp(e.target.value)}
                              placeholder="property"
                              aria-label="CSS property"
                              className="wm-input"
                            />
                            <input
                              value={customCssVal}
                              onChange={(e) => setCustomCssVal(e.target.value)}
                              placeholder="value"
                              aria-label="CSS value"
                              className="wm-input"
                            />
                          </div>
                          <WmButton type="submit" size="xs" variant="primary">
                            Apply
                          </WmButton>
                        </form>
                      </Card>
                      <Card
                        title={t(locale, "props.accessibility")}
                        Icon={Accessibility}
                        tone="green"
                        defaultOpen
                      >
                        <dl className="grid grid-cols-2 gap-2.5">
                          <div>
                            <dt className="wm-label">Role</dt>
                            <dd className="font-mono text-xs">
                              {sel.accessibility.role ?? "implicit"}
                            </dd>
                          </div>
                          <div>
                            <dt className="wm-label">Focusable</dt>
                            <dd className="font-mono text-xs">
                              {sel.accessibility.focusable ? "yes" : "no"}
                            </dd>
                          </div>
                        </dl>
                        {sel.accessibility.warnings.length > 0 ? (
                          sel.accessibility.warnings.map((w, i) => (
                            <p
                              key={i}
                              className="flex gap-1.5 text-[11.5px] leading-snug text-orange-800 dark:text-orange-200"
                            >
                              <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" /> {w}
                            </p>
                          ))
                        ) : (
                          <p className="flex gap-1.5 text-[11.5px] text-emerald-800 dark:text-emerald-300">
                            <Check className="h-3.5 w-3.5 shrink-0" /> No problems found
                          </p>
                        )}
                      </Card>
                    </>
                  )}
                </div>
              </div>
            ))}

          {activeTab === "animate" &&
            (!sel ? (
              noSelection
            ) : (
              <Card title={t(locale, "props.animation")} Icon={Zap} tone="orange">
                <p className="wm-muted">
                  Adds motion to the selected {sel.tagName}. Visitors who prefer less motion will
                  not see it.
                </p>
                <div className="wm-tiles">
                  {ANIMATIONS.map(({ preset, label, Icon, trigger }) => (
                    <button
                      key={preset}
                      type="button"
                      className="wm-tile"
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
                              trigger,
                              respectReducedMotion: true,
                            },
                          ],
                          `Add ${preset} animation`,
                        )
                      }
                    >
                      <Icon className="h-[18px] w-[18px]" />
                      {label}
                    </button>
                  ))}
                </div>
              </Card>
            ))}

          {activeTab === "ai" && (
            <div className="flex h-full flex-col gap-2.5">
              {store.chat.length > 0 && (
                <div className="wm-muted flex items-center justify-between px-1">
                  <span>
                    {t(locale, "ai.contextUsage")}: {contextTokens.used}/{contextTokens.budget}{" "}
                    tokens
                  </span>
                  <button
                    type="button"
                    onClick={() => store.clearChat()}
                    className="wm-focus rounded font-medium hover:underline"
                  >
                    {t(locale, "ai.clear")}
                  </button>
                </div>
              )}

              {store.privacy.localOnlyMode && (
                <div className="wm-card tone-orange px-3 py-2 text-[11.5px]">
                  {t(locale, "ai.localOnly")}
                </div>
              )}

              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto">
                {store.chat.length === 0 && (
                  <div className="space-y-4 px-1 pt-3">
                    <div className="tone-violet flex items-center gap-3">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-linear-135 from-blue-600 to-violet-600 text-white shadow-lg shadow-violet-600/25">
                        <Sparkles className="h-5 w-5" />
                      </span>
                      <div>
                        <h2 className="text-[15px] font-bold leading-tight">What should change?</h2>
                        <p className="wm-muted mt-0.5">
                          {sel
                            ? `Working on the selected ${sel.tagName}`
                            : "Select an element on the page first"}
                        </p>
                      </div>
                    </div>
                    <div className="space-y-2">
                      {AI_SUGGESTIONS.map(({ text, Icon, tone }) => (
                        <button
                          key={text}
                          type="button"
                          onClick={() => setAiInput(text)}
                          className={`wm-card wm-focus tone-${tone} flex w-full items-center gap-2.5 p-2.5 text-left text-xs font-medium leading-snug`}
                        >
                          <span className="wm-chip">
                            <Icon className="h-4 w-4" />
                          </span>
                          {text}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {store.chat.map((msg) => (
                  <div
                    key={msg.id}
                    className={`w-fit max-w-[92%] space-y-2 rounded-2xl px-3 py-2.5 text-xs leading-relaxed ${
                      msg.role === "user"
                        ? "ml-auto rounded-br-md bg-linear-135 from-blue-600 to-indigo-600 text-white"
                        : "rounded-bl-md border border-(--line) bg-(--card)"
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                    {msg.plan &&
                      msg.status === "ready" &&
                      editor.hasPendingPreview &&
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
                              // Not ok means the preview was already undone on the page
                              store.updateChatEntry(msg.id, {
                                status: res.ok ? "applied" : "rejected",
                              });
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
                    {msg.plan &&
                      (msg.plan.requiresClarification || msg.plan.operations.length === 0) && (
                        <WmBadge tone="info">Clarification needed</WmBadge>
                      )}
                    {isUndone(msg) && <WmBadge tone="neutral">Undone</WmBadge>}
                    {isInHistory(msg) && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <WmBadge tone="success">Applied</WmBadge>
                        <WmButton
                          size="xs"
                          variant="secondary"
                          onClick={async () => {
                            const res = await sendExtensionMessage<EditorRemoteState>({
                              type: "UNDO",
                            });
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

              <div className="wm-card tone-violet shrink-0 space-y-2 p-2.5">
                <textarea
                  rows={3}
                  value={aiInput}
                  onChange={(e) => setAiInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleAiSubmit();
                    }
                  }}
                  aria-label={t(locale, "ai.placeholder")}
                  placeholder={t(locale, "ai.placeholder")}
                  className="wm-input"
                />
                <div className="flex items-center gap-1.5">
                  <WmButton
                    size="xs"
                    className="w-8 px-0!"
                    variant={voiceActive ? "danger" : "secondary"}
                    onClick={startVoiceInput}
                    title={t(locale, voiceActive ? "ai.voiceStop" : "ai.voiceStart")}
                    aria-label={t(locale, voiceActive ? "ai.voiceStop" : "ai.voiceStart")}
                  >
                    {voiceActive ? (
                      <MicOff className="h-3.5 w-3.5" />
                    ) : (
                      <Mic className="h-3.5 w-3.5" />
                    )}
                  </WmButton>
                  <select
                    aria-label="Context Scope"
                    value={store.aiScope}
                    onChange={(e) => store.setAiScope(e.target.value as typeof store.aiScope)}
                    className="wm-input flex-1"
                  >
                    <option value="selected-element">Element</option>
                    <option value="current-section">Section</option>
                    <option value="current-viewport">Viewport</option>
                    <option value="current-page">Page</option>
                  </select>
                  {aiBusy ? (
                    <WmButton size="xs" variant="danger" onClick={() => abortRef.current?.abort()}>
                      {t(locale, "ai.cancel")}
                    </WmButton>
                  ) : (
                    <WmButton size="xs" variant="primary" onClick={() => handleAiSubmit()}>
                      <Sparkles className="h-3.5 w-3.5" />
                      {t(locale, "ai.send")}
                    </WmButton>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "components" && (
            <div className="space-y-2.5">
              <label className="wm-card tone-slate flex items-center gap-3 p-2.5">
                <span className="wm-label shrink-0">Insert</span>
                <select
                  value={insertPos}
                  onChange={(e) => setInsertPos(e.target.value as typeof insertPos)}
                  className="wm-input"
                >
                  <option value="before">Before selected</option>
                  <option value="after">After selected</option>
                  <option value="inside-end">Inside selected</option>
                  <option value="section-end">End of section</option>
                </select>
              </label>

              <Card title="Elements" Icon={BoxSelect} tone="blue" defaultOpen>
                <div className="wm-tiles">
                  {ELEMENT_CATALOG.map(({ type, label, Icon }) => (
                    <button
                      key={type}
                      type="button"
                      className="wm-tile"
                      onClick={() =>
                        applyOps(
                          [
                            {
                              type: "insertElement",
                              target: editor.selected ? "selected-element" : "document-body",
                              position: editor.selected ? insertPos : "inside-end",
                              elementType: type,
                              attributes: {},
                              styles: {},
                            },
                          ],
                          `Insert ${label}`,
                        )
                      }
                    >
                      <Icon className="h-[18px] w-[18px]" />
                      {label}
                    </button>
                  ))}
                </div>
              </Card>

              <Card title="Sections" Icon={PanelsTopLeft} tone="violet" defaultOpen>
                <div className="wm-tiles">
                  {SECTION_CATALOG.map(({ type, label, Icon }) => (
                    <button
                      key={type}
                      type="button"
                      className="wm-tile"
                      onClick={() =>
                        applyOps(
                          [
                            {
                              type: "insertSection",
                              target: editor.selected ? "selected-section" : "document-body",
                              position: editor.selected ? insertPos : "inside-end",
                              sectionType: type,
                              matchDesignSystem: true,
                              isVisualMockup: type === "newsletter" || type === "contact",
                            },
                          ],
                          `Insert ${type} section`,
                        )
                      }
                    >
                      <Icon className="h-[18px] w-[18px]" />
                      {label}
                    </button>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {activeTab === "layers" && (
            <div className="space-y-2.5">
              <div className="flex gap-1.5">
                <input
                  value={layerQuery}
                  onChange={(e) => setLayerQuery(e.target.value)}
                  aria-label={t(locale, "layers.searchPlaceholder")}
                  placeholder={t(locale, "layers.searchPlaceholder")}
                  className="wm-input"
                />
                <WmButton
                  size="xs"
                  className="w-8 shrink-0 px-0!"
                  title="Refresh"
                  aria-label="Refresh"
                  onClick={async () => {
                    const res = await sendExtensionMessage<LayerTreeNode>({
                      type: "GET_DOM_TREE",
                      maxDepth: 6,
                    });
                    if (res.ok && res.data) store.setDomTree(res.data);
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </WmButton>
              </div>
              {domTree ? (
                <div className="wm-card tone-pink p-1.5">{renderLayerNode(domTree)}</div>
              ) : (
                <EmptyState
                  Icon={Layers}
                  tone="pink"
                  title="No layers yet"
                  text={t(locale, "layers.empty")}
                />
              )}
            </div>
          )}

          {activeTab === "responsive" && (
            <div className="max-w-xl space-y-2.5">
              <Card title="Preview on a device" Icon={MonitorSmartphone} tone="green">
                {DEVICE_GROUPS.map(({ label, Icon, tone, ids }) => (
                  <div key={label} className={`tone-${tone} space-y-1.5`}>
                    <span className="wm-label flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5 text-(--tone)" /> {label}
                    </span>
                    <div className="wm-seg">
                      {ids.map((id) => (
                        <button
                          key={id}
                          type="button"
                          className="basis-0 tabular-nums"
                          aria-label={`${label} ${id.split("-")[1]}px`}
                          aria-pressed={activeBreakpoint === id}
                          onClick={() => void previewDevice(id)}
                        >
                          {id.split("-")[1]}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                {activeBreakpoint !== "global" && (
                  <WmButton
                    size="xs"
                    variant="primary"
                    className="w-full"
                    onClick={() => void previewDevice("global")}
                  >
                    Back to full width
                  </WmButton>
                )}
                <p className="wm-muted">
                  {activeBreakpoint === "global"
                    ? "Chrome shows a debugging notice while a device preview is running. That is expected."
                    : `Style edits now apply to ${activeBreakpoint.replace("-", " ")}px only. The normal page stays as it is.`}
                </p>
              </Card>

              {activeBreakpoint !== "global" && (
                <Card
                  title={
                    responsiveIssues.length === 0
                      ? "No layout problems"
                      : `Layout problems (${responsiveIssues.length})`
                  }
                  Icon={responsiveIssues.length === 0 ? Check : TriangleAlert}
                  tone={responsiveIssues.length === 0 ? "green" : "orange"}
                >
                  <ul className="-mx-1.5 space-y-0.5">
                    {responsiveIssues.slice(0, MAX_LISTED_ISSUES).map((iss, idx) => (
                      <li key={idx}>
                        <button
                          type="button"
                          onClick={() => void selectTarget(iss.selector)}
                          className="wm-focus w-full space-y-0.5 rounded-lg px-1.5 py-2 text-left hover:bg-orange-500/10"
                        >
                          <span className="block text-xs leading-snug">{iss.message}</span>
                          <span className="wm-muted block truncate font-mono">{iss.selector}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {responsiveIssues.length > MAX_LISTED_ISSUES && (
                    <p className="wm-muted">
                      and {responsiveIssues.length - MAX_LISTED_ISSUES} more
                    </p>
                  )}
                </Card>
              )}
            </div>
          )}

          {activeTab === "revisions" && (
            <div className="space-y-2.5">
              <Card title="Change report" Icon={FileText} tone="violet">
                <p className="wm-muted">
                  Before and after pictures with a list of everything that is different now. Undone
                  changes are left out. Save it as a PDF to send to a client.
                </p>
                <WmButton
                  size="xs"
                  variant="primary"
                  disabled={reportBusy || editor.history.undoCount === 0}
                  onClick={() => void createChangeReport()}
                >
                  <FileText className="h-3.5 w-3.5" />
                  {reportBusy ? "Taking pictures…" : "Create report"}
                </WmButton>
              </Card>
              <Card title="Changes in this session" Icon={History} tone="blue">
                {editor.history.transactions.length === 0 ? (
                  <p className="wm-muted">
                    Nothing changed yet. Every edit you make will be listed here.
                  </p>
                ) : (
                  <ol className="space-y-1.5">
                    {editor.history.transactions.map((tx) => (
                      <li
                        key={tx.transactionId}
                        className="rounded-xl border border-(--line) bg-(--card) px-2.5 py-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 font-medium leading-snug [overflow-wrap:anywhere]">
                            {tx.label}
                          </span>
                          <WmBadge tone="info">{tx.source === "ai" ? "AI" : tx.source}</WmBadge>
                        </div>
                        <div className="wm-muted mt-0.5">
                          {tx.operations.length} {tx.operations.length === 1 ? "change" : "changes"}{" "}
                          · {new Date(tx.timestamp).toLocaleTimeString()}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                <div className="flex flex-wrap gap-1.5">
                  <WmButton size="xs" variant="primary" onClick={saveCurrentRevision}>
                    <Camera className="h-3.5 w-3.5" /> Save snapshot
                  </WmButton>
                  <WmButton
                    size="xs"
                    variant="danger"
                    onClick={() => sendExtensionMessage({ type: "RESET_PAGE" })}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> {t(locale, "props.resetPage")}
                  </WmButton>
                </div>
              </Card>
              {revisions.length > 0 && (
                <Card title="Saved snapshots" Icon={Camera} tone="violet">
                  {revisions.map((r) => (
                    <div key={r.id} className="flex items-center justify-between gap-2 text-xs">
                      <span>{r.name}</span>
                      <WmBadge tone={r.status === "approved" ? "success" : "neutral"}>
                        {r.status}
                      </WmBadge>
                    </div>
                  ))}
                </Card>
              )}
            </div>
          )}

          {activeTab === "export" && (
            <div className="space-y-2.5">
              <Card title="Export format" Icon={Package} tone="pink">
                <div className="flex flex-wrap gap-1.5">
                  {EXPORT_FORMATS.map((f) => (
                    <WmButton
                      key={f.id}
                      size="xs"
                      className="h-7! px-2.5!"
                      variant={exportFormat === f.id ? "primary" : "secondary"}
                      aria-pressed={exportFormat === f.id}
                      onClick={() => runExport(f.id)}
                    >
                      {f.label}
                    </WmButton>
                  ))}
                </div>
              </Card>
              {exportArtifact && (
                <Card
                  title={exportArtifact.filename}
                  Icon={Code2}
                  tone="blue"
                  right={
                    <WmButton
                      size="xs"
                      variant="primary"
                      onClick={() => navigator.clipboard?.writeText(exportArtifact.content)}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy
                    </WmButton>
                  }
                >
                  <pre className="max-h-96 select-text overflow-auto rounded-xl bg-[#0f1627] p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
                    {exportArtifact.content}
                  </pre>
                  <WmBadge
                    tone={
                      exportArtifact.provenanceLabel === "verified-source-patch"
                        ? "success"
                        : "warn"
                    }
                  >
                    {exportArtifact.provenanceLabel}
                  </WmBadge>
                </Card>
              )}
            </div>
          )}

          {activeTab === "diagnostics" && (
            <div className="wm-columns">
              <Card title="Appearance" Icon={Palette} tone="pink">
                <div className="wm-seg">
                  {(["light", "dark"] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={theme === option}
                      onClick={() => store.setTheme(option)}
                    >
                      {option === "dark" ? (
                        <Moon className="h-3.5 w-3.5" />
                      ) : (
                        <Sun className="h-3.5 w-3.5" />
                      )}
                      {option === "dark" ? "Dark" : "Light"}
                    </button>
                  ))}
                </div>
                <WmButton
                  size="xs"
                  className="w-full"
                  onClick={() => store.setLocale(locale === "en" ? "bn" : "en")}
                  aria-label="Switch Language"
                >
                  <Globe className="h-3.5 w-3.5" /> {locale === "en" ? "English" : "বাংলা"}
                </WmButton>
              </Card>

              <Card title="AI model" Icon={Sparkles} tone="violet">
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
                  className="wm-input"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="openai-compatible">OpenAI-Compatible</option>
                  <option value="ollama">Local Ollama</option>
                </select>

                {store.modelConfig.provider === "gemini" ? (
                  <select
                    aria-label="Gemini Model"
                    value={store.modelConfig.model}
                    onChange={(e) => store.setModelConfig({ model: e.target.value })}
                    className="wm-input"
                  >
                    <option value="auto">
                      Auto (Hydrogen → Helium → 3.8 Flash → 3.5 Flash Lite)
                    </option>
                    <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Best UI + Fast)</option>
                    <option value="gemini-helium">Gemini Helium (Deep Redesign)</option>
                    <option value="gemini-3.8-flash">Gemini 3.8 Flash (Smart + Fast)</option>
                    <option value="gemini-3.5-flash-lite">
                      Gemini 3.5 Flash Lite (High Quota 500/day)
                    </option>
                    <option value="gemini-3.1-flash-lite">
                      Gemini 3.1 Flash Lite (High Quota 500/day)
                    </option>
                    <option value="gemini-3-flash-preview">Gemini 3 Flash</option>
                  </select>
                ) : (
                  <input
                    aria-label="AI Model"
                    value={store.modelConfig.model}
                    onChange={(e) => store.setModelConfig({ model: e.target.value })}
                    placeholder="Model ID"
                    className="wm-input"
                  />
                )}
              </Card>

              <Card title="Privacy" Icon={ShieldCheck} tone="green">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-xs leading-snug">
                    Local-only mode
                    <span className="wm-muted block">No AI network calls</span>
                  </span>
                  <input
                    type="checkbox"
                    className="wm-switch"
                    checked={store.privacy.localOnlyMode}
                    onChange={(e) => store.updatePrivacy({ localOnlyMode: e.target.checked })}
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-xs leading-snug">
                    Send screenshot to AI
                    <span className="wm-muted block">Gives better design results</span>
                  </span>
                  <input
                    type="checkbox"
                    className="wm-switch"
                    checked={store.privacy.allowScreenshotSharing}
                    onChange={(e) => void toggleScreenshotSharing(e.target.checked)}
                  />
                </label>
              </Card>

              <Card title="AI gateway" Icon={PlugZap} tone="blue">
                <label className="block space-y-1">
                  <span className="wm-label">URL</span>
                  <input
                    value={store.aiGatewayUrl}
                    onChange={(e) => {
                      store.setAiGatewayUrl(e.target.value);
                      setGatewayStatus({ state: "idle", message: "" });
                    }}
                    placeholder="https://your-api.vercel.app or http://127.0.0.1:8787"
                    className="wm-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="wm-label">Access token (optional)</span>
                  <input
                    type="password"
                    value={store.aiGatewayToken}
                    onChange={(e) => store.setAiGatewayToken(e.target.value)}
                    placeholder="BRIGHTANTS_API_TOKEN"
                    className="wm-input"
                  />
                </label>
                <div className="space-y-2">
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
                        const pRes = await fetch(`${checked.normalized}/api/providers`, {
                          headers,
                        });
                        if (pRes.status === 401) {
                          setGatewayStatus({
                            state: "error",
                            message:
                              "Gateway reachable, but Bearer token is required or invalid (HTTP 401).",
                          });
                          return;
                        }
                        const pJson = pRes.ok
                          ? ((await pRes.json()) as {
                              providers?: Array<{ provider: string; configured: boolean }>;
                            })
                          : null;
                        const ready =
                          pJson?.providers?.filter((p) => p.configured).map((p) => p.provider) ??
                          [];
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
                      className={`min-w-0 text-[11px] leading-snug ${
                        gatewayStatus.state === "ok"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : gatewayStatus.state === "error"
                            ? "text-red-600 dark:text-red-400"
                            : "text-zinc-500 dark:text-zinc-400"
                      }`}
                    >
                      {gatewayStatus.message}
                    </span>
                  )}
                </div>
              </Card>

              <Card title="Developer" Icon={GitBranch} tone="slate" defaultOpen={false}>
                <label className="block space-y-1">
                  <span className="wm-label">Local bridge URL</span>
                  <input
                    value={store.bridgeUrl}
                    onChange={(e) => store.setBridgeConfig(e.target.value, store.bridgeToken)}
                    placeholder="http://127.0.0.1:4319"
                    className="wm-input"
                  />
                </label>
                <WmButton size="xs" onClick={refreshDiagnostics}>
                  <Stethoscope className="h-3.5 w-3.5" /> Refresh diagnostics
                </WmButton>
                {store.diagnosticsReport && (
                  <pre className="max-h-64 select-text overflow-auto rounded-xl bg-[#0f1627] p-3 font-mono text-[11px] text-zinc-200">
                    {JSON.stringify(store.diagnosticsReport, null, 2)}
                  </pre>
                )}
              </Card>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
