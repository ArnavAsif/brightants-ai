import React, { useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, KeyRound, RefreshCw, Sparkles, Star, Unplug } from "lucide-react";
import {
  isFreeModel,
  PROVIDER_IDS,
  PROVIDERS,
  testModel,
  type ProviderId,
  type ProviderModel,
} from "@webmorph/ai-engine";
import { WmBadge, WmButton } from "@webmorph/ui";
import { Card } from "./Card.js";
import { connect, requireKey } from "./ai-connection.js";
import { IS_DOCKED, IS_POPUP, openSidePanel } from "./PanelPlace.js";
import { useSidePanelStore } from "./store.js";

/** Enough to scroll through; searching narrows down the rest. */
const MAX_LISTED_MODELS = 80;

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const shortTokens = (n: number): string =>
  n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}K`;
const dollars = (n: number): string => `$${n >= 0.01 || n === 0 ? n.toFixed(2) : n.toPrecision(2)}`;

function priceLabel(model: ProviderModel): string | null {
  if (isFreeModel(model)) return "Free";
  return model.pricing
    ? `${dollars(model.pricing.input)} in / ${dollars(model.pricing.output)} out per 1M tokens`
    : null;
}

function ModelFacts({ model }: { model: ProviderModel }): React.JSX.Element {
  const facts = [
    model.contextTokens && `${shortTokens(model.contextTokens)} context`,
    model.vision && "Sees images",
    model.reasoning && "Reasoning",
    model.structuredOutput && "JSON output",
  ].filter(Boolean);
  const price = priceLabel(model);
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-zinc-600 dark:text-zinc-400">
      {price === "Free" ? <WmBadge tone="success">Free</WmBadge> : price && <span>{price}</span>}
      {facts.length > 0 && <span>{facts.join(" · ")}</span>}
      {model.retiresOn && <WmBadge tone="warn">Ends {model.retiresOn.slice(0, 10)}</WmBadge>}
    </span>
  );
}

export function AiSettings(): React.JSX.Element {
  const store = useSidePanelStore();
  const { provider } = store.ai;
  const adapter = PROVIDERS[provider];
  const catalog = store.catalogs[provider];

  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState<"connect" | "refresh" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    setKey("");
    setShowKey(false);
    setError("");
    store.loadCatalog(provider).catch((err) => setError(messageOf(err)));
  }, [provider]);

  async function run(kind: "connect" | "refresh", work: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(kind);
    setError("");
    try {
      await work();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(null);
    }
  }

  const submitKey = () =>
    void run("connect", async () => {
      const connected = await connect(provider, key, remember);
      setKey("");
      store.setCatalog(provider, connected);
    });

  return (
    <>
      <Card
        title="AI provider"
        Icon={Sparkles}
        tone="violet"
        right={
          catalog ? (
            <WmBadge tone="success">Connected</WmBadge>
          ) : (
            <WmBadge>
              {catalog === null ? "Not connected" : error ? "Problem" : "Checking..."}
            </WmBadge>
          )
        }
      >
        <label className="flex items-center gap-2">
          <span aria-hidden="true" className="wm-chip text-[11px] font-bold">
            {adapter.name.replace("Google ", "").slice(0, 2)}
          </span>
          <select
            aria-label="AI provider"
            value={provider}
            disabled={busy !== null}
            onChange={(e) => store.updateAi({ provider: e.target.value as ProviderId })}
            className="wm-input"
          >
            {PROVIDER_IDS.map((id) => (
              <option key={id} value={id}>
                {PROVIDERS[id].name}
                {store.catalogs[id] ? " (connected)" : ""}
              </option>
            ))}
          </select>
        </label>

        {catalog !== null ? (
          <>
            {catalog && (
              <p className="wm-muted">
                The key was accepted. All AI cost goes to your own {adapter.name} account.
                {catalog.account?.usedUsd !== undefined &&
                  ` Used with this key so far: ${dollars(catalog.account.usedUsd)}.`}
                {typeof catalog.account?.limitRemainingUsd === "number" &&
                  ` Left under its limit: ${dollars(catalog.account.limitRemainingUsd)}.`}
                {catalog.account?.freeTier &&
                  " This account has not bought credit yet, so only free models can work."}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              <WmButton
                size="xs"
                disabled={busy !== null}
                onClick={() => void run("refresh", () => store.loadCatalog(provider, true))}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy === "refresh" ? "animate-spin" : ""}`} />{" "}
                Refresh models
              </WmButton>
              <WmButton
                size="xs"
                variant="danger"
                onClick={() => void store.disconnectProvider(provider)}
              >
                <Unplug className="h-3.5 w-3.5" /> Disconnect and delete key
              </WmButton>
            </div>
          </>
        ) : IS_POPUP || IS_DOCKED ? (
          <>
            <p className="wm-muted">
              {IS_DOCKED
                ? "To keep your key away from the website, add it in the browser's side panel."
                : "Chrome closes this popup when it asks for your permission, so add your key in the side panel."}
            </p>
            <WmButton
              variant="primary"
              onClick={() =>
                void openSidePanel().then(
                  () => !IS_DOCKED && window.close(),
                  (err) => setError(messageOf(err)),
                )
              }
            >
              Open the side panel
            </WmButton>
          </>
        ) : (
          <form
            className="space-y-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              submitKey();
            }}
          >
            <label className="block space-y-1">
              <span className="wm-label">Your {adapter.name} API key</span>
              <span className="flex gap-1.5">
                <input
                  type={showKey ? "text" : "password"}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Paste your key"
                  className="wm-input"
                />
                <WmButton
                  size="xs"
                  className="w-8 shrink-0 px-0!"
                  aria-label={showKey ? "Hide key" : "Show key"}
                  aria-pressed={showKey}
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </WmButton>
              </span>
            </label>
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <span className="text-xs leading-snug">
                Remember on this computer
                <span className="wm-muted block">
                  {remember
                    ? "Saved without encryption in this Chrome profile. Anyone who can use this profile or its files could read it."
                    : "Off: the key is forgotten when Chrome closes."}
                </span>
              </span>
              <input
                type="checkbox"
                className="wm-switch"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <WmButton
                size="xs"
                variant="primary"
                type="submit"
                disabled={!key.trim() || busy !== null}
              >
                <KeyRound className="h-3.5 w-3.5" />{" "}
                {busy === "connect" ? "Checking key..." : "Connect"}
              </WmButton>
              <a
                href={adapter.keyPage}
                target="_blank"
                rel="noreferrer"
                className="wm-focus rounded text-xs font-medium text-blue-700 hover:underline dark:text-blue-300"
              >
                Get a key
              </a>
            </div>
            <p className="wm-muted">
              Connecting only checks the key and reads the model list, which is free. The key goes
              to {adapter.name} and nowhere else.
            </p>
          </form>
        )}
        {error && (
          <p role="alert" className="text-[11.5px] leading-snug text-red-600 dark:text-red-300">
            {error}
          </p>
        )}
      </Card>

      {catalog && <ModelPicker key={provider} models={catalog.models} />}
    </>
  );
}

