import type {
  DesignSystemProfile,
  EditOperation,
  InsertPosition,
  OperationRecord,
  PatchTransaction,
} from "@webmorph/shared-schema";
import { sanitizeHtml, validateEditOperationSecurity } from "@webmorph/security-engine";
import {
  createElementFingerprint,
  ElementIdentityRegistry,
  resolveTargetReference,
} from "@webmorph/selector-engine";
import { StyleEngine } from "@webmorph/style-engine";
import { validateHtmlNesting } from "@webmorph/layout-engine";
import { ResponsiveEngine } from "@webmorph/responsive-engine";
import { AnimationEngine } from "@webmorph/animation-engine";
import { HistoryEngine } from "@webmorph/history-engine";
import { createId, firstFamily, googleFontUrl } from "@webmorph/utils";
import { nameElement } from "./change-report.js";
import { buildSafeIconSvg } from "./icons.js";
import { readPageLook } from "./page-look.js";
import { buildElementHtml, buildSectionHtml, resolveDesignTokens, type DesignTokens } from "./templates.js";
import { DynamicDomReconciler, type ConflictNotice } from "./reconciler.js";

export * from "./icons.js";
export * from "./templates.js";
export * from "./reconciler.js";
export * from "./change-report.js";

interface AppliedUndoHandle {
  undo: () => void;
  redo: () => void;
  operationId: string;
}

export interface PatchEngineOptions {
  doc: Document;
  registry?: ElementIdentityRegistry;
  styleEngine?: StyleEngine;
  responsiveEngine?: ResponsiveEngine;
  animationEngine?: AnimationEngine;
  historyEngine?: HistoryEngine;
  designSystemProvider?: () => DesignSystemProfile | null;
  onConflict?: (notice: ConflictNotice) => void;
  onRouteChange?: (nextUrl: string) => void;
  onBatchProcessed?: () => void;
}

/**
 * Updates visible text inside an element while preserving nested icons, spans,
 * badges, loading indicators, and event handlers.
 */
/** Fired on the document when a font from Google was refused by the page or could not be reached. */
export const FONT_FAILED_EVENT = "webmorph-font-failed";

/**
 * Loads the family from Google Fonts when the page does not have it.
 * shortcut: a page whose security policy refuses Google Fonts keeps its old look, and the panel says so; bundle the font files if that turns out to be common.
 */
function loadFont(doc: Document, properties: Record<string, string>): void {
  const family = properties["font-family"] ?? "";
  const url = googleFontUrl(family);
  if (!url || Array.from(doc.head.querySelectorAll("link")).some((link) => link.href === url)) return;
  const name = firstFamily(family);
  if (doc.fonts && Array.from(doc.fonts).some((face) => firstFamily(face.family) === name)) return;
  const link = doc.createElement("link");
  link.rel = "stylesheet";
  link.href = url;
  // Google does not need to know which page this is
  link.referrerPolicy = "no-referrer";
  link.dataset["webmorphUi"] = "true";
  const fail = () => {
    link.remove();
    doc.dispatchEvent(new CustomEvent(FONT_FAILED_EVENT, { detail: name }));
  };
  link.onerror = fail;
  link.onload = () => void doc.fonts.load(`16px "${name}"`).then((faces) => faces.length > 0 || fail(), fail);
  doc.head.append(link);
}

/**
 * Replaces one of an element's own pieces of text, counted without the blank ones, and keeps the spaces around it.
 * Returns what puts the old text back.
 */
function setTextPiece(el: Element, index: number, text: string): () => void {
  const pieces = Array.from(el.childNodes).filter((n) => n.nodeType === 3 && (n.textContent ?? "").trim());
  const piece = pieces[index];
  if (!piece) {
    const added = el.ownerDocument.createTextNode(text);
    el.append(added);
    return () => added.remove();
  }
  const previous = piece.textContent;
  const [, before = "", after = ""] = /^(\s*)[^]*?(\s*)$/.exec(piece.textContent ?? "") ?? [];
  piece.textContent = `${before}${text}${after}`;
  return () => void (piece.textContent = previous);
}

