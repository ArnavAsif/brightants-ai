import { z } from "zod";
import { EditOperationSchema } from "./operations.js";

export const BridgePairingRequestSchema = z.object({
  clientName: z.string().min(1),
  origin: z.string().min(1),
});

export const BridgeProjectSchema = z.object({
  id: z.string(),
  name: z.string(),
  rootPath: z.string(),
  framework: z.string(),
  frameworkConfidence: z.number().min(0).max(1),
  packageManager: z.enum(["pnpm", "npm", "yarn", "bun", "unknown"]),
  hasGit: z.boolean(),
  hasUncommittedChanges: z.boolean(),
});
export type BridgeProject = z.infer<typeof BridgeProjectSchema>;

export const SourceMappingCandidateSchema = z.object({
  filePath: z.string(),
  relativePath: z.string(),
  line: z.number().int().positive().optional(),
  column: z.number().int().nonnegative().optional(),
  componentName: z.string().optional(),
  confidence: z.number().min(0).max(1),
  signals: z.array(z.string()),
  snippet: z.string().optional(),
});
export type SourceMappingCandidate = z.infer<typeof SourceMappingCandidateSchema>;

export const SourceFilePatchSchema = z.object({
  patchId: z.string(),
  projectId: z.string(),
  relativePath: z.string(),
  originalContentHash: z.string(),
  unifiedDiff: z.string(),
  proposedContent: z.string(),
  summary: z.string(),
  confidence: z.number().min(0).max(1),
  isInferred: z.boolean(),
  approved: z.boolean().default(false),
});
export type SourceFilePatch = z.infer<typeof SourceFilePatchSchema>;

export const ApplySourcePatchRequestSchema = z.object({
  projectId: z.string(),
  patchId: z.string(),
  explicitApprovalToken: z.string().min(1),
  preserveUncommittedChanges: z.boolean().default(true),
});
export type ApplySourcePatchRequest = z.infer<typeof ApplySourcePatchRequestSchema>;

export const BridgeValidationResultSchema = z.object({
  projectId: z.string(),
  commandsRun: z.array(
    z.object({
      command: z.string(),
      exitCode: z.number().int(),
      durationMs: z.number(),
      outputPreview: z.string(),
    }),
  ),
  passed: z.boolean(),
});
export type BridgeValidationResult = z.infer<typeof BridgeValidationResultSchema>;

export const BridgeChangeTransferSchema = z.object({
  projectId: z.string(),
  pageUrl: z.string(),
  operations: z.array(EditOperationSchema),
  exportedCode: z.string().optional(),
});
export type BridgeChangeTransfer = z.infer<typeof BridgeChangeTransferSchema>;