function ModelPicker({ models }: { models: ProviderModel[] }): React.JSX.Element {
  const store = useSidePanelStore();
  const { provider, favorites } = store.ai;
  const adapter = PROVIDERS[provider];
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "free" | "paid" | "starred">("all");
  const [testing, setTesting] = useState(false);

  const usable = useMemo(() => models.filter((m) => m.kind === "text"), [models]);
  const hasPrices = usable.some((m) => m.pricing);
  const starred = new Set(favorites);
  const refOf = (m: ProviderModel) => `${provider}/${m.id}`;

  const chosenId = store.ai.models[provider];
  const chosen = usable.find((m) => m.id === chosenId);
  const result = chosen && store.modelResults[refOf(chosen)];

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = usable.filter((m) => {
    if (filter === "free" && !isFreeModel(m)) return false;
    if (filter === "paid" && (!m.pricing || isFreeModel(m))) return false;
    if (filter === "starred" && !starred.has(refOf(m))) return false;
    const text = `${m.name} ${m.id} ${m.group}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const groups = new Map<string, ProviderModel[]>();
  for (const m of matches.slice(0, MAX_LISTED_MODELS))
    groups.set(m.group, [...(groups.get(m.group) ?? []), m]);

  async function test(model: ProviderModel): Promise<void> {
    setTesting(true);
    try {
      const { usage } = await testModel(provider, await requireKey(provider), model);
      const used = usage ? ` The test used ${usage.inputTokens + usage.outputTokens} tokens.` : "";
      store.setModelResult(provider, model.id, {
        ok: true,
        text: `Works with your account.${used}`,
      });
    } catch (err) {
      store.setModelResult(provider, model.id, { ok: false, text: messageOf(err) });
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card title="Model" Icon={Star} tone="blue">
      {chosen ? (
        <div className="space-y-2 rounded-xl border border-(--line) p-2.5">
          <div className="text-xs font-semibold">{chosen.name}</div>
          <ModelFacts model={chosen} />
          <div className="flex flex-wrap items-center gap-2">
            <WmButton size="xs" disabled={testing} onClick={() => void test(chosen)}>
              {testing ? "Testing..." : "Test model"}
            </WmButton>
            <span className="wm-muted">
              {result ? "" : "Not tested yet. A test uses a few tokens of your account."}
            </span>
          </div>
          {result && (
            <p
              role="status"
              className={`text-[11.5px] leading-snug ${result.ok ? "text-emerald-700 dark:text-emerald-300" : "text-red-600 dark:text-red-300"}`}
            >
              {result.text}
            </p>
          )}
        </div>
      ) : (
        <p
          role="status"
          className="text-[11.5px] font-medium leading-snug text-amber-800 dark:text-amber-300"
        >
          {chosenId
            ? `${adapter.name} no longer lists "${chosenId}". Pick another model; we never switch by ourselves.`
            : "Pick a model below to turn AI on."}
        </p>
      )}

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search models"
        placeholder={`Search ${usable.length} models`}
        className="wm-input"
      />
      <div className="wm-seg" role="group" aria-label="Filter models">
        {(["all", ...(hasPrices ? (["free", "paid"] as const) : []), "starred"] as const).map(
          (id) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {{ all: "All", free: "Free", paid: "Paid", starred: "Starred" }[id]}
            </button>
          ),
        )}
      </div>
      {!hasPrices && (
        <p className="wm-muted">
          {adapter.name} does not list prices here, so we cannot say which models are free.{" "}
          <a
            href={adapter.pricingPage}
            target="_blank"
            rel="noreferrer"
            className="wm-focus rounded font-medium underline"
          >
            See its prices
          </a>
        </p>
      )}

      <div
        role="radiogroup"
        aria-label="Model"
        className="max-h-80 space-y-2 overflow-y-auto rounded-xl bg-(--card) px-2 pb-1"
      >
        {[...groups].map(([group, list]) => (
          <div key={group}>
            <div className="wm-label sticky top-0 z-10 bg-(--card) py-1">{group}</div>
            {list.map((m) => (
              <div
                key={m.id}
                className={`flex items-start gap-1 rounded-lg ${m.id === chosenId ? "bg-blue-600/12" : "hover:bg-zinc-500/10"}`}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={m.id === chosenId}
                  onClick={() =>
                    store.updateAi({ models: { ...store.ai.models, [provider]: m.id } })
                  }
                  className="wm-focus min-w-0 flex-1 cursor-pointer rounded-lg px-2 py-1.5 text-left"
                >
                  <span className="block text-xs font-medium leading-snug">{m.name}</span>
                  {m.name !== m.id && (
                    <span className="block truncate font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                      {m.id}
                    </span>
                  )}
                  <ModelFacts model={m} />
                </button>
                <button
                  type="button"
                  className="wm-action mt-1"
                  aria-label={`Star ${m.name}`}
                  aria-pressed={starred.has(refOf(m))}
                  onClick={() =>
                    store.updateAi({
                      favorites: starred.has(refOf(m))
                        ? favorites.filter((f) => f !== refOf(m))
                        : [...favorites, refOf(m)],
                    })
                  }
                >
                  <Star
                    className={`h-3.5 w-3.5 ${starred.has(refOf(m)) ? "fill-amber-400 text-amber-500" : ""}`}
                  />
                </button>
              </div>
            ))}
          </div>
        ))}
        {matches.length === 0 && <p className="wm-muted py-3 text-center">No model matches.</p>}
        {matches.length > MAX_LISTED_MODELS && (
          <p className="wm-muted py-1 text-center">
            Showing {MAX_LISTED_MODELS} of {matches.length}. Search to narrow it down.
          </p>
        )}
      </div>
    </Card>
  );
}
