import type {
  DiagnosticEvent,
  DiagnosticsErrorCode,
  DiagnosticsReport,
} from "@webmorph/shared-schema";
import { redactSensitiveText } from "@webmorph/security-engine";
import { createId } from "@webmorph/utils";

export const ERROR_ACTION_HINTS: Record<DiagnosticsErrorCode, string> = {
  MISSING_PERMISSIONS: "Grant optional host or debugger permissions from the extension prompt and retry.",
  RESTRICTED_WEBSITE:
    "Chrome restricts extensions on chrome://, chrome-extension://, and Chrome Web Store pages. Open a standard http(s) website.",
  DISCONNECTED_COMPONENT:
    "Reload the webpage or reopen the BrightAnts AI Side Panel to re-establish the content script connection.",
  INVALID_AI_CONFIG:
    "Verify the configured AI provider, model name, and backend gateway URL in Settings.",
  AI_RATE_LIMIT: "The configured AI provider rate-limited this request. Wait briefly or switch models.",
  NETWORK_FAILURE: "Check network connectivity and ensure the BrightAnts AI gateway is reachable.",
  TARGET_RESOLUTION_FAILED:
    "The target element changed or could not be matched with high confidence. Re-select it manually.",
  FRAMEWORK_CONFLICT:
    "The website's frontend framework overwrote this element repeatedly. Conflicting patch was paused safely.",
  UNSUPPORTED_BROWSER_FEATURE:
    "This element lives inside a closed Shadow DOM, cross-origin iframe, or Canvas/WebGL context restricted by Chrome.",
  STORAGE_FAILURE: "IndexedDB or Chrome Storage quota may be full. Export and prune old projects.",
  SOURCE_MAPPING_UNCERTAIN:
    "Multiple candidate source files matched. Choose the exact component file before generating a patch.",
  SECURITY_BLOCKED:
    "A potentially unsafe HTML, SVG, CSS, URL, or file path operation was blocked by the security engine.",
  VALIDATION_ERROR: "Operation payload did not match the BrightAnts AI versioned schema.",
};

export interface DiagnosticsStateSnapshot {
  extensionVersion: string;
  activeTabStatus: DiagnosticsReport["activeTabStatus"];
  contentScriptStatus: DiagnosticsReport["contentScriptStatus"];
  backendStatus: DiagnosticsReport["backendStatus"];
  aiProviderStatus: DiagnosticsReport["aiProviderStatus"];
  mcpStatus: DiagnosticsReport["mcpStatus"];
  localBridgeStatus: DiagnosticsReport["localBridgeStatus"];
  activeObservers: number;
  appliedPatches: number;
  failedOperations: number;
}

export class DiagnosticsCollector {
  private events: DiagnosticEvent[] = [];
  private maxEvents: number;
  private perf: DiagnosticsReport["performanceMetrics"] = {
    observerBatchesProcessed: 0,
  };

  constructor(maxEvents = 200) {
    this.maxEvents = maxEvents;
  }

  record(
    level: DiagnosticEvent["level"],
    source: DiagnosticEvent["source"],
    message: string,
    code?: DiagnosticsErrorCode,
    metadata?: Record<string, unknown>,
  ): DiagnosticEvent {
    const event: DiagnosticEvent = {
      id: createId("diag"),
      timestamp: Date.now(),
      level,
      source,
      code,
      message,
      actionableHint: code ? ERROR_ACTION_HINTS[code] : undefined,
      metadata,
    };
    this.events.push(event);
    if (this.events.length > this.maxEvents) {
      this.events.splice(0, this.events.length - this.maxEvents);
    }
    return event;
  }

  recordMetric(
    key: Exclude<keyof DiagnosticsReport["performanceMetrics"], "observerBatchesProcessed">,
    value: number,
  ): void {
    this.perf[key] = Number(value.toFixed(2));
  }

  incrementObserverBatches(count = 1): void {
    this.perf.observerBatchesProcessed += count;
  }

  getEvents(): DiagnosticEvent[] {
    return [...this.events];
  }

  clear(): void {
    this.events = [];
  }

  buildReport(state: DiagnosticsStateSnapshot, redactPrivate = true): DiagnosticsReport {
    const ua = typeof navigator !== "undefined" ? navigator.userAgent : "node";
    const events = this.events.map((ev) => {
      if (!redactPrivate) return ev;
      return {
        ...ev,
        message: redactSensitiveText(ev.message),
        metadata: ev.metadata
          ? JSON.parse(redactSensitiveText(JSON.stringify(ev.metadata)))
          : undefined,
      };
    });

    const perfMemory =
      typeof performance !== "undefined" &&
      "memory" in performance &&
      typeof (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory
        ?.usedJSHeapSize === "number"
        ? Number(
            (
              ((performance as unknown as { memory: { usedJSHeapSize: number } }).memory
                .usedJSHeapSize ?? 0) /
              (1024 * 1024)
            ).toFixed(2),
          )
        : this.perf.estimatedHeapMb;

    return {
      ...state,
      generatedAt: Date.now(),
      browserUserAgent: ua,
      performanceMetrics: {
        ...this.perf,
        estimatedHeapMb: perfMemory,
      },
      recentEvents: events,
      redacted: redactPrivate,
    };
  }
}

export function createActionableError(code: DiagnosticsErrorCode, detail?: string) {
  return {
    code,
    message: detail ? `${detail}` : ERROR_ACTION_HINTS[code],
    actionableHint: ERROR_ACTION_HINTS[code],
  };
}
