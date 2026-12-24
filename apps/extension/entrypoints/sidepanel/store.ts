import { create } from "zustand";
import { PROVIDER_IDS, ProviderError, PROVIDERS, type ProviderId } from "@webmorph/ai-engine";
import type {
  AIEditPlan,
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
import { catalogName, disconnect, openCatalog, type Catalog } from "./ai-connection.js";

export type SidePanelTab =
  | "layers"
  | "properties"
  | "ai"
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
  mode: "edit" | "interact";
  url: string;
  title: string;
  selected: ElementInspection | null;
  multiSelectedCount: number;
  fonts: { page: string[]; blocked: string[] };
  history: { undoCount: number; redoCount: number; transactions: PatchTransaction[] };
  /** What the user or the AI put on the page and is still there, newest first. */
  added: Array<{ editorId: string; kind: string; text: string }>;
  hasPendingPreview: boolean;
  conflicts: Array<{ operationId: string; selector: string; reason: string }>;
}

const SETTINGS_STORAGE_KEY = "brightants_settings_v1";

/** Raise this when what is sent, or to whom, changes: everybody is asked again. */
export const CONSENT_VERSION = 1;
/** Who receives data: an AI provider, or Google's speech service behind Chrome's voice typing. */
export type ConsentKind = ProviderId | "voice";

export interface AiSettings {
  provider: ProviderId;
  /** The model picked for each provider. */
  models: Partial<Record<ProviderId, string>>;
  imageModel?: string;
  /** "provider/model id" */
  favorites: string[];
}

export interface PersistedSettings {
  /** Set once the light-first design has been shown; older saves only held the dark default. */
  lightFirst?: boolean;
  theme?: "dark" | "light";
  locale?: Locale;
  privacy?: PrivacySettings;
  ai?: AiSettings;
  consents?: Partial<Record<ConsentKind, number>>;
}

async function readPersistedSettings(): Promise<PersistedSettings> {
  try {
    const saved = (await chrome.storage.local.get(SETTINGS_STORAGE_KEY))[SETTINGS_STORAGE_KEY];
    return saved && typeof saved === "object" ? (saved as PersistedSettings) : {};
  } catch {
    return {};
  }
}

function writePersistedSettings(settings: PersistedSettings): void {
  chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings }).catch(() => {
    // the settings still work until the panel closes
  });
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
  aiScope: ContextScope;
  ai: AiSettings;
  /** Model lists of connected providers; null means not connected, missing means not looked up yet. */
  catalogs: Partial<Record<ProviderId, Catalog | null>>;
  /** What happened the last time a model was really used, by "provider/model id". */
  modelResults: Record<string, { ok: boolean; text: string }>;
  consents: Partial<Record<ConsentKind, number>>;
  consentRequest: { kind: ConsentKind; resolve: (agreed: boolean) => void } | null;
  chat: ChatEntry[];

  hydratePersistedSettings: () => Promise<void>;
  setTheme: (theme: "dark" | "light") => void;
  setLocale: (locale: Locale) => void;
  setActiveTab: (tab: SidePanelTab) => void;
  setCompareOriginal: (val: boolean) => void;
  setEditorState: (state: EditorRemoteState) => void;
  resetEditor: () => void;
  setDomTree: (tree: LayerTreeNode | null) => void;
  setCapabilityReport: (report: CapabilityReport | null) => void;
  setDiagnosticsReport: (report: DiagnosticsReport | null) => void;
  setLastError: (err: SidePanelStore["lastError"]) => void;
  updatePrivacy: (patch: Partial<PrivacySettings>) => void;
  setAiScope: (scope: ContextScope) => void;
  updateAi: (patch: Partial<AiSettings>) => void;
  setCatalog: (id: ProviderId, catalog: Catalog | null) => void;
  /** Looks a provider up once per panel; pass refresh to ask the provider again. */
  loadCatalog: (id: ProviderId, refresh?: boolean) => Promise<void>;
  disconnectProvider: (id: ProviderId) => Promise<void>;
  setModelResult: (id: ProviderId, modelId: string, result: { ok: boolean; text: string }) => void;
  /** Resolves right away when the user already agreed to the current wording. */
  ensureConsent: (kind: ConsentKind) => Promise<boolean>;
  answerConsent: (agreed: boolean) => void;
  revokeConsents: () => void;
  addChatEntry: (entry: ChatEntry) => void;
  updateChatEntry: (id: string, patch: Partial<ChatEntry>) => void;
  clearChat: () => void;
}

function extractPersistable(state: SidePanelStore): PersistedSettings {
  return {
    lightFirst: true,
    theme: state.theme,
    locale: state.locale,
    privacy: state.privacy,
    ai: state.ai,
    consents: state.consents,
  };
}

const NO_EDITOR: EditorRemoteState = {
  enabled: false,
  mode: "edit",
  url: "",
  title: "",
  selected: null,
  multiSelectedCount: 0,
  fonts: { page: [], blocked: [] },
  history: { undoCount: 0, redoCount: 0, transactions: [] },
  added: [],
  hasPendingPreview: false,
  conflicts: [],
};