export function setTextPreservingNestedMarkup(el: Element, newText: string): { previousText: string } {
  const directTextNodes = Array.from(el.childNodes).filter(
    (n): n is Text => n.nodeType === 3 && (n.textContent ?? "").trim().length > 0,
  );
  if (directTextNodes.length > 0 && directTextNodes[0]) {
    const previousText = directTextNodes.map((n) => n.textContent ?? "").join(" ").trim();
    directTextNodes[0].textContent = newText;
    for (let i = 1; i < directTextNodes.length; i++) {
      directTextNodes[i]!.textContent = "";
    }
    return { previousText };
  }

  // If element contains nested markup (like <span>Label</span><svg/>), look for a leaf span/label child
  if (el.children.length > 0) {
    const textHolder = Array.from(el.children).find(
      (child) =>
        child.tagName.toLowerCase() !== "svg" &&
        child.children.length === 0 &&
        (child.textContent ?? "").trim().length > 0,
    );
    if (textHolder) {
      const previousText = textHolder.textContent ?? "";
      textHolder.textContent = newText;
      return { previousText };
    }
    const previousText = el.textContent ?? "";
    const textNode = el.ownerDocument.createTextNode(newText);
    el.insertBefore(textNode, el.firstChild);
    return { previousText };
  }

  const previousText = el.textContent ?? "";
  el.textContent = newText;
  return { previousText };
}

function insertNodeAtPosition(
  target: Element,
  node: Node,
  position: InsertPosition,
): { parent: Element; ok: boolean; error?: string } {
  const sectionRoot = target.closest("section, main, article, header, footer") ?? target;
  switch (position) {
    case "before": {
      if (!target.parentElement) return { parent: target, ok: false, error: "Target has no parent" };
      target.parentElement.insertBefore(node, target);
      return { parent: target.parentElement, ok: true };
    }
    case "after": {
      if (!target.parentElement) return { parent: target, ok: false, error: "Target has no parent" };
      target.parentElement.insertBefore(node, target.nextSibling);
      return { parent: target.parentElement, ok: true };
    }
    case "inside-start": {
      target.insertBefore(node, target.firstChild);
      return { parent: target, ok: true };
    }
    case "inside-end": {
      target.appendChild(node);
      return { parent: target, ok: true };
    }
    case "section-start": {
      sectionRoot.insertBefore(node, sectionRoot.firstChild);
      return { parent: sectionRoot, ok: true };
    }
    case "section-end": {
      sectionRoot.appendChild(node);
      return { parent: sectionRoot, ok: true };
    }
  }
}

/**
 * Nothing can go into an image or a field, and nothing but drawing into an SVG: the new element comes after it then.
 * Next to a word in a button, a link or a heading means next to that button, link or heading.
 */
function placeFor(el: Element, wanted: InsertPosition): { anchor: Element; position: InsertPosition } {
  const drawing = el.closest("svg");
  const isClosed = drawing || /^(img|input|textarea|select|video|audio|iframe|canvas|br|hr|picture)$/i.test(el.tagName);
  const position = isClosed && wanted.startsWith("inside") ? "after" : wanted;
  let anchor = drawing ?? el;
  while (position === "before" || position === "after") {
    const whole = anchor.parentElement?.closest("a, button, p, h1, h2, h3, h4, h5, h6, label, summary");
    // A link around a whole card is a place of its own, not a line of text
    if (!whole || whole.querySelector("p, h1, h2, h3, h4, h5, h6, div")) break;
    anchor = whole;
  }
  return { anchor, position };
}

const parentOf = (anchor: Element, position: InsertPosition): Element =>
  position === "before" || position === "after" ? (anchor.parentElement ?? anchor) : anchor;

export class PatchEngine {
  readonly doc: Document;
  readonly registry: ElementIdentityRegistry;
  readonly styleEngine: StyleEngine;
  readonly responsiveEngine: ResponsiveEngine;
  readonly animationEngine: AnimationEngine;
  readonly history: HistoryEngine;
  readonly reconciler: DynamicDomReconciler;

  private selectedElement: Element | null = null;
  private selectedSection: Element | null = null;
  private designSystemProvider?: () => DesignSystemProfile | null;
  private previewState: { transaction: PatchTransaction; undo: () => void; redo: () => void } | null = null;
  private compareOriginalActive = false;
  private compareReapplyCount = 0;

