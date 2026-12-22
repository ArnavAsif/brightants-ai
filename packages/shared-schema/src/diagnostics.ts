import { z } from "zod";

export const DiagnosticsErrorCodeSchema = z.enum([
  "MISSING_PERMISSIONS",
  "RESTRICTED_WEBSITE",
  "DISCONNECTED_COMPONENT",
  "INVALID_AI_CONFIG",
  "AI_RATE_LIMIT",
  "NETWORK_FAILURE",
  "TARGET_RESOLUTION_FAILED",
  "FRAMEWORK_CONFLICT",
  "UNSUPPORTED_BROWSER_FEATURE",
  "STORAGE_FAILURE",
  "SOURCE_MAPPING_UNCERTAIN",
  "SECURITY_BLOCKED",
  "VALIDATION_ERROR",
]);
export type DiagnosticsErrorCode = z.infer<typeof DiagnosticsErrorCodeSchema>;

export const DiagnosticEventSchema = z.object({
  id: z.string(),
  timestamp: z.number(),
  level: z.enum(["info", "warn", "error"]),
  code: DiagnosticsErrorCodeSchema.optional(),
  source: z.enum([
    "content-script",
    "background",
    "side-panel",
    "patch-engine",
    "ai-engine",
    "backend",
    "local-bridge",
    "mcp-server",
  ]),
  message: z.string(),
  actionableHint: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type DiagnosticEvent = z.infer<typeof DiagnosticEventSchema>;

export const DiagnosticsReportSchema = z.object({
  extensionVersion: z.string(),
  generatedAt: z.number(),
  browserUserAgent: z.string(),
  activeTabStatus: z.enum(["ready", "restricted", "disconnected", "inactive"]),
  contentScriptStatus: z.enum(["connected", "disconnected", "recovering"]),
  backendStatus: z.enum(["connected", "disconnected", "unconfigured"]),
  aiProviderStatus: z.object({
    provider: z.string(),
    model: z.string(),
    ready: z.boolean(),
    lastError: z.string().optional(),
  }),
  mcpStatus: z.enum(["connected", "disconnected"]),
  localBridgeStatus: z.enum(["connected", "disconnected", "pairing-required"]),
  activeObservers: z.number().int().nonnegative(),
  appliedPatches: z.number().int().nonnegative(),
  failedOperations: z.number().int().nonnegative(),
  performanceMetrics: z.object({
    activationMs: z.number().optional(),
    lastInspectionMs: z.number().optional(),
    lastPatchMs: z.number().optional(),
    lastContextBuildMs: z.number().optional(),
    observerBatchesProcessed: z.number().int().nonnegative(),
    estimatedHeapMb: z.number().optional(),
  }),
  recentEvents: z.array(DiagnosticEventSchema),
  redacted: z.boolean().default(true),
});
export type DiagnosticsReport = z.infer<typeof DiagnosticsReportSchema>;
