import { z } from "zod";
import { PatchTransactionSchema } from "./operations.js";
import { DesignSystemProfileSchema } from "./design-system.js";

export const PROJECT_FORMAT_VERSION = 1 as const;

export const PersistenceScopeSchema = z.enum(["session", "page", "domain"]);
export type PersistenceScope = z.infer<typeof PersistenceScopeSchema>;

export const FeedbackStatusSchema = z.enum([
  "pending",
  "in-progress",
  "approved",
  "rejected",
  "resolved",
]);
export type FeedbackStatus = z.infer<typeof FeedbackStatusSchema>;

export const FeedbackCommentSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  pageUrl: z.string(),
  revisionId: z.string().optional(),
  scope: z.enum(["element", "section", "page"]),
  targetSelector: z.string().optional(),
  targetEditorId: z.string().optional(),
  author: z.string(),
  body: z.string().min(1),
  status: FeedbackStatusSchema.default("pending"),
  screenshotDataUrl: z.string().optional(),
  annotations: z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        label: z.string(),
      }),
    )
    .default([]),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type FeedbackComment = z.infer<typeof FeedbackCommentSchema>;

export const RevisionRecordSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  pageId: z.string(),
  name: z.string().min(1),
  notes: z.string().default(""),
  status: FeedbackStatusSchema.default("pending"),
  transactions: z.array(PatchTransactionSchema).default([]),
  beforeScreenshotUrl: z.string().optional(),
  afterScreenshotUrl: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type RevisionRecord = z.infer<typeof RevisionRecordSchema>;

export const PageRecordSchema = z.object({
  id: z.string(),
  projectId: z.string(),
  url: z.string(),
  pathname: z.string(),
  title: z.string(),
  scope: PersistenceScopeSchema.default("page"),
  activeRevisionId: z.string().optional(),
  autoRestore: z.boolean().default(true),
  designSystem: DesignSystemProfileSchema.optional(),
  updatedAt: z.number(),
});

export type PageRecord = z.infer<typeof PageRecordSchema>;

export const ProjectRecordSchema = z.object({
  id: z.string(),
  name: z.string().min(1),
  origin: z.string(),
  baseUrl: z.string(),
  archived: z.boolean().default(false),
  localProjectPath: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number(),
});

export type ProjectRecord = z.infer<typeof ProjectRecordSchema>;

export const ProjectExportBundleSchema = z.object({
  formatVersion: z.number().int().positive(),
  exportedAt: z.number(),
  project: ProjectRecordSchema,
  pages: z.array(PageRecordSchema),
  revisions: z.array(RevisionRecordSchema),
  comments: z.array(FeedbackCommentSchema),
});

export type ProjectExportBundle = z.infer<typeof ProjectExportBundleSchema>;
