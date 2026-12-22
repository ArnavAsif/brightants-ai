import { create } from "zustand";
import type {
  AIEditPlan,
  AIModelConfig,
  CapabilityReport,
  ContextScope,
  DiagnosticsReport,
  ElementInspection,
  ExtensionMessage,
  ExtensionResponse,
  PatchTransaction,
  PrivacySettings,
} from "@webmorph/shared-schema";
import type { LayerTreeNode } from "@webmorph/dom-engine";
import type { Locale } from "@webmorph/utils";

export type SidePanelTab =
  | "layers"
  | "properties"
  | "ai"
  | "components"
  | "animate"
  | "responsive"
  | "revisions"
  | "export"
  | "diagnostics";

export interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  plan?: AIEditPlan;
  status?: "streaming" | "ready" | "applied" | "rejected" | "error";
  transactionId?: string;
}

export interface EditorRemoteState {
  enabled: boolean;
  mode: "edit" | "interact" | "preview" | "client-meeting";
  url: string;
  title: string;
  selected: ElementInspection | null;
  multiSelectedCount: number;
  history: { undoCount: number; redoCount: number; transactions: PatchTransaction[] };
  hasPendingPreview: boolean;
  conflicts: Array<{ operationId: string; selector: string; reason: string }>;
}

const SETTINGS_STORAGE_KEY = "brightants_settings_v1";

export interface PersistedSettings {
  /** Set once the light-first design has been shown; older saves only held the dark default. */
  lightFirst?: boolean;
  theme?: "dark" | "light";
  locale?: Locale;
  privacy?: PrivacySettings;
  aiGatewayUrl?: string;
  aiGatewayToken?: string;
  modelConfig?: AIModelConfig;
  bridgeUrl?: string;
}

export function validateGatewayUrl(raw: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: "Enter an HTTPS AI Gateway URL or local development URL." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Invalid URL format. Example: https://your-api.vercel.app" };
  }
  const isLocal = parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
  if (parsed.protocol === "https:") {
    return { valid: true, normalized: parsed.origin + parsed.pathname.replace(/\/+$/, "") };
  }
  if (parsed.protocol === "http:" && isLocal) {
    return { valid: true, normalized: parsed.origin + parsed.pathname.replace(/\/+$/, "") };
  }
  return {
    valid: false,
    error: "Remote AI Gateway URL must use HTTPS (plain HTTP is only allowed for localhost/127.0.0.1).",
  };
}

function getDefaultGatewayUrl(): string {
  const configured =
    typeof import.meta !== "undefined"
      ? ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[
          "VITE_DEFAULT_AI_GATEWAY_URL"
        ] ?? "")
      : "";
  if (configured) {
    const checked = validateGatewayUrl(configured);
    if (checked.valid && checked.normalized) return checked.normalized;
  }
  return "http://127.0.0.1:8787";
}

async function readPersistedSettings(): Promise<PersistedSettings | null> {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      const result = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
      const val = result?.[SETTINGS_STORAGE_KEY];
      if (val && typeof val === "object") return val as PersistedSettings;
    }
  } catch {
    // fall through to localStorage
  }
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as PersistedSettings;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writePersistedSettings(settings: PersistedSettings): void {
  try {
    if (typeof chrome !== "undefined" && chrome.storage?.local) {
      void chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings });
    }
  } catch {
    // ignore chrome.storage write failure
  }
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    }
  } catch {
    // ignore localStorage write failure
  }
}

interface SidePanelStore {
  theme: "dark" | "light";
  locale: Locale;
  activeTab: SidePanelTab;
  compareOriginal: boolean;
  connected: boolean;
  settingsHydrated: boolean;
  lastError: { code: string; message: string; actionableHint?: string } | null;
  editor: EditorRemoteState;
  domTree: LayerTreeNode | null;
  capabilityReport: CapabilityReport | null;
  diagnosticsReport: DiagnosticsReport | null;
  privacy: PrivacySettings;
  aiGatewayUrl: string;
  aiGatewayToken: string;
  aiScope: ContextScope;
  modelConfig: AIModelConfig;
  chat: ChatEntry[];
  bridgeUrl: string;
  bridgeToken: string;

  hydratePersistedSettings: () => Promise<void>;
  setTheme: (theme: "dark" | "light") => void;
  setLocale: (locale: Locale) => void;
  setActiveTab: (tab: SidePanelTab) => void;
  setCompareOriginal: (val: boolean) => void;
  setEditorState: (state: EditorRemoteState) => void;
  setDomTree: (tree: LayerTreeNode | null) => void;
  setCapabilityReport: (report: CapabilityReport | null) => void;
  setDiagnosticsReport: (report: DiagnosticsReport | null) => void;
  setLastError: (err: SidePanelStore["lastError"]) => void;
  updatePrivacy: (patch: Partial<PrivacySettings>) => void;
  setAiGatewayUrl: (url: string) => void;
  setAiGatewayToken: (token: string) => void;
  setAiScope: (scope: ContextScope) => void;
  setModelConfig: (patch: Partial<AIModelConfig>) => void;
  addChatEntry: (entry: ChatEntry) => void;
  updateChatEntry: (id: string, patch: Partial<ChatEntry>) => void;
  clearChat: () => void;
  setBridgeConfig: (url: string, token: string) => void;
}

