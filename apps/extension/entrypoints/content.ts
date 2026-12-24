import {
  ExtensionMessageSchema,
  type ElementInspection,
  type ExtensionResponse,
  type PageDock,
  type PatchTransaction,
} from "@webmorph/shared-schema";
import { ElementIdentityRegistry, isExtensionElement, resolveTargetReference } from "@webmorph/selector-engine";
import {
  buildLayerTree,
  generateCapabilityReport,
  getElementBoundingBox,
  inspectElement,
  navigateRelativeElement,
  pickDeepestElementAtPoint,
  pictureFileName,
  pictureUrls,
  toSvgFile,
} from "@webmorph/dom-engine";
import { computeResizeStyles } from "@webmorph/layout-engine";
import { FONT_FAILED_EVENT, PatchEngine } from "@webmorph/patch-engine";
import { validateCssDeclaration } from "@webmorph/security-engine";
import { firstFamily } from "@webmorph/utils";
import { DesignSystemEngine } from "@webmorph/design-system-engine";
import { ContextEngine } from "@webmorph/context-engine";
import { exportChanges, type ExportFormat } from "@webmorph/code-exporter";
import { createActionableError, DiagnosticsCollector } from "@webmorph/diagnostics";
import { ChangeReportCapture } from "../change-report.js";