  constructor(options: PatchEngineOptions) {
    this.doc = options.doc;
    this.registry = options.registry ?? new ElementIdentityRegistry();
    this.styleEngine = options.styleEngine ?? new StyleEngine();
    this.responsiveEngine = options.responsiveEngine ?? new ResponsiveEngine();
    this.animationEngine = options.animationEngine ?? new AnimationEngine();
    this.history = options.historyEngine ?? new HistoryEngine();
    this.designSystemProvider = options.designSystemProvider;
    this.reconciler = new DynamicDomReconciler({
      doc: this.doc,
      registry: this.registry,
      onConflict: options.onConflict,
      onRouteChange: options.onRouteChange,
      onBatchProcessed: options.onBatchProcessed,
    });
  }

  startReconciliation(): void {
    this.reconciler.start();
  }

  setSelection(el: Element | null): void {
    this.selectedElement = el;
    this.selectedSection = el?.closest("section, main, article, header, footer, aside") ?? el;
  }

  getSelectedElement(): Element | null {
    return this.selectedElement;
  }

  executeTransaction(
    operations: EditOperation[],
    options: {
      label: string;
      source: PatchTransaction["source"];
      aiPrompt?: string;
      previewOnly?: boolean;
      atomic?: boolean;
    },
  ): PatchTransaction {
    // If comparing original, restore modified state first
    if (this.compareOriginalActive) {
      this.setCompareOriginalMode(false);
    }

    const transactionId = createId("tx");
    const records: OperationRecord[] = [];
    const appliedHandles: AppliedUndoHandle[] = [];
    const atomic = options.atomic !== false;
    let hasFailure = false;

    this.reconciler.runInternalMutation(() => {
      for (const rawOp of operations) {
        const opId = createId("op");
        const sec = validateEditOperationSecurity(rawOp);
        if (!sec.valid || !sec.sanitizedOperation) {
          hasFailure = true;
          records.push({
            operationId: opId,
            transactionId,
            target: rawOp.target,
            operation: rawOp,
            validationResult: { valid: false, errors: sec.errors, warnings: sec.warnings },
            timestamp: Date.now(),
            status: "failed",
            error: sec.errors.join("; "),
          });
          if (atomic) break;
          continue;
        }

        const op = sec.sanitizedOperation;
        const resolved = resolveTargetReference(this.doc, op.target, {
          selectedElement: this.selectedElement,
          selectedSection: this.selectedSection,
          registry: this.registry,
        });

        if (!resolved.element || !resolved.result.found) {
          hasFailure = true;
          records.push({
            operationId: opId,
            transactionId,
            target: op.target,
            targetConfidence: resolved.result.confidence,
            operation: op,
            validationResult: { valid: false, errors: [resolved.result.reason ?? "Target not found"], warnings: sec.warnings },
            timestamp: Date.now(),
            status: "failed",
            error: resolved.result.reason ?? "Target element could not be resolved",
          });
          if (atomic) break;
          continue;
        }

        try {
          const targetName = nameElement(resolved.element);
          const applied = this.applySingleOperation(opId, resolved.element, op);
          if (!applied.ok || !applied.handle) {
            hasFailure = true;
            records.push({
              operationId: opId,
              transactionId,
              target: op.target,
              resolvedSelector: resolved.result.matchedSelector,
              resolvedEditorId: resolved.result.matchedEditorId,
              targetConfidence: resolved.result.confidence,
              operation: op,
              validationResult: { valid: false, errors: [applied.error ?? "Operation failed"], warnings: sec.warnings },
              timestamp: Date.now(),
              status: "failed",
              error: applied.error ?? "Operation failed",
            });
            if (atomic) break;
            continue;
          }

          appliedHandles.push(applied.handle);
          records.push({
            operationId: opId,
            transactionId,
            target: op.target,
            resolvedSelector: resolved.result.matchedSelector,
            resolvedEditorId: resolved.result.matchedEditorId,
            targetName,
            targetConfidence: resolved.result.confidence,
            operation: op,
            originalState: applied.originalState,
            proposedState: applied.proposedState,
            validationResult: { valid: true, errors: [], warnings: sec.warnings },
            timestamp: Date.now(),
            status: "applied",
          });
        } catch (err) {
          hasFailure = true;
          records.push({
            operationId: opId,
            transactionId,
            target: op.target,
            operation: op,
            validationResult: { valid: false, errors: [String(err)], warnings: sec.warnings },
            timestamp: Date.now(),
            status: "failed",
            error: err instanceof Error ? err.message : String(err),
          });
          if (atomic) break;
        }
      }

      // Atomic rollback if any operation failed
      if (hasFailure && atomic && appliedHandles.length > 0) {
        for (let i = appliedHandles.length - 1; i >= 0; i--) {
          appliedHandles[i]?.undo();
          this.reconciler.unregisterBinding(appliedHandles[i]!.operationId);
        }
        for (const rec of records) {
          if (rec.status === "applied") rec.status = "rolled-back";
        }
      }
    });

    const tx: PatchTransaction = {
      transactionId,
      source: options.source,
      label: options.label,
      url: this.doc.location?.href ?? "",
      timestamp: Date.now(),
      operations: records,
      status: hasFailure ? (atomic ? "rolled-back" : "partial-failure") : "committed",
      aiPrompt: options.aiPrompt,
    };

    const undoAll = () => {
      this.reconciler.runInternalMutation(() => {
        for (let i = appliedHandles.length - 1; i >= 0; i--) {
          appliedHandles[i]?.undo();
          this.reconciler.unregisterBinding(appliedHandles[i]!.operationId);
        }
      });
    };

    const redoAll = () => {
      this.reconciler.runInternalMutation(() => {
        for (const handle of appliedHandles) {
          handle.redo();
        }
      });
    };

    if (tx.status === "committed" || (tx.status === "partial-failure" && appliedHandles.length > 0)) {
      if (options.previewOnly) {
        // A follow-up builds on what is on screen, so keep the earlier preview (still undoable)
        this.commitPreview();
        this.previewState = { transaction: tx, undo: undoAll, redo: redoAll };
      } else {
        this.history.push({ transaction: tx, undo: undoAll, redo: redoAll });
      }
    }

    return tx;
  }

