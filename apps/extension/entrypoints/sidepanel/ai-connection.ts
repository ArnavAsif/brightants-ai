import {
  connectProvider,
  ProviderError,
  PROVIDERS,
  type AccountInfo,
  type ProviderId,
  type ProviderModel,
} from "@webmorph/ai-engine";

/**
 * API keys and model lists. Keys live in chrome.storage.session (memory, gone when Chrome closes)
 * unless the user asks to keep them; then chrome.storage.local, which is NOT encrypted.
 * Both areas are closed to content scripts by the background script, and keys never leave this file
 * except in the header of a request to the provider they belong to.
 */
const keyName = (id: ProviderId) => `ai_key_${id}`;
export const catalogName = (id: ProviderId) => `ai_models_${id}`;
const CATALOG_MAX_AGE_MS = 6 * 60 * 60 * 1000;

export interface Catalog {
  at: number;
  account?: AccountInfo;
  models: ProviderModel[];
}

export async function readKey(id: ProviderId): Promise<string | null> {
  const name = keyName(id);
  const found =
    (await chrome.storage.session.get(name))[name] ?? (await chrome.storage.local.get(name))[name];
  return typeof found === "string" ? found : null;
}

const hasAccess = (id: ProviderId) =>
  chrome.permissions.contains({ origins: [PROVIDERS[id].origin] });

/** The key to use for a request, or an error the user can act on. */
export async function requireKey(id: ProviderId): Promise<string> {
  const key = await readKey(id);
  if (!key || !(await hasAccess(id))) {
    throw new ProviderError(
      "invalid-key",
      `${PROVIDERS[id].name} is not connected. Add your API key in Settings.`,
    );
  }
  return key;
}

async function loadCatalog(id: ProviderId, key: string): Promise<Catalog> {
  const catalog: Catalog = { at: Date.now(), ...(await connectProvider(id, key)) };
  await chrome.storage.session.set({ [catalogName(id)]: catalog });
  return catalog;
}

/** Must run straight from a click: Chrome only asks for access to a site then. */
export async function connect(id: ProviderId, rawKey: string, remember: boolean): Promise<Catalog> {
  const { origin, name } = PROVIDERS[id];
  const key = rawKey.trim();
  if (!/^[\x21-\x7e]{8,512}$/.test(key)) {
    throw new ProviderError(
      "invalid-key",
      "This does not look like an API key. Copy the whole key, without spaces.",
    );
  }
  if (!(await chrome.permissions.request({ origins: [origin] }))) {
    throw new ProviderError(
      "no-access",
      `Chrome needs your permission to talk to ${name}. Press Connect again and choose Allow.`,
    );
  }
  const catalog = await loadCatalog(id, key);
  await chrome.storage.session.remove(keyName(id));
  await chrome.storage.local.remove(keyName(id));
  await chrome.storage[remember ? "local" : "session"].set({ [keyName(id)]: key });
  return catalog;
}

/** Deletes the key and the model list, and gives the site access back. */
export async function disconnect(id: ProviderId): Promise<void> {
  await chrome.storage.session.remove([keyName(id), catalogName(id)]);
  await chrome.storage.local.remove(keyName(id));
  await chrome.permissions.remove({ origins: [PROVIDERS[id].origin] }).catch(() => false);
}

/** The model list of a connected provider, from memory while it is fresh. Null when not connected. */
export async function openCatalog(id: ProviderId, refresh = false): Promise<Catalog | null> {
  const key = await readKey(id);
  if (!key || !(await hasAccess(id))) return null;
  const cached = (await chrome.storage.session.get(catalogName(id)))[catalogName(id)] as
    Catalog | undefined;
  if (cached && !refresh && Date.now() - cached.at < CATALOG_MAX_AGE_MS) return cached;
  return loadCatalog(id, key);
}