function extractPersistable(state: SidePanelStore): PersistedSettings {
  return {
    lightFirst: true,
    theme: state.theme,
    locale: state.locale,
    privacy: state.privacy,
    aiGatewayUrl: state.aiGatewayUrl,
    aiGatewayToken: state.aiGatewayToken,
    modelConfig: state.modelConfig,
    bridgeUrl: state.bridgeUrl,
  };
}

export const useSidePanelStore = create<SidePanelStore>((set, get) => ({
  theme: "light",
  locale: "en",
  activeTab: "properties",
  compareOriginal: false,
  connected: false,
  settingsHydrated: false,
  lastError: null,
  editor: {
    enabled: false,
    mode: "edit",
    url: "",
    title: "",
    selected: null,
    multiSelectedCount: 0,
    history: { undoCount: 0, redoCount: 0, transactions: [] },
    hasPendingPreview: false,
    conflicts: [],
  },
  domTree: null,
  capabilityReport: null,
  diagnosticsReport: null,
  privacy: {
    localOnlyMode: false,
    allowAiContextSharing: true,
    allowScreenshotSharing: false,
    redactEmailsAndPhones: true,
    maxContextTokens: 4000,
  },
  aiGatewayUrl: getDefaultGatewayUrl(),
  aiGatewayToken: "",
  aiScope: "selected-element",
  modelConfig: {
    provider: "gemini",
    model: "auto",
    maxTokens: 8192,
    temperature: 0.2,
    taskTier: "small",
  },
  chat: [],
  bridgeUrl: "http://127.0.0.1:4319",
  bridgeToken: "",

  hydratePersistedSettings: async () => {
    const saved = await readPersistedSettings();
    if (!saved) {
      set({ settingsHydrated: true });
      return;
    }
    set((s) => {
      const checkedGateway = saved.aiGatewayUrl ? validateGatewayUrl(saved.aiGatewayUrl) : null;
      return {
        settingsHydrated: true,
        theme: saved.lightFirst && saved.theme ? saved.theme : s.theme,
        locale: saved.locale === "bn" || saved.locale === "en" ? saved.locale : s.locale,
        privacy: saved.privacy ? { ...s.privacy, ...saved.privacy } : s.privacy,
        aiGatewayUrl:
          checkedGateway?.valid && checkedGateway.normalized
            ? checkedGateway.normalized
            : s.aiGatewayUrl,
        aiGatewayToken:
          typeof saved.aiGatewayToken === "string" ? saved.aiGatewayToken : s.aiGatewayToken,
        modelConfig: saved.modelConfig ? { ...s.modelConfig, ...saved.modelConfig } : s.modelConfig,
        bridgeUrl: typeof saved.bridgeUrl === "string" && saved.bridgeUrl ? saved.bridgeUrl : s.bridgeUrl,
      };
    });
  },

  setTheme: (theme) => {
    set({ theme });
    writePersistedSettings(extractPersistable(get()));
  },
  setLocale: (locale) => {
    set({ locale });
    writePersistedSettings(extractPersistable(get()));
  },
  setActiveTab: (activeTab) => set({ activeTab }),
  setCompareOriginal: (compareOriginal) => set({ compareOriginal }),
  setEditorState: (editor) => set({ editor, connected: true, lastError: null }),
  setDomTree: (domTree) => set({ domTree }),
  setCapabilityReport: (capabilityReport) => set({ capabilityReport }),
  setDiagnosticsReport: (diagnosticsReport) => set({ diagnosticsReport }),
  setLastError: (lastError) => set({ lastError }),
  updatePrivacy: (patch) => {
    set((s) => ({ privacy: { ...s.privacy, ...patch } }));
    writePersistedSettings(extractPersistable(get()));
  },
  setAiGatewayUrl: (aiGatewayUrl) => {
    set({ aiGatewayUrl });
    const checked = validateGatewayUrl(aiGatewayUrl);
    if (checked.valid && checked.normalized) {
      writePersistedSettings({ ...extractPersistable(get()), aiGatewayUrl: checked.normalized });
    }
  },
  setAiGatewayToken: (aiGatewayToken) => {
    set({ aiGatewayToken });
    writePersistedSettings(extractPersistable(get()));
  },
  setAiScope: (aiScope) => set({ aiScope }),
  setModelConfig: (patch) => {
    set((s) => ({ modelConfig: { ...s.modelConfig, ...patch } }));
    writePersistedSettings(extractPersistable(get()));
  },
  addChatEntry: (entry) => set((s) => ({ chat: [...s.chat, entry] })),
  updateChatEntry: (id, patch) =>
    set((s) => ({
      chat: s.chat.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    })),
  clearChat: () => set({ chat: [] }),
  setBridgeConfig: (bridgeUrl, bridgeToken) => {
    set({ bridgeUrl, bridgeToken });
    writePersistedSettings(extractPersistable(get()));
  },
}));

export async function sendExtensionMessage<T = unknown>(
  message: ExtensionMessage,
): Promise<ExtensionResponse<T>> {
  if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
    return {
      ok: false,
      error: {
        code: "DISCONNECTED_COMPONENT",
        message: "Chrome extension runtime is not available in this context.",
      },
    };
  }
  try {
    const res = (await chrome.runtime.sendMessage(message)) as ExtensionResponse<T>;
    return res ?? { ok: false, error: { code: "DISCONNECTED_COMPONENT", message: "Empty response" } };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: "DISCONNECTED_COMPONENT",
        message: err instanceof Error ? err.message : String(err),
      },
    };
  }
}