  commitPreview(): PatchTransaction | null {
    if (!this.previewState) return null;
    const { transaction, undo, redo } = this.previewState;
    this.previewState = null;
    this.history.push({ transaction, undo, redo });
    return transaction;
  }

  rejectPreview(): boolean {
    if (!this.previewState) return false;
    this.previewState.undo();
    this.previewState = null;
    return true;
  }

  hasPendingPreview(): boolean {
    return this.previewState !== null;
  }

  setCompareOriginalMode(showOriginal: boolean): void {
    if (showOriginal === this.compareOriginalActive) return;
    if (showOriginal) {
      this.compareReapplyCount = this.history.undoAll();
      this.compareOriginalActive = true;
    } else {
      for (let i = 0; i < this.compareReapplyCount; i++) {
        this.history.redo();
      }
      this.compareReapplyCount = 0;
      this.compareOriginalActive = false;
    }
  }

  resetElement(el: Element): void {
    this.reconciler.runInternalMutation(() => {
      this.styleEngine.resetElement(el);
    });
  }

  resetPage(): number {
    this.rejectPreview();
    const count = this.history.undoAll();
    this.responsiveEngine.clear(this.doc);
    this.styleEngine.clearManagedStylesheet(this.doc);
    return count;
  }

  destroy(): void {
    this.rejectPreview();
    this.reconciler.stop();
    this.animationEngine.destroy(this.doc);
  }

  /** Shows a text while it is being typed, without saving it. Returns what takes it off again. */
  tryText(editorId: string, index: number, text: string): () => void {
    const el = this.registry.getById(editorId);
    if (!el) return () => {};
    const restore = setTextPiece(el, index, text);
    // It would put an earlier edit of this text back under the hands of the typist
    this.reconciler.suspended = true;
    return () => {
      restore();
      this.reconciler.suspended = false;
    };
  }

  private tokensNear(el: Element): DesignTokens {
    return resolveDesignTokens(this.designSystemProvider?.(), readPageLook(el));
  }