const withSaved = (s: SidePanelStore, saved: PersistedSettings): Partial<SidePanelStore> => ({
  theme: saved.lightFirst && saved.theme ? saved.theme : s.theme,
  locale: saved.locale === "bn" || saved.locale === "en" ? saved.locale : s.locale,
  privacy: { ...s.privacy, ...saved.privacy },
  ai: saved.ai && PROVIDER_IDS.includes(saved.ai.provider) ? { ...s.ai, ...saved.ai } : s.ai,
  consents: saved.consents ?? s.consents,
});

export const useSidePanelStore = create<SidePanelStore>((set, get) => ({
  theme: "light",
  locale: "en",
  activeTab: "properties",
  compareOriginal: false,
  connected: false,
  settingsHydrated: false,
  lastError: null,
  editor: NO_EDITOR,
  domTree: null,
  capabilityReport: null,
  diagnosticsReport: null,
  privacy: {
    localOnlyMode: false,
    allowScreenshotSharing: false,
    redactEmailsAndPhones: true,
    maxContextTokens: 4000,
  },
  aiScope: "selected-element",
  ai: { provider: "openrouter", models: {}, favorites: [] },
  catalogs: {},
  modelResults: {},
  consents: {},
  consentRequest: null,
  chat: [],

  hydratePersistedSettings: async () => {
    const saved = await readPersistedSettings();
    set((s) => ({ settingsHydrated: true, ...withSaved(s, saved) }));
    // Versions up to 0.4 kept a gateway token here and in localStorage; writing back drops it
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    writePersistedSettings(extractPersistable(get()));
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
  resetEditor: () => set({ editor: NO_EDITOR, domTree: null }),
  setDomTree: (domTree) => set({ domTree }),
  setCapabilityReport: (capabilityReport) => set({ capabilityReport }),
  setDiagnosticsReport: (diagnosticsReport) => set({ diagnosticsReport }),
  setLastError: (lastError) => set({ lastError }),
  updatePrivacy: (patch) => {
    set((s) => ({ privacy: { ...s.privacy, ...patch } }));
    writePersistedSettings(extractPersistable(get()));
  },
  setAiScope: (aiScope) => set({ aiScope }),
  updateAi: (patch) => {
    set((s) => ({ ai: { ...s.ai, ...patch } }));
    writePersistedSettings(extractPersistable(get()));
  },
  setCatalog: (id, catalog) => set((s) => ({ catalogs: { ...s.catalogs, [id]: catalog } })),
  loadCatalog: async (id, refresh = false) => {
    if (get().catalogs[id] !== undefined && !refresh) return;
    try {
      get().setCatalog(id, await openCatalog(id, refresh));
    } catch (err) {
      // A key that stopped working has to be entered again; anything else may pass by itself
      if (err instanceof ProviderError && err.code === "invalid-key") get().setCatalog(id, null);
      throw err;
    }
  },
  disconnectProvider: async (id) => {
    await disconnect(id);
    get().setCatalog(id, null);
  },
  setModelResult: (id, modelId, result) =>
    set((s) => ({ modelResults: { ...s.modelResults, [`${id}/${modelId}`]: result } })),
  ensureConsent: (kind) => {
    if (get().consents[kind] === CONSENT_VERSION) return Promise.resolve(true);
    get().consentRequest?.resolve(false);
    return new Promise((resolve) => set({ consentRequest: { kind, resolve } }));
  },
  answerConsent: (agreed) => {
    const request = get().consentRequest;
    if (!request) return;
    set((s) => ({
      consentRequest: null,
      consents: agreed ? { ...s.consents, [request.kind]: CONSENT_VERSION } : s.consents,
    }));
    writePersistedSettings(extractPersistable(get()));
    request.resolve(agreed);
  },
  revokeConsents: () => {
    set({ consents: {} });
    writePersistedSettings(extractPersistable(get()));
  },
  addChatEntry: (entry) => set((s) => ({ chat: [...s.chat, entry] })),
  updateChatEntry: (id, patch) =>
    set((s) => ({
      chat: s.chat.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    })),
  clearChat: () => set({ chat: [] }),
}));

// Every tab can have a side panel of its own: a permission taken back or a key deleted in one counts in all of them
chrome.storage.onChanged.addListener((changes, area) => {
  const saved = area === "local" && (changes[SETTINGS_STORAGE_KEY]?.newValue as PersistedSettings | undefined);
  if (saved) useSidePanelStore.setState((s) => withSaved(s, saved));
  if (area !== "session") return;
  for (const id of PROVIDER_IDS) {
    const change = changes[catalogName(id)];
    if (change) useSidePanelStore.getState().setCatalog(id, (change.newValue as Catalog | undefined) ?? null);
  }
});

export const consentName = (kind: ConsentKind): string => (kind === "voice" ? "Voice typing" : PROVIDERS[kind].name);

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