export default defineContentScript({
  // Never injected by itself: the background script adds it to a tab after the user clicks the toolbar icon there
  registration: "runtime",
  main(ctx) {
    const win = window as unknown as { __WEBMORPH_INITIALIZED__?: boolean };
    if (win.__WEBMORPH_INITIALIZED__) return;
    win.__WEBMORPH_INITIALIZED__ = true;

    const registry = new ElementIdentityRegistry();
    const designSystemEngine = new DesignSystemEngine();
    const contextEngine = new ContextEngine();
    const diagnostics = new DiagnosticsCollector();
    const customLabels = new Map<string, string>();
    const lockedIds = new Set<string>();

    let enabled = false;
    let mode: "edit" | "interact" = "edit";
    let hoveredElement: Element | null = null;
    let selectedElement: Element | null = null;
    let multiSelectedElements: Element[] = [];
    let inlineEditingEl: HTMLElement | null = null;
    let inlineBeforeText = "";

    let shadowHost: HTMLDivElement | null = null;
    let shadowRoot: ShadowRoot | null = null;
    let hoverBoxEl: HTMLDivElement | null = null;
    let selectBoxEl: HTMLDivElement | null = null;
    let toolbarEl: HTMLDivElement | null = null;
    /** Keeps the toolbar centred in the part of the page a docked panel leaves free. */
    let toolbarMargin = "";
    let rafHandle = 0;

    const patchEngine = new PatchEngine({
      doc: document,
      registry,
      designSystemProvider: () => designSystemEngine.extract(document),
      onConflict: (notice) => {
        diagnostics.record("warn", "patch-engine", notice.reason, "FRAMEWORK_CONFLICT", {
          selector: notice.selector,
        });
        emitStateUpdate();
      },
      onRouteChange: (nextUrl) => {
        diagnostics.record("info", "content-script", `SPA navigation detected: ${nextUrl}`);
        designSystemEngine.invalidate();
        selectedElement = null;
        patchEngine.setSelection(null);
        scheduleOverlaySync();
        emitStateUpdate();
      },
      onBatchProcessed: () => {
        diagnostics.incrementObserverBatches(1);
      },
    });

    function emitStateUpdate(): void {
      try {
        chrome.runtime.sendMessage({
          type: "CONTENT_EVENT",
          event: "STATE_UPDATED",
          payload: getEditorStatePayload(),
        });
      } catch {
        // Side panel may be closed
      }
    }

    const blockedFonts = new Set<string>();
    document.addEventListener(FONT_FAILED_EVENT, (e) => {
      blockedFonts.add(String((e as CustomEvent).detail));
      emitStateUpdate();
    });

    /** Families the page itself brings along; made-up stand-ins such as "Figtree Fallback" left out. */
    function getPageFonts(): string[] {
      const names = new Set(Array.from(document.fonts, (face) => firstFamily(face.family)));
      return [...names].filter((name) => !/fallback/i.test(name)).slice(0, 40);
    }

    /** What a slider is showing before it is let go. A stylesheet, so the element's own styles stay as they are. */
    let trialSheet: HTMLStyleElement | null = null;
    let trialElement: Element | null = null;
    let endTextTrial: (() => void) | null = null;

    function endTrial(): void {
      endTextTrial?.();
      endTextTrial = null;
      trialSheet?.remove();
      trialElement?.removeAttribute("data-webmorph-trial");
      trialSheet = trialElement = null;
    }

    function tryStyles(properties: Record<string, string> | null): void {
      const entries = Object.entries(properties ?? {}).filter(([prop, value]) => validateCssDeclaration(prop, value).valid);
      if (!selectedElement || entries.length === 0) return endTrial();
      if (trialElement !== selectedElement) endTrial();
      trialElement = selectedElement;
      trialElement.setAttribute("data-webmorph-trial", "");
      if (!trialSheet) {
        trialSheet = document.createElement("style");
        trialSheet.setAttribute("data-webmorph-ui", "true");
        document.head.append(trialSheet);
      }
      const rules = entries.map(([prop, value]) => `${prop}: ${value} !important`).join("; ");
      trialSheet.textContent = `[data-webmorph-trial] { ${rules}; transition: none !important }`;
    }

    /** What was put on the page by these edits and is still there, newest first. */
    function getAdded(transactions: PatchTransaction[]): Array<{ editorId: string; kind: string; text: string }> {
      return transactions
        .flatMap((tx) => tx.operations)
        .flatMap(({ operation: op, status, proposedState }) => {
          if (status !== "applied" || (op.type !== "insertElement" && op.type !== "insertSection")) return [];
          const editorId = String(proposedState?.["editorId"] ?? "");
          const el = registry.getById(editorId);
          if (!el) return [];
          const kind = op.type === "insertSection" ? op.sectionType : (op.elementType ?? el.tagName.toLowerCase());
          return [{ editorId, kind, text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60) }];
        })
        .reverse();
    }

    function getEditorStatePayload() {
      // A page that fades its changes would otherwise report the value from before the edit
      for (const animation of selectedElement?.getAnimations({ subtree: true }) ?? []) {
        if (animation instanceof CSSTransition) animation.finish();
      }
      const inspection: ElementInspection | null =
        selectedElement && selectedElement.isConnected
          ? inspectElement(selectedElement, registry, customLabels)
          : null;
      return {
        enabled,
        mode,
        url: document.location.href,
        title: document.title,
        selected: inspection,
        multiSelectedCount: multiSelectedElements.length,
        fonts: { page: getPageFonts(), blocked: [...blockedFonts] },
        history: patchEngine.history.getStateSummary(),
        added: getAdded(patchEngine.history.getTransactions()),
        hasPendingPreview: patchEngine.hasPendingPreview(),
        responsiveRules: patchEngine.responsiveEngine.getRules(),
        conflicts: patchEngine.reconciler.getPausedConflicts(),
      };
    }

    function mountOverlayShadowDom(): void {
      if (shadowHost) return;
      shadowHost = document.createElement("div");
      shadowHost.id = "webmorph-ai-shadow-host";
      shadowHost.setAttribute("data-webmorph-ui", "true");
      shadowHost.style.cssText =
        "all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483646;";
      shadowRoot = shadowHost.attachShadow({ mode: "open" });

      const style = document.createElement("style");
      style.textContent = `
        :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        .wm-box { position: fixed; pointer-events: none; box-sizing: border-box; transition: transform 40ms linear; }
        .wm-hover { border: 1.5px dashed #3b82f6; background: rgba(59, 130, 246, 0.08); }
        .wm-select { border: 2px solid #2563eb; background: rgba(37, 99, 235, 0.05); }
        .wm-tag {
          position: absolute; top: -24px; left: 0; background: #2563eb; color: #fff;
          font: 600 11px/1.3 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; padding: 2px 8px; border-radius: 7px;
          white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.2);
        }
        .wm-handle {
          position: absolute; width: 9px; height: 9px; background: #ffffff;
          border: 1.5px solid #2563eb; border-radius: 2px; pointer-events: auto; cursor: nwse-resize;
        }
        .wm-handle-se { right: -5px; bottom: -5px; }
        .wm-toolbar {
          position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%);
          pointer-events: auto; display: flex; align-items: center; gap: 4px;
          padding: 5px; background: #ffffff; color: #35405a;
          border: 1px solid #dde4f1; border-radius: 14px;
          box-shadow: 0 14px 34px -8px rgba(16, 32, 80, 0.4); font-size: 12px;
        }
        .wm-btn {
          background: transparent; color: #35405a; border: 0;
          border-radius: 10px; padding: 7px 11px; cursor: pointer; font: 600 12px/1 "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
        }
        .wm-btn:hover { background: #edf1f9; color: #151c2e; }
        .wm-btn:focus-visible { outline: 2px solid #3d80fb; outline-offset: 1px; }
        .wm-btn[data-active="true"] { background: linear-gradient(135deg, #0a6cf0, #3b4fe6); color: #ffffff; }
        .wm-sep { width: 1px; height: 18px; background: #dde4f1; margin: 0 2px; }
      `;

      hoverBoxEl = document.createElement("div");
      hoverBoxEl.className = "wm-box wm-hover";
      hoverBoxEl.style.display = "none";

      selectBoxEl = document.createElement("div");
      selectBoxEl.className = "wm-box wm-select";
      selectBoxEl.style.display = "none";
      const tag = document.createElement("div");
      tag.className = "wm-tag";
      selectBoxEl.appendChild(tag);

      const handleSE = document.createElement("div");
      handleSE.className = "wm-handle wm-handle-se";
      handleSE.title = "Drag to resize";
      handleSE.addEventListener("pointerdown", startResizeDrag);
      selectBoxEl.appendChild(handleSE);

      toolbarEl = document.createElement("div");
      toolbarEl.className = "wm-toolbar";
      toolbarEl.setAttribute("role", "toolbar");
      toolbarEl.setAttribute("aria-label", "Tweako Floating Toolbar");
      toolbarEl.style.margin = toolbarMargin;
      renderFloatingToolbar();

      shadowRoot.append(style, hoverBoxEl, selectBoxEl, toolbarEl);
      document.documentElement.appendChild(shadowHost);
    }

    const DOCK_SESSION_KEY = "brightants-dock";
    let dockHost: HTMLDivElement | null = null;
    let undoDockSpace: (() => void) | null = null;
    let redoDockSpace: (() => void) | null = null;

    /** Shows the panel in a frame along one edge and makes room for it, or removes it (null). */
    function setPageDock(dock: PageDock | null, savedSize?: number): void {
      dockHost?.remove();
      dockHost = null;
      undoDockSpace?.();
      undoDockSpace = null;
      redoDockSpace = null;
      toolbarMargin = "";
      if (toolbarEl) toolbarEl.style.margin = toolbarMargin;
      try {
        if (!dock) sessionStorage.removeItem(DOCK_SESSION_KEY);
      } catch {
        // storage is blocked in sandboxed pages; the dock then just closes on navigation
      }
      if (!dock) return;

      const vertical = dock === "left";
      const clampSize = (px: number) =>
        Math.round(Math.max(vertical ? 320 : 220, Math.min(px, (vertical ? innerWidth : innerHeight) * 0.7)));

      dockHost = document.createElement("div");
      dockHost.setAttribute("data-webmorph-ui", "true");
      const root = dockHost.attachShadow({ mode: "closed" });
      const frame = document.createElement("iframe");
      frame.src = chrome.runtime.getURL(`sidepanel.html?place=${dock}`);
      frame.title = "Tweako panel";
      frame.allow = "microphone; clipboard-write";
      frame.style.cssText = "border:0;width:100%;height:100%;display:block;color-scheme:normal";
      const grip = document.createElement("div");
      grip.style.cssText = `position:absolute;touch-action:none;${
        vertical ? "top:0;bottom:0;width:6px;cursor:ew-resize" : "left:0;right:0;height:6px;cursor:ns-resize"
      };${vertical ? "right:-3px" : "top:-3px"}`;
      root.append(frame, grip);

      const html = document.documentElement;
      const marginProp = `margin-${dock}`;
      const prevMargin = [html.style.getPropertyValue(marginProp), html.style.getPropertyPriority(marginProp)] as const;
      undoDockSpace = () => {
        html.style.removeProperty(marginProp);
        if (prevMargin[0]) html.style.setProperty(marginProp, prevMargin[0], prevMargin[1]);
      };

      let size = 0;
      const resize = (px: number) => {
        size = clampSize(px);
        dockHost!.style.cssText = `all:initial;position:fixed;z-index:2147483647;box-shadow:0 0 24px rgba(0,0,0,.28);${
          vertical ? `top:0;bottom:0;width:${size}px` : `left:0;right:0;height:${size}px`
        };${dock}:0`;
        html.style.setProperty(marginProp, `${size}px`, "important");
        toolbarMargin = vertical ? `0 0 0 ${size / 2}px` : `0 0 ${size}px`;
        if (toolbarEl) toolbarEl.style.margin = toolbarMargin;
        scheduleOverlaySync();
      };
      const save = () => {
        try {
          sessionStorage.setItem(DOCK_SESSION_KEY, `${dock}:${size}`);
        } catch {
          // see above
        }
      };
      grip.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        grip.setPointerCapture(e.pointerId);
        grip.onpointermove = (ev) => resize(vertical ? ev.clientX : innerHeight - ev.clientY);
        grip.onpointerup = () => {
          grip.onpointermove = null;
          save();
        };
      });

      redoDockSpace = () => resize(size);
      resize(savedSize ?? (vertical ? 380 : 350));
      save();
      html.appendChild(dockHost);
    }

    /** Brings a docked panel back after the user follows a link within the site. */
    function restorePageDock(): void {
      if (window !== window.top) return;
      try {
        const saved = /^(left|bottom):(\d+)$/.exec(sessionStorage.getItem(DOCK_SESSION_KEY) ?? "");
        if (saved) setPageDock(saved[1] as PageDock, Number(saved[2]));
      } catch {
        // storage is blocked
      }
    }
    restorePageDock();

    function renderFloatingToolbar(): void {
      if (!toolbarEl) return;
      toolbarEl.replaceChildren();
      const addBtn = (label: string, onClick: () => void, active = false) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wm-btn";
        btn.textContent = label;
        btn.dataset.active = String(active);
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          onClick();
        });
        toolbarEl!.appendChild(btn);
      };
      const addSep = () => {
        const sep = document.createElement("span");
        sep.className = "wm-sep";
        toolbarEl!.appendChild(sep);
      };

      addBtn("Select", () => setMode("edit"), mode === "edit");
      addBtn("Deselect", () => setMode("interact"), mode === "interact");
      addSep();
      addBtn("Parent", () => navigateSelection("parent"));
      addBtn("Child", () => navigateSelection("child"));
      addBtn("Text", () => startInlineTextEdit());
      addSep();
      addBtn("Undo", () => {
        undoLatest();
        scheduleOverlaySync();
        emitStateUpdate();
      });
      addBtn("Redo", () => {
        patchEngine.history.redo();
        scheduleOverlaySync();
        emitStateUpdate();
      });
      addSep();
      addBtn("Exit", () => setEnabled(false));
    }

    function startResizeDrag(e: PointerEvent): void {
      if (!selectedElement || !(selectedElement instanceof HTMLElement)) return;
      e.preventDefault();
      e.stopPropagation();
      const targetEl = selectedElement;
      const startBox = getElementBoundingBox(targetEl);
      const startX = e.clientX;
      const startY = e.clientY;
      let latestW = `${Math.round(startBox.width)}px`;
      let latestH = `${Math.round(startBox.height)}px`;

      const onMove = (ev: PointerEvent) => {
        const res = computeResizeStyles(startBox, ev.clientX - startX, ev.clientY - startY, {
          lockAspectRatio: ev.shiftKey,
        });
        latestW = res.width;
        latestH = res.height;
        targetEl.style.width = latestW;
        targetEl.style.height = latestH;
        scheduleOverlaySync();
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        patchEngine.executeTransaction(
          [
            {
              type: "setStyle",
              target: "selected-element",
              properties: { width: latestW, height: latestH },
              important: false,
            },
          ],
          { label: `Resize to ${latestW} × ${latestH}`, source: "manual" },
        );
        emitStateUpdate();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    }

    function startInlineTextEdit(): void {
      if (!selectedElement || !(selectedElement instanceof HTMLElement)) return;
      if (inlineEditingEl) finishInlineTextEdit();
      inlineEditingEl = selectedElement;
      inlineBeforeText = selectedElement.textContent ?? "";
      selectedElement.contentEditable = "true";
      selectedElement.focus();
      const onBlur = () => {
        selectedElement?.removeEventListener("blur", onBlur);
        finishInlineTextEdit();
      };
      selectedElement.addEventListener("blur", onBlur);
    }

    function finishInlineTextEdit(): void {
      if (!inlineEditingEl) return;
      const el = inlineEditingEl;
      inlineEditingEl = null;
      el.removeAttribute("contenteditable");
      const nextText = (el.textContent ?? "").trim();
      if (nextText !== inlineBeforeText.trim()) {
        // Restore momentarily so PatchEngine records exact undo state
        el.textContent = inlineBeforeText;
        patchEngine.executeTransaction(
          [
            {
              type: "setText",
              target: "selected-element",
              text: nextText,
              preserveNestedMarkup: true,
            },
          ],
          { label: "Inline text edit", source: "manual" },
        );
        emitStateUpdate();
      }
    }

    function syncOverlayPositions(): void {
      if (!enabled || !hoverBoxEl || !selectBoxEl) return;

      if (mode !== "edit") {
        hoverBoxEl.style.display = "none";
        selectBoxEl.style.display = "none";
        return;
      }

      if (hoveredElement && hoveredElement.isConnected && hoveredElement !== selectedElement) {
        const b = getElementBoundingBox(hoveredElement);
        hoverBoxEl.style.display = "block";
        hoverBoxEl.style.left = `${b.left}px`;
        hoverBoxEl.style.top = `${b.top}px`;
        hoverBoxEl.style.width = `${b.width}px`;
        hoverBoxEl.style.height = `${b.height}px`;
      } else {
        hoverBoxEl.style.display = "none";
      }

      if (selectedElement && selectedElement.isConnected) {
        const b = getElementBoundingBox(selectedElement);
        selectBoxEl.style.display = "block";
        selectBoxEl.style.left = `${b.left}px`;
        selectBoxEl.style.top = `${b.top}px`;
        selectBoxEl.style.width = `${b.width}px`;
        selectBoxEl.style.height = `${b.height}px`;
        const tagEl = selectBoxEl.querySelector(".wm-tag");
        if (tagEl) {
          tagEl.textContent = `${selectedElement.tagName.toLowerCase()} · ${Math.round(b.width)}×${Math.round(b.height)}`;
        }
      } else {
        selectBoxEl.style.display = "none";
      }
    }

    function scheduleOverlaySync(): void {
      if (rafHandle) return;
      rafHandle = requestAnimationFrame(() => {
        rafHandle = 0;
        syncOverlayPositions();
      });
    }

    function clearHover(): void {
      hoveredElement = null;
      scheduleOverlaySync();
    }

    /** The mouse went to the toolbar or out of the page, where no more mousemove follows. */
    function onMouseOut(e: MouseEvent): void {
      if (!(e.relatedTarget instanceof Element) || isExtensionElement(e.relatedTarget)) clearHover();
    }

    function onMouseMove(e: MouseEvent): void {
      if (removeIfCutOff()) return;
      if (!enabled || mode !== "edit") return;
      const picked = pickDeepestElementAtPoint(document, e.clientX, e.clientY);
      if (picked && !isExtensionElement(picked)) {
        hoveredElement = picked;
        scheduleOverlaySync();
      }
    }

    function onClick(e: MouseEvent): void {
      if (!enabled || mode !== "edit") return;
      if (e.target instanceof Element && isExtensionElement(e.target)) return;
      const picked = pickDeepestElementAtPoint(document, e.clientX, e.clientY);
      if (!picked || isExtensionElement(picked)) return;
      if (inlineEditingEl && inlineEditingEl.contains(picked)) return;

      const id = registry.getOrAssignId(picked);
      if (lockedIds.has(id)) return;

      e.preventDefault();
      e.stopPropagation();

      if (e.shiftKey) {
        if (!multiSelectedElements.includes(picked)) {
          multiSelectedElements.push(picked);
        }
      } else {
        multiSelectedElements = [picked];
      }

      const t0 = performance.now();
      selectedElement = picked;
      patchEngine.setSelection(picked);
      diagnostics.recordMetric("lastInspectionMs", performance.now() - t0);
      scheduleOverlaySync();
      emitStateUpdate();
    }

    function selectElement(el: Element | null): void {
      selectedElement = el;
      multiSelectedElements = el ? [el] : [];
      patchEngine.setSelection(el);
    }

    function onDblClick(e: MouseEvent): void {
      if (!enabled || mode !== "edit") return;
      if (e.target instanceof Element && isExtensionElement(e.target)) return;
      if (selectedElement) {
        e.preventDefault();
        e.stopPropagation();
        startInlineTextEdit();
      }
    }

    const isTypingIn = (target?: EventTarget): boolean =>
      target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));

    function onKeyDown(e: KeyboardEvent): void {
      if (!enabled || inlineEditingEl) return;
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) patchEngine.history.redo();
        else undoLatest();
        scheduleOverlaySync();
        emitStateUpdate();
      } else if (isMod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        patchEngine.history.redo();
        scheduleOverlaySync();
        emitStateUpdate();
      } else if (e.key === "Escape") {
        selectedElement = null;
        patchEngine.setSelection(null);
        scheduleOverlaySync();
        emitStateUpdate();
      } else if (e.key === "Delete" && mode === "edit" && selectedElement?.isConnected && !isTypingIn(e.composedPath()[0])) {
        e.preventDefault();
        patchEngine.executeTransaction(
          [{ type: "removeElement", target: "selected-element", softHide: false }],
          { label: "Delete element", source: "manual" },
        );
        scheduleOverlaySync();
        emitStateUpdate();
      } else if (mode === "edit" && selectedElement) {
        if (e.altKey && e.key === "ArrowUp") {
          e.preventDefault();
          navigateSelection("parent");
        } else if (e.altKey && e.key === "ArrowDown") {
          e.preventDefault();
          navigateSelection("child");
        } else if (e.altKey && e.key === "ArrowLeft") {
          e.preventDefault();
          navigateSelection("prev-sibling");
        } else if (e.altKey && e.key === "ArrowRight") {
          e.preventDefault();
          navigateSelection("next-sibling");
        }
      }
    }

    function navigateSelection(dir: "parent" | "child" | "prev-sibling" | "next-sibling"): void {
      if (!selectedElement) return;
      const next = navigateRelativeElement(selectedElement, dir);
      if (next) {
        selectElement(next);
        scheduleOverlaySync();
        emitStateUpdate();
      }
    }

    const reportCapture = new ChangeReportCapture(patchEngine, () => {
      if (shadowHost) shadowHost.style.display = "none";
      if (dockHost) dockHost.style.display = "none";
      undoDockSpace?.();
      return () => {
        if (shadowHost) shadowHost.style.display = "";
        redoDockSpace?.();
        scheduleOverlaySync();
      };
    });

    /** Unfinished typing and an unapplied AI preview join the history first, so redo can bring them back. */
    function undoLatest(): void {
      finishInlineTextEdit();
      patchEngine.commitPreview();
      patchEngine.history.undo();
    }

    /** "interact" lets go of the selection and leaves every click to the page itself. */
    function setMode(nextMode: "edit" | "interact"): void {
      mode = nextMode;
      if (mode === "interact") {
        finishInlineTextEdit();
        selectedElement = null;
        multiSelectedElements = [];
        patchEngine.setSelection(null);
      }
      renderFloatingToolbar();
      scheduleOverlaySync();
      emitStateUpdate();
    }

    function setEnabled(next: boolean): void {
      if (next === enabled) return;
      const t0 = performance.now();
      endTrial();
      enabled = next;
      if (enabled) {
        mountOverlayShadowDom();
        patchEngine.startReconciliation();
        document.addEventListener("mousemove", onMouseMove, true);
        document.addEventListener("mouseout", onMouseOut, true);
        document.addEventListener("click", onClick, true);
        document.addEventListener("dblclick", onDblClick, true);
        document.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("scroll", scheduleOverlaySync, true);
        window.addEventListener("resize", scheduleOverlaySync, true);
        diagnostics.recordMetric("activationMs", performance.now() - t0);
        diagnostics.record("info", "content-script", "Tweako editor activated");
      } else {
        finishInlineTextEdit();
        document.removeEventListener("mousemove", onMouseMove, true);
        document.removeEventListener("mouseout", onMouseOut, true);
        document.removeEventListener("click", onClick, true);
        document.removeEventListener("dblclick", onDblClick, true);
        document.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("scroll", scheduleOverlaySync, true);
        window.removeEventListener("resize", scheduleOverlaySync, true);
        if (rafHandle) {
          cancelAnimationFrame(rafHandle);
          rafHandle = 0;
        }
        shadowHost?.remove();
        shadowHost = null;
        shadowRoot = null;
        hoverBoxEl = null;
        selectBoxEl = null;
        toolbarEl = null;
        hoveredElement = null;
        patchEngine.reconciler.stop();
        diagnostics.record("info", "content-script", "Tweako editor deactivated and cleaned up");
      }
      emitStateUpdate();
    }

    async function getPictureFile(): Promise<{ name: string; dataUrl?: string; url?: string }> {
      const el = selectedElement;
      if (!el?.isConnected) throw new Error("Pick a picture or an icon on the page first.");
      const read = (blob: Blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("This picture could not be read."));
          reader.readAsDataURL(blob);
        });
      if (el.closest("svg")) {
        const type = "image/svg+xml";
        return { name: pictureFileName(el, type), dataUrl: await read(new Blob([toSvgFile(el)], { type })) };
      }
      const urls = pictureUrls(el);
      if (urls.length === 0) throw new Error("There is no picture here to download.");
      for (const url of urls) {
        try {
          // Not from the cache: the copy there was not asked for in a way that lets it be read
          const res = await fetch(url, { cache: "reload" });
          const blob = await res.blob();
          // Chrome passes on at most 64 MB, and the text form of a file is a third bigger
          if (!res.ok || !blob.type.startsWith("image/") || blob.size > 45_000_000) continue;
          return { name: pictureFileName(el, blob.type, url), dataUrl: await read(blob) };
        } catch {
          // Another website that does not allow it; the next address may be this site's own
        }
      }
      const url = urls.at(-1)!;
      if (!/^https?:/.test(url)) throw new Error("This picture could not be downloaded.");
      return { name: "", url };
    }

    // Every panel holds a port to its page, so the page notices however the panel is closed
    const panels = new Set<chrome.runtime.Port>();
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== "panel") return;
      let moving = false;
      panels.add(port);
      port.onMessage.addListener((message) => {
        // Chrome does not tell the page when the mouse goes into a panel docked in it
        if (message === "mouse-here") clearHover();
        else moving = message === "moving";
      });
      port.onDisconnect.addListener(() => {
        panels.delete(port);
        if (!moving && panels.size === 0) setEnabled(false);
      });
    });

    /**
     * After an update or reload this copy is cut off from the extension; take its toolbar and listeners away.
     * Asks Chrome, not ctx.isInvalid: that is also true for a working copy, when the script was added to the page twice.
     */
    function removeIfCutOff(): boolean {
      if (chrome.runtime?.id) return false;
      try {
        setPageDock(null);
        setEnabled(false);
      } catch {
        // the last step reports to the extension, which is gone
      }
      return true;
    }
    ctx.onInvalidated(removeIfCutOff);

    chrome.runtime.onMessage.addListener((rawMessage, _sender, sendResponse) => {
      const parsed = ExtensionMessageSchema.safeParse(rawMessage);
      if (!parsed.success) {
        sendResponse({
          ok: false,
          error: createActionableError("VALIDATION_ERROR", "Invalid content script message"),
        } satisfies ExtensionResponse);
        return false;
      }

      const msg = parsed.data;
      if (msg.type !== "TRY_STYLES") endTrial();
      try {
        switch (msg.type) {
          case "TRY_STYLES":
            tryStyles(enabled ? msg.properties : null);
            scheduleOverlaySync();
            sendResponse({ ok: true });
            return false;

          case "TRY_TEXT":
            if (enabled) endTextTrial = patchEngine.tryText(msg.editorId, msg.index, msg.text);
            scheduleOverlaySync();
            sendResponse({ ok: true });
            return false;

          case "PING":
            sendResponse({ ok: true, data: { alive: true, enabled, url: document.location.href } });
            return false;

          case "TOGGLE_EDITOR":
            setEnabled(msg.enabled);
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "SET_MODE":
            setMode(msg.mode);
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "GET_EDITOR_STATE":
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "SELECT_ELEMENT": {
            const match = resolveTargetReference(document, msg.target, {
              selectedElement,
              registry,
            });
            if (!match.element) {
              sendResponse({
                ok: false,
                error: createActionableError("TARGET_RESOLUTION_FAILED", match.result.reason),
              });
              return false;
            }
            selectedElement = match.element;
            multiSelectedElements = [match.element];
            patchEngine.setSelection(match.element);
            // Picked from the panel's list while selecting on the page was off
            if (mode !== "edit") setMode("edit");
            match.element.scrollIntoView({ behavior: "smooth", block: "nearest" });
            scheduleOverlaySync();
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;
          }

          case "NAVIGATE_SELECTION":
            navigateSelection(msg.direction);
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "GET_DOM_TREE": {
            const root = document.body ?? document.documentElement;
            const tree = buildLayerTree(root, registry, {
              maxDepth: msg.maxDepth,
              customLabels,
              lockedIds,
            });
            sendResponse({ ok: true, data: tree });
            return false;
          }

          case "APPLY_OPERATIONS": {
            const t0 = performance.now();
            const tx: PatchTransaction = patchEngine.executeTransaction(msg.operations, {
              label: msg.label,
              source: msg.source,
              previewOnly: msg.previewOnly,
            });
            diagnostics.recordMetric("lastPatchMs", performance.now() - t0);
            const added = msg.source === "manual" && tx.status === "committed" ? getAdded([tx])[0] : undefined;
            const addedEl = added && registry.getById(added.editorId);
            if (addedEl) {
              selectElement(addedEl);
              addedEl.scrollIntoView({ block: "center", behavior: "smooth" });
            }
            scheduleOverlaySync();
            sendResponse({ ok: tx.status === "committed", data: { transaction: tx, state: getEditorStatePayload() } });
            return false;
          }

          case "APPLY_AI_PLAN": {
            const tx = patchEngine.executeTransaction(msg.plan.operations, {
              label: msg.plan.summary,
              source: "ai",
              aiPrompt: msg.prompt,
            });
            scheduleOverlaySync();
            sendResponse({ ok: tx.status === "committed", data: { transaction: tx, state: getEditorStatePayload() } });
            return false;
          }

          case "PREVIEW_AI_PLAN": {
            const tx = patchEngine.executeTransaction(msg.plan.operations, {
              label: msg.plan.summary,
              source: "ai",
              aiPrompt: msg.prompt,
              previewOnly: true,
              atomic: false,
            });
            scheduleOverlaySync();
            sendResponse({ ok: tx.operations.some((o) => o.status === "applied"), data: { transaction: tx, state: getEditorStatePayload() } });
            return false;
          }

          case "COMMIT_PREVIEW": {
            const tx = patchEngine.commitPreview();
            scheduleOverlaySync();
            sendResponse({ ok: Boolean(tx), data: { transaction: tx, state: getEditorStatePayload() } });
            return false;
          }

          case "REJECT_PREVIEW": {
            const rejected = patchEngine.rejectPreview();
            scheduleOverlaySync();
            sendResponse({ ok: rejected, data: getEditorStatePayload() });
            return false;
          }

          case "UNDO":
            undoLatest();
            scheduleOverlaySync();
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "REDO":
            patchEngine.history.redo();
            scheduleOverlaySync();
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "RESET_ELEMENT": {
            const match = resolveTargetReference(document, msg.target, {
              selectedElement,
              registry,
            });
            if (match.element) patchEngine.resetElement(match.element);
            scheduleOverlaySync();
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;
          }

          case "RESET_PAGE":
            patchEngine.resetPage();
            scheduleOverlaySync();
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "TOGGLE_COMPARE":
            patchEngine.setCompareOriginalMode(msg.showOriginal);
            scheduleOverlaySync();
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          case "CHANGE_REPORT_STEP": {
            const run = async (): Promise<ExtensionResponse> => {
              if (msg.step === "end") {
                reportCapture.end();
                return { ok: true };
              }
              if (msg.step === "original") return { ok: true, data: await reportCapture.showOriginal() };
              finishInlineTextEdit();
              if (patchEngine.hasPendingPreview()) {
                return {
                  ok: false,
                  error: { code: "VALIDATION_ERROR", message: "Apply or reject the AI preview first, then make the report." },
                };
              }
              const started = await reportCapture.start();
              return started
                ? { ok: true, data: started }
                : {
                    ok: false,
                    error: {
                      code: "VALIDATION_ERROR",
                      message: "The page is the same as the original, so there is nothing to report.",
                    },
                  };
            };
            run()
              .then(sendResponse)
              .catch((err) => {
                reportCapture.end();
                sendResponse({ ok: false, error: createActionableError("DISCONNECTED_COMPONENT", String(err)) });
              });
            return true;
          }

          case "CLOSE_PANEL":
            setPageDock(null);
            sendResponse({ ok: true });
            return false;

          case "SET_PANEL_DOCK":
            setPageDock(msg.dock);
            sendResponse({ ok: true });
            return false;

          case "SET_BREAKPOINT": {
            // The background script has already resized the viewport, so measure what is really there
            const issues = patchEngine.responsiveEngine.auditResponsiveIssues(document);
            scheduleOverlaySync();
            sendResponse({
              ok: true,
              data: {
                breakpoint: msg.breakpoint,
                breakpointsDetected: patchEngine.responsiveEngine.detectExistingBreakpoints(document),
                issues,
                rules: patchEngine.responsiveEngine.getRules(),
              },
            });
            return false;
          }

          case "EXTRACT_DESIGN_SYSTEM": {
            const profile = designSystemEngine.extract(document, { forceRefresh: true });
            sendResponse({ ok: true, data: profile });
            return false;
          }

          case "COLLECT_AI_CONTEXT": {
            const t0 = performance.now();
            const ctx = contextEngine.collect({
              doc: document,
              registry,
              scope: msg.scope,
              selectedElement,
              selectedElements: multiSelectedElements,
              recentTransactions: patchEngine.history.getTransactions(),
            });
            diagnostics.recordMetric("lastContextBuildMs", performance.now() - t0);
            sendResponse({ ok: true, data: ctx });
            return false;
          }

          case "GET_CAPABILITY_REPORT":
            sendResponse({ ok: true, data: generateCapabilityReport(document) });
            return false;

          case "GET_DIAGNOSTICS": {
            const txs = patchEngine.history.getTransactions();
            const failed = txs.reduce(
              (acc, t) => acc + t.operations.filter((o) => o.status === "failed").length,
              0,
            );
            const report = diagnostics.buildReport({
              extensionVersion: chrome.runtime.getManifest().version,
              activeTabStatus: "ready",
              contentScriptStatus: "connected",
              backendStatus: "unconfigured",
              aiProviderStatus: { provider: "local-deterministic", model: "built-in", ready: true },
              mcpStatus: "disconnected",
              localBridgeStatus: "disconnected",
              activeObservers: enabled ? 1 : 0,
              appliedPatches: txs.length,
              failedOperations: failed,
            });
            sendResponse({ ok: true, data: report });
            return false;
          }

          case "GET_PICTURE_FILE":
            getPictureFile()
              .then((data) => sendResponse({ ok: true, data }))
              .catch((err) =>
                sendResponse({
                  ok: false,
                  error: createActionableError("VALIDATION_ERROR", err instanceof Error ? err.message : String(err)),
                }),
              );
            return true;

          case "EXPORT_CHANGES": {
            const artifact = exportChanges({
              format: msg.format as ExportFormat,
              pageUrl: document.location.href,
              elementHtml: selectedElement?.outerHTML ?? document.body?.innerHTML.slice(0, 4000),
              transactions: patchEngine.history.getTransactions(),
              responsiveCss: patchEngine.responsiveEngine.generateCss(),
              designSystem: designSystemEngine.extract(document),
            });
            sendResponse({ ok: true, data: artifact });
            return false;
          }

          case "LOCK_ELEMENT":
            if (msg.locked) lockedIds.add(msg.editorId);
            else lockedIds.delete(msg.editorId);
            sendResponse({ ok: true, data: { editorId: msg.editorId, locked: msg.locked } });
            return false;

          case "RENAME_LAYER":
            customLabels.set(msg.editorId, msg.label.trim());
            sendResponse({ ok: true, data: getEditorStatePayload() });
            return false;

          default:
            sendResponse({ ok: false, error: createActionableError("VALIDATION_ERROR", "Unsupported message type") });
            return false;
        }
      } catch (err) {
        diagnostics.record("error", "content-script", err instanceof Error ? err.message : String(err));
        sendResponse({
          ok: false,
          error: createActionableError("VALIDATION_ERROR", err instanceof Error ? err.message : String(err)),
        });
        return false;
      }
    });
  },
});
