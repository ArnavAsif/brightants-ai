import type { ElementFingerprint } from "@webmorph/shared-schema";
import {
  ElementIdentityRegistry,
  isExtensionElement,
  resolveElementByFingerprint,
} from "@webmorph/selector-engine";

export interface TrackedPatchBinding {
  operationId: string;
  fingerprint: ElementFingerprint;
  /** What this patch controls on the element: CSS property names, or "#text". */
  keys: string[];
  reapply: (el: Element, keys: string[]) => void;
  verifyIntact: (el: Element, keys: string[]) => boolean;
  conflictCount: number;
  lastReapplyAt: number;
  paused: boolean;
}

export interface ConflictNotice {
  operationId: string;
  selector: string;
  reason: string;
}

/**
 * Conflict-aware dynamic DOM reconciler.
 * Uses a single batched MutationObserver with loop protection and automatic pausing
 * when a frontend framework (React/Vue/Angular) repeatedly overwrites a patched element.
 */
export class DynamicDomReconciler {
  private observer: MutationObserver | null = null;
  private bindings = new Map<string, TrackedPatchBinding>();
  private isInternalMutation = false;
  suspended = false;
  private scheduled = false;
  private doc: Document;
  private registry: ElementIdentityRegistry;
  private onConflict?: (notice: ConflictNotice) => void;
  private onBatchProcessed?: () => void;
  private routeCheckInterval: ReturnType<typeof setInterval> | null = null;
  private lastUrl: string;
  private onRouteChange?: (nextUrl: string) => void;

  constructor(options: {
    doc: Document;
    registry: ElementIdentityRegistry;
    onConflict?: (notice: ConflictNotice) => void;
    onBatchProcessed?: () => void;
    onRouteChange?: (nextUrl: string) => void;
  }) {
    this.doc = options.doc;
    this.registry = options.registry;
    this.onConflict = options.onConflict;
    this.onBatchProcessed = options.onBatchProcessed;
    this.onRouteChange = options.onRouteChange;
    this.lastUrl = options.doc.location?.href ?? "";
  }

  start(): void {
    if (this.observer || typeof MutationObserver === "undefined") return;
    const root = this.doc.body ?? this.doc.documentElement;
    if (!root) return;

    this.observer = new MutationObserver((records) => {
      if (this.isInternalMutation) return;
      const hasExternal = records.some((r) => {
        const targetEl = r.target instanceof Element ? r.target : r.target.parentElement;
        return !isExtensionElement(targetEl);
      });
      if (!hasExternal) return;
      this.scheduleReconcile();
    });

    this.observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "class", "src", "href"],
    });

    // SPA route change watcher without monkey-patching host app history aggressively
    this.routeCheckInterval = setInterval(() => {
      const current = this.doc.location?.href ?? "";
      if (current && current !== this.lastUrl) {
        this.lastUrl = current;
        this.onRouteChange?.(current);
      }
    }, 500);
  }

  runInternalMutation<T>(fn: () => T): T {
    this.isInternalMutation = true;
    try {
      return fn();
    } finally {
      this.isInternalMutation = false;
    }
  }

  registerBinding(binding: Omit<TrackedPatchBinding, "conflictCount" | "lastReapplyAt" | "paused">): void {
    this.bindings.set(binding.operationId, {
      ...binding,
      conflictCount: 0,
      lastReapplyAt: 0,
      paused: false,
    });
  }

  unregisterBinding(operationId: string): void {
    this.bindings.delete(operationId);
  }

  getActiveBindingCount(): number {
    return this.bindings.size;
  }

  getPausedConflicts(): ConflictNotice[] {
    const out: ConflictNotice[] = [];
    for (const b of this.bindings.values()) {
      if (b.paused) {
        out.push({
          operationId: b.operationId,
          selector: b.fingerprint.cssSelector,
          reason: "Paused after repeated framework overwrites to avoid infinite mutation loops.",
        });
      }
    }
    return out;
  }

  /** Pairs each binding with the keys no newer patch on the same element has taken over. */
  private getOwnedBindings(): Array<{ binding: TrackedPatchBinding; keys: string[] }> {
    const claimed = new Map<string, string[]>();
    const owned: Array<{ binding: TrackedPatchBinding; keys: string[] }> = [];
    for (const binding of Array.from(this.bindings.values()).reverse()) {
      const id = binding.fingerprint.editorId;
      const taken = claimed.get(id) ?? [];
      // "background" and "background-color" overwrite each other, so they count as the same claim
      const keys = binding.keys.filter(
        (k) => !taken.some((t) => t === k || k.startsWith(`${t}-`) || t.startsWith(`${k}-`)),
      );
      claimed.set(id, [...taken, ...binding.keys]);
      if (keys.length > 0) owned.unshift({ binding, keys });
    }
    return owned;
  }

  reconcileNow(): void {
    if (this.suspended) return;
    const now = Date.now();
    this.runInternalMutation(() => {
      for (const { binding, keys } of this.getOwnedBindings()) {
        if (binding.paused) continue;
        const match = resolveElementByFingerprint(this.doc, binding.fingerprint, this.registry, 0.8);
        if (!match.element || match.result.requiresConfirmation) continue;
        if (binding.verifyIntact(match.element, keys)) continue;

        if (now - binding.lastReapplyAt < 2000) {
          binding.conflictCount += 1;
        } else {
          binding.conflictCount = 1;
        }
        binding.lastReapplyAt = now;

        if (binding.conflictCount >= 3) {
          binding.paused = true;
          this.onConflict?.({
            operationId: binding.operationId,
            selector: binding.fingerprint.cssSelector,
            reason:
              "Host framework overwrote this element 3 times within 2s. Patch paused to preserve site stability.",
          });
          continue;
        }

        binding.reapply(match.element, keys);
      }
    });
    this.onBatchProcessed?.();
  }

  private scheduleReconcile(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    const trigger = () => {
      this.scheduled = false;
      this.reconcileNow();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(trigger);
    } else {
      setTimeout(trigger, 16);
    }
  }

  stop(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.routeCheckInterval) {
      clearInterval(this.routeCheckInterval);
      this.routeCheckInterval = null;
    }
    this.bindings.clear();
  }
}