  private applySingleOperation(
    operationId: string,
    el: Element,
    op: EditOperation,
  ): {
    ok: boolean;
    error?: string;
    originalState?: Record<string, unknown>;
    proposedState?: Record<string, unknown>;
    handle?: AppliedUndoHandle;
  } {
    const fingerprint = createElementFingerprint(el, this.registry);

    switch (op.type) {
      case "setText": {
        const prevHtml = el.innerHTML;
        const apply = (targetEl: Element) => {
          if (op.richHtml) {
            targetEl.innerHTML = sanitizeHtml(op.richHtml).html;
          } else if (op.textIndex !== undefined) {
            setTextPiece(targetEl, op.textIndex, op.text);
          } else if (op.preserveNestedMarkup) {
            setTextPreservingNestedMarkup(targetEl, op.text);
          } else {
            targetEl.textContent = op.text;
          }
        };
        apply(el);

        this.reconciler.registerBinding({
          operationId,
          fingerprint,
          keys: ["#text"],
          verifyIntact: (targetEl) => (targetEl.textContent ?? "").includes(op.text),
          reapply: apply,
        });

        return {
          ok: true,
          originalState: { innerHTML: prevHtml },
          proposedState: { text: op.text, richHtml: op.richHtml },
          handle: {
            operationId,
            undo: () => {
              el.innerHTML = prevHtml;
            },
            redo: () => apply(el),
          },
        };
      }

      case "setStyle": {
        loadFont(this.doc, op.properties);
        const res = this.styleEngine.applyStyles(el, op.properties, { important: op.important });
        if (res.errors.length > 0 && Object.keys(res.applied).length === 0) {
          return { ok: false, error: res.errors.join("; ") };
        }

        this.reconciler.registerBinding({
          operationId,
          fingerprint,
          keys: Object.keys(res.applied),
          verifyIntact: (targetEl, keys) => {
            if (!(targetEl instanceof HTMLElement || targetEl instanceof SVGElement)) return true;
            return keys.every(
              (k) => targetEl.style.getPropertyValue(k).trim() === res.applied[k]!.trim(),
            );
          },
          reapply: (targetEl, keys) => {
            const owned = Object.fromEntries(keys.map((k) => [k, res.applied[k]!]));
            this.styleEngine.applyStyles(targetEl, owned, { important: op.important });
          },
        });

        return {
          ok: true,
          originalState: { previous: res.previous },
          proposedState: { applied: res.applied },
          handle: {
            operationId,
            undo: () => this.styleEngine.restoreStyles(el, res.previous),
            redo: () => {
              this.styleEngine.applyStyles(el, res.applied, { important: op.important });
            },
          },
        };
      }

      case "removeStyle": {
        const { previous } = this.styleEngine.removeStyles(el, op.properties);
        return {
          ok: true,
          originalState: { previous },
          proposedState: { removed: op.properties },
          handle: {
            operationId,
            undo: () => this.styleEngine.restoreStyles(el, previous),
            redo: () => {
              this.styleEngine.removeStyles(el, op.properties);
            },
          },
        };
      }

      case "setAttribute": {
        const prev: Record<string, string | null> = {};
        for (const [k, v] of Object.entries(op.attributes)) {
          prev[k] = el.getAttribute(k);
          el.setAttribute(k, v);
        }
        return {
          ok: true,
          originalState: prev,
          proposedState: op.attributes,
          handle: {
            operationId,
            undo: () => {
              for (const [k, v] of Object.entries(prev)) {
                if (v === null) el.removeAttribute(k);
                else el.setAttribute(k, v);
              }
            },
            redo: () => {
              for (const [k, v] of Object.entries(op.attributes)) el.setAttribute(k, v);
            },
          },
        };
      }

      case "removeAttribute": {
        const prev: Record<string, string | null> = {};
        for (const k of op.attributes) {
          prev[k] = el.getAttribute(k);
          el.removeAttribute(k);
        }
        return {
          ok: true,
          originalState: prev,
          proposedState: { removed: op.attributes },
          handle: {
            operationId,
            undo: () => {
              for (const [k, v] of Object.entries(prev)) {
                if (v !== null) el.setAttribute(k, v);
              }
            },
            redo: () => {
              for (const k of op.attributes) el.removeAttribute(k);
            },
          },
        };
      }

      case "insertIcon": {
        const svgHtml = buildSafeIconSvg(op.icon, {
          size: op.size,
          color: op.color,
          strokeWidth: op.strokeWidth,
          ariaHidden: op.ariaHidden,
        });
        const tpl = this.doc.createElement("template");
        tpl.innerHTML = svgHtml;
        const svgEl = tpl.content.firstElementChild;
        if (!svgEl) return { ok: false, error: "Failed to build SVG icon element" };

        const placed = insertNodeAtPosition(el, svgEl, op.position);
        if (!placed.ok) return { ok: false, error: placed.error };

        return {
          ok: true,
          proposedState: { icon: op.icon, position: op.position, editorId: this.registry.getOrAssignId(svgEl) },
          handle: {
            operationId,
            undo: () => svgEl.remove(),
            redo: () => {
              insertNodeAtPosition(el, svgEl, op.position);
            },
          },
        };
      }

      case "insertElement": {
        const { anchor, position } = placeFor(el, op.position);
        let createdEl: Element | null;
        let attachBehavior: "accordion" | "tabs" | undefined;

        if (op.html) {
          const tpl = this.doc.createElement("template");
          tpl.innerHTML = sanitizeHtml(op.html).html;
          createdEl = tpl.content.firstElementChild;
        } else if (op.elementType) {
          const built = buildElementHtml(op.elementType, op.text, this.tokensNear(parentOf(anchor, position)));
          attachBehavior = built.attachBehavior;
          const tpl = this.doc.createElement("template");
          tpl.innerHTML = sanitizeHtml(built.html).html;
          createdEl = tpl.content.firstElementChild;
        } else {
          const tag = (op.tagName ?? "div").toLowerCase();
          createdEl = this.doc.createElement(tag);
          if (op.text) createdEl.textContent = op.text;
        }

        if (!createdEl) return { ok: false, error: "Unable to create element from specification" };

        const nesting = validateHtmlNesting(parentOf(anchor, position).tagName, createdEl.tagName);
        if (!nesting.valid) return { ok: false, error: nesting.reason };

        for (const [k, v] of Object.entries(op.attributes)) {
          createdEl.setAttribute(k, v);
        }
        if (Object.keys(op.styles).length > 0) {
          this.styleEngine.applyStyles(createdEl, op.styles);
        }
        if (op.editorId) {
          this.registry.registerExplicitId(createdEl, op.editorId);
        }

        const placed = insertNodeAtPosition(anchor, createdEl, position);
        if (!placed.ok) return { ok: false, error: placed.error };

        let behaviorCleanup: (() => void) | null = null;
        if (attachBehavior) {
          behaviorCleanup = this.animationEngine.attachBundledBehavior(createdEl, attachBehavior);
        }

        const insertedNode = createdEl;
        return {
          ok: true,
          proposedState: {
            tagName: insertedNode.tagName.toLowerCase(),
            position: op.position,
            editorId: this.registry.getOrAssignId(insertedNode),
          },
          handle: {
            operationId,
            undo: () => {
              behaviorCleanup?.();
              insertedNode.remove();
            },
            redo: () => {
              insertNodeAtPosition(anchor, insertedNode, position);
              if (attachBehavior) {
                behaviorCleanup = this.animationEngine.attachBundledBehavior(insertedNode, attachBehavior);
              }
            },
          },
        };
      }

      case "insertSection": {
        // Next to a card or a small part still means next to the whole section it is in
        let section = el;
        while (op.target === "selected-section" && (op.position === "before" || op.position === "after")) {
          const around = section.parentElement?.closest("section, header, footer");
          if (!around) break;
          section = around;
        }
        const { anchor, position } = placeFor(section, op.position);
        const built = op.html
          ? { html: sanitizeHtml(op.html).html, attachBehavior: undefined, requiresBackend: op.isVisualMockup }
          : buildSectionHtml(
              op.sectionType,
              {
                title: op.title,
                subtitle: op.subtitle,
                isVisualMockup: op.isVisualMockup,
                backendNote: op.backendNote,
              },
              op.matchDesignSystem ? this.tokensNear(anchor) : undefined,
            );

        const tpl = this.doc.createElement("template");
        tpl.innerHTML = built.html;
        const sectionEl = tpl.content.firstElementChild;
        if (!sectionEl) return { ok: false, error: "Failed to build section element" };

        const placed = insertNodeAtPosition(anchor, sectionEl, position);
        if (!placed.ok) return { ok: false, error: placed.error };

        let behaviorCleanup: (() => void) | null = null;
        if (built.attachBehavior) {
          behaviorCleanup = this.animationEngine.attachBundledBehavior(sectionEl, built.attachBehavior);
        }

        return {
          ok: true,
          proposedState: {
            sectionType: op.sectionType,
            requiresBackend: built.requiresBackend,
            editorId: this.registry.getOrAssignId(sectionEl),
          },
          handle: {
            operationId,
            undo: () => {
              behaviorCleanup?.();
              sectionEl.remove();
            },
            redo: () => {
              insertNodeAtPosition(anchor, sectionEl, position);
              if (built.attachBehavior) {
                behaviorCleanup = this.animationEngine.attachBundledBehavior(sectionEl, built.attachBehavior);
              }
            },
          },
        };
      }

      case "replaceImage": {
        const img =
          el.tagName.toLowerCase() === "img"
            ? (el as HTMLImageElement)
            : op.asBackground
              ? null
              : el.querySelector("img");
        if (!img) {
          if (!(el instanceof HTMLElement)) return { ok: false, error: "Target cannot show an image" };
          const hadImage = /url\(/.test(this.doc.defaultView?.getComputedStyle(el).backgroundImage ?? "");
          const prevStyle = el.getAttribute("style");
          const applyBg = () => {
            el.style.setProperty("background-image", `url("${op.src}")`, "important");
            if (op.objectFit || !hadImage) {
              el.style.backgroundSize = op.objectFit === "contain" ? "contain" : "cover";
              el.style.backgroundPosition = "center";
              el.style.backgroundRepeat = "no-repeat";
            }
          };
          applyBg();
          return {
            ok: true,
            originalState: { style: prevStyle },
            proposedState: { src: op.src, background: true },
            handle: {
              operationId,
              undo: () => {
                if (prevStyle === null) el.removeAttribute("style");
                else el.setAttribute("style", prevStyle);
              },
              redo: applyBg,
            },
          };
        }
        // <source> elements win over the <img> src, so they have to step aside
        const sources = Array.from(img.closest("picture")?.querySelectorAll("source") ?? []).map((node) => ({
          node,
          srcset: node.getAttribute("srcset"),
        }));
        const prevSrc = img.getAttribute("src");
        const prevSrcset = img.getAttribute("srcset");
        const prevAlt = img.getAttribute("alt");
        const prevFit = img.style.objectFit;

        const applyImg = () => {
          for (const { node } of sources) node.removeAttribute("srcset");
          img.removeAttribute("srcset");
          img.setAttribute("src", op.src);
          if (op.alt !== undefined) img.setAttribute("alt", op.alt);
          if (op.objectFit) img.style.objectFit = op.objectFit;
        };
        applyImg();

        return {
          ok: true,
          originalState: { src: prevSrc, srcset: prevSrcset, alt: prevAlt, objectFit: prevFit },
          proposedState: { src: op.src, alt: op.alt, objectFit: op.objectFit },
          handle: {
            operationId,
            undo: () => {
              if (prevSrc !== null) img.setAttribute("src", prevSrc);
              else img.removeAttribute("src");
              if (prevSrcset !== null) img.setAttribute("srcset", prevSrcset);
              for (const { node, srcset } of sources) if (srcset !== null) node.setAttribute("srcset", srcset);
              if (prevAlt !== null) img.setAttribute("alt", prevAlt);
              else img.removeAttribute("alt");
              img.style.objectFit = prevFit;
            },
            redo: applyImg,
          },
        };
      }

      case "moveElement": {
        const destMatch = resolveTargetReference(this.doc, op.destination, {
          selectedElement: this.selectedElement,
          selectedSection: this.selectedSection,
          registry: this.registry,
        });
        if (!destMatch.element) return { ok: false, error: "Move destination could not be resolved" };
        if (el === destMatch.element || el.contains(destMatch.element)) {
          return { ok: false, error: "Cannot move an element inside itself" };
        }
        const origParent = el.parentElement;
        const origNextSibling = el.nextSibling;
        if (!origParent) return { ok: false, error: "Element has no parent to move from" };

        const placed = insertNodeAtPosition(destMatch.element, el, op.position);
        if (!placed.ok) return { ok: false, error: placed.error };

        const destinationEl = destMatch.element;
        return {
          ok: true,
          proposedState: { destination: destMatch.result.matchedSelector, position: op.position },
          handle: {
            operationId,
            undo: () => {
              origParent.insertBefore(el, origNextSibling);
            },
            redo: () => {
              insertNodeAtPosition(destinationEl, el, op.position);
            },
          },
        };
      }

      case "duplicateElement": {
        if (!el.parentElement) return { ok: false, error: "Cannot duplicate root element without parent" };
        const clone = el.cloneNode(true) as Element;
        if (clone.id) clone.id = `${clone.id}-copy`;
        if (op.newEditorId) this.registry.registerExplicitId(clone, op.newEditorId);

        insertNodeAtPosition(el, clone, op.position);
        return {
          ok: true,
          proposedState: { duplicated: true, position: op.position, editorId: this.registry.getOrAssignId(clone) },
          handle: {
            operationId,
            undo: () => clone.remove(),
            redo: () => {
              insertNodeAtPosition(el, clone, op.position);
            },
          },
        };
      }

      case "removeElement": {
        if (op.softHide && el instanceof HTMLElement) {
          const prevDisplay = el.style.display;
          el.style.display = "none";
          return {
            ok: true,
            originalState: { display: prevDisplay },
            proposedState: { display: "none" },
            handle: {
              operationId,
              undo: () => {
                el.style.display = prevDisplay;
              },
              redo: () => {
                el.style.display = "none";
              },
            },
          };
        }
        const origParent = el.parentElement;
        const origNext = el.nextSibling;
        if (!origParent) return { ok: false, error: "Cannot remove root element without parent" };
        el.remove();
        return {
          ok: true,
          proposedState: { removed: true },
          handle: {
            operationId,
            undo: () => origParent.insertBefore(el, origNext),
            redo: () => el.remove(),
          },
        };
      }

      case "addResponsiveRule": {
        loadFont(this.doc, op.properties);
        const res = this.responsiveEngine.addRule(this.doc, {
          selector: fingerprint.cssSelector,
          breakpoint: op.breakpoint,
          mediaQuery: op.mediaQuery,
          containerQuery: op.containerQuery,
          properties: op.properties,
        });
        if (res.errors.length > 0 || !res.entry) {
          return { ok: false, error: res.errors.join("; ") };
        }
        const ruleId = res.entry.id;
        return {
          ok: true,
          proposedState: { ruleId, breakpoint: op.breakpoint, properties: op.properties },
          handle: {
            operationId,
            undo: () => {
              this.responsiveEngine.removeRule(this.doc, ruleId);
            },
            redo: () => {
              this.responsiveEngine.addRule(this.doc, {
                selector: fingerprint.cssSelector,
                breakpoint: op.breakpoint,
                mediaQuery: op.mediaQuery,
                containerQuery: op.containerQuery,
                properties: op.properties,
              });
            },
          },
        };
      }

      case "addAnimation": {
        let applied = this.animationEngine.applyAnimation(el, op);
        return {
          ok: true,
          proposedState: { preset: op.preset, cssSummary: applied.cssSummary },
          handle: {
            operationId,
            undo: () => applied.cleanup(),
            redo: () => {
              applied = this.animationEngine.applyAnimation(el, op);
            },
          },
        };
      }

      case "attachBundledBehavior": {
        let cleanup = this.animationEngine.attachBundledBehavior(el, op.behavior, op.options);
        return {
          ok: true,
          proposedState: { behavior: op.behavior, options: op.options },
          handle: {
            operationId,
            undo: () => cleanup(),
            redo: () => {
              cleanup = this.animationEngine.attachBundledBehavior(el, op.behavior, op.options);
            },
          },
        };
      }
    }
  }
}
