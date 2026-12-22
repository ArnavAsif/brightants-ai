import type {
  ContextScope,
  DesignSystemProfile,
  ElementInspection,
  PatchTransaction,
  PrivacySettings,
} from "@webmorph/shared-schema";
import {
  detectPromptInjectionSignals,
  fenceUntrustedContent,
  isSensitiveInputElement,
  redactSensitiveText,
} from "@webmorph/security-engine";
import { detectFrameworks, inspectElement } from "@webmorph/dom-engine";
import { ElementIdentityRegistry, isExtensionElement } from "@webmorph/selector-engine";
import { DesignSystemEngine } from "@webmorph/design-system-engine";

export interface CollectedAIContext {
  scope: ContextScope;
  url: string;
  viewport: { width: number; height: number };
  selectedElement?: ElementInspection;
  selectedElements?: ElementInspection[];
  sanitizedHtmlFenced: string;
  siblingSummary: Array<{ tag: string; selector: string; textPreview: string }>;
  designSystem: DesignSystemProfile;
  frameworks: Array<{ name: string; confidence: number }>;
  recentHistorySummaries: string[];
  estimatedTokens: number;
  tokenBudget: number;
  truncated: boolean;
  promptInjectionSignals: string[];
  redactionsApplied: boolean;
}

export function estimateTokenCount(text: string): number {
  return Math.ceil(text.length / 4);
}

function serializeRedactedSubtree(
  el: Element,
  privacy: PrivacySettings,
  maxChars: number,
): { html: string; truncated: boolean; redacted: boolean } {
  const clone = el.cloneNode(true) as Element;
  let redacted = false;

  // Remove extension UI nodes and scripts/styles
  for (const node of Array.from(clone.querySelectorAll('[data-webmorph-ui="true"], script, style, noscript'))) {
    node.remove();
  }

  // Redact sensitive inputs & form values
  for (const input of Array.from(clone.querySelectorAll("input, textarea, select"))) {
    const htmlInput = input as HTMLInputElement;
    if (
      isSensitiveInputElement({
        tagName: htmlInput.tagName,
        type: htmlInput.type,
        name: htmlInput.name,
        id: htmlInput.id,
        autocomplete: htmlInput.getAttribute("autocomplete") ?? undefined,
      })
    ) {
      htmlInput.setAttribute("value", "[REDACTED]");
      htmlInput.textContent = "";
      redacted = true;
    } else if (htmlInput.value) {
      htmlInput.setAttribute("value", "[USER_INPUT_REDACTED]");
      redacted = true;
    }
  }

  // Strip HTML comments (common vector for prompt injection)
  const walker = el.ownerDocument.createTreeWalker(clone, 128 /* NodeFilter.SHOW_COMMENT */);
  const comments: Node[] = [];
  let c = walker.nextNode();
  while (c) {
    comments.push(c);
    c = walker.nextNode();
  }
  for (const comment of comments) comment.parentNode?.removeChild(comment);

  let html = clone.outerHTML.replace(/\s{2,}/g, " ").trim();
  const afterRedact = redactSensitiveText(html, {
    redactEmailsAndPhones: privacy.redactEmailsAndPhones,
  });
  if (afterRedact !== html) redacted = true;
  html = afterRedact;

  let truncated = false;
  if (html.length > maxChars) {
    html = `${html.slice(0, maxChars)}…<!-- truncated for token budget -->`;
    truncated = true;
  }

  return { html, truncated, redacted };
}

export class ContextEngine {
  private designSystemEngine = new DesignSystemEngine();

  collect(options: {
    doc: Document;
    registry: ElementIdentityRegistry;
    scope: ContextScope;
    selectedElement?: Element | null;
    selectedElements?: Element[];
    recentTransactions?: PatchTransaction[];
    privacy?: Partial<PrivacySettings>;
  }): CollectedAIContext {
    const privacy: PrivacySettings = {
      localOnlyMode: false,
      allowAiContextSharing: true,
      allowScreenshotSharing: false,
      redactEmailsAndPhones: true,
      maxContextTokens: 4000,
      ...options.privacy,
    };

    const { doc, registry, scope } = options;
    const win = doc.defaultView;
    const viewport = {
      width: win?.innerWidth ?? 1280,
      height: win?.innerHeight ?? 720,
    };

    const designSystem = this.designSystemEngine.extract(doc);
    const frameworks = detectFrameworks(doc).map((f) => ({
      name: f.name,
      confidence: f.confidence,
    }));

    const selectedEl = options.selectedElement && !isExtensionElement(options.selectedElement)
      ? options.selectedElement
      : null;

    const selectedInspection = selectedEl ? inspectElement(selectedEl, registry) : undefined;
    const selectedInspections = options.selectedElements
      ?.filter((e) => !isExtensionElement(e))
      .slice(0, 8)
      .map((e) => inspectElement(e, registry));

    let scopeRoot: Element = doc.body ?? doc.documentElement;
    if (scope === "selected-element" && selectedEl) {
      scopeRoot = selectedEl;
    } else if (scope === "current-section" && selectedEl) {
      scopeRoot = selectedEl.closest("section, main, article, header, footer, aside") ?? selectedEl;
    }

    // Reserve roughly 55% of token budget for HTML snapshot
    const maxHtmlChars = Math.max(800, Math.floor(privacy.maxContextTokens * 4 * 0.55));
    const serialized = serializeRedactedSubtree(scopeRoot, privacy, maxHtmlChars);
    const injectionSignals = detectPromptInjectionSignals(serialized.html);
    const fencedHtml = fenceUntrustedContent(`DOM:${scope}`, serialized.html);

    const siblingSummary: CollectedAIContext["siblingSummary"] = [];
    if (selectedEl?.parentElement) {
      for (const sib of Array.from(selectedEl.parentElement.children).slice(0, 8)) {
        if (sib === selectedEl || isExtensionElement(sib)) continue;
        siblingSummary.push({
          tag: sib.tagName.toLowerCase(),
          selector: sib.id ? `#${sib.id}` : sib.tagName.toLowerCase(),
          textPreview: redactSensitiveText((sib.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60)),
        });
      }
    }

    const recentHistorySummaries = (options.recentTransactions ?? [])
      .slice(-6)
      .map((tx) => `${tx.label} (${tx.operations.length} op${tx.operations.length === 1 ? "" : "s"})`);

    const approxPayload = JSON.stringify({
      fencedHtml,
      selectedInspection: selectedInspection
        ? {
            selector: selectedInspection.selector,
            computedStyles: selectedInspection.computedStyles,
            layoutContext: selectedInspection.layoutContext,
          }
        : undefined,
      colors: designSystem.colors,
      typography: designSystem.typography.bodyFont,
      recentHistorySummaries,
    });

    return {
      scope,
      url: redactSensitiveText(doc.location?.href ?? ""),
      viewport,
      selectedElement: selectedInspection,
      selectedElements: selectedInspections,
      sanitizedHtmlFenced: fencedHtml,
      siblingSummary,
      designSystem,
      frameworks,
      recentHistorySummaries,
      estimatedTokens: estimateTokenCount(approxPayload),
      tokenBudget: privacy.maxContextTokens,
      truncated: serialized.truncated,
      promptInjectionSignals: injectionSignals,
      redactionsApplied: serialized.redacted,
    };
  }
}
