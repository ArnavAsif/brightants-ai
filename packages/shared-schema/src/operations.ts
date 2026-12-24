import { z } from "zod";
import { ElementTargetRefSchema } from "./identity.js";

export const OPERATION_SCHEMA_VERSION = "1.0.0" as const;

export const InsertPositionSchema = z.enum([
  "before",
  "after",
  "inside-start",
  "inside-end",
  "section-start",
  "section-end",
]);
export type InsertPosition = z.infer<typeof InsertPositionSchema>;

export const BreakpointNameSchema = z.enum([
  "global",
  "desktop-1920",
  "desktop-1440",
  "laptop-1280",
  "tablet-1024",
  "tablet-768",
  "mobile-430",
  "mobile-390",
  "mobile-375",
  "custom",
]);
export type BreakpointName = z.infer<typeof BreakpointNameSchema>;

export const BundledBehaviorKindSchema = z.enum([
  "accordion",
  "tabs",
  "scroll-reveal",
  "stagger-reveal",
  "parallax",
  "sticky-header",
  "smooth-scroll",
  "modal-toggle",
  "dropdown-toggle",
]);
export type BundledBehaviorKind = z.infer<typeof BundledBehaviorKindSchema>;

export const SectionTypeSchema = z.enum([
  "hero",
  "features",
  "services",
  "about",
  "testimonials",
  "pricing",
  "faq",
  "cta",
  "product-showcase",
  "product-grid",
  "gallery",
  "team",
  "statistics",
  "newsletter",
  "contact",
  "header",
  "footer",
]);
export type SectionType = z.infer<typeof SectionTypeSchema>;

export const ElementTypeSchema = z.enum([
  "heading",
  "paragraph",
  "button",
  "link",
  "image",
  "icon",
  "badge",
  "divider",
  "spacer",
  "container",
  "flex-container",
  "grid-container",
  "card",
  "list",
  "video",
  "input",
  "textarea",
  "select",
  "checkbox",
  "radio",
  "accordion",
  "tabs",
]);
export type ElementType = z.infer<typeof ElementTypeSchema>;

const SetTextOpSchema = z.object({
  type: z.literal("setText"),
  target: ElementTargetRefSchema,
  text: z.string(),
  preserveNestedMarkup: z.boolean().default(true),
  /** Changes only this one of the element's own pieces of text, and nothing around it. */
  textIndex: z.number().int().nonnegative().optional(),
  richHtml: z.string().optional(),
});

const SetStyleOpSchema = z.object({
  type: z.literal("setStyle"),
  target: ElementTargetRefSchema,
  properties: z.record(z.string(), z.string()),
  important: z.boolean().default(false),
  reason: z.string().optional(),
});

const RemoveStyleOpSchema = z.object({
  type: z.literal("removeStyle"),
  target: ElementTargetRefSchema,
  properties: z.array(z.string().min(1)).min(1),
});

const SetAttributeOpSchema = z.object({
  type: z.literal("setAttribute"),
  target: ElementTargetRefSchema,
  attributes: z.record(z.string(), z.string()),
});

const RemoveAttributeOpSchema = z.object({
  type: z.literal("removeAttribute"),
  target: ElementTargetRefSchema,
  attributes: z.array(z.string().min(1)).min(1),
});

const InsertElementOpSchema = z.object({
  type: z.literal("insertElement"),
  target: ElementTargetRefSchema,
  position: InsertPositionSchema,
  elementType: ElementTypeSchema.optional(),
  tagName: z.string().min(1).optional(),
  text: z.string().optional(),
  html: z.string().optional(),
  attributes: z.record(z.string(), z.string()).default({}),
  styles: z.record(z.string(), z.string()).default({}),
  editorId: z.string().optional(),
});

const InsertIconOpSchema = z.object({
  type: z.literal("insertIcon"),
  target: ElementTargetRefSchema,
  position: InsertPositionSchema.default("inside-end"),
  icon: z.string().min(1),
  size: z.number().min(8).max(128).default(16),
  color: z.string().optional(),
  strokeWidth: z.number().min(1).max(4).default(2),
  ariaHidden: z.boolean().default(true),
});

const InsertSectionOpSchema = z.object({
  type: z.literal("insertSection"),
  target: ElementTargetRefSchema,
  position: InsertPositionSchema.default("after"),
  sectionType: SectionTypeSchema,
  title: z.string().optional(),
  subtitle: z.string().optional(),
  items: z.array(z.record(z.string(), z.unknown())).optional(),
  html: z.string().optional(),
  css: z.string().optional(),
  matchDesignSystem: z.boolean().default(true),
  isVisualMockup: z.boolean().default(false),
  backendNote: z.string().optional(),
});

const ReplaceImageOpSchema = z.object({
  type: z.literal("replaceImage"),
  target: ElementTargetRefSchema,
  src: z.string().min(1),
  alt: z.string().optional(),
  objectFit: z.enum(["cover", "contain", "fill", "none", "scale-down"]).optional(),
  /** Puts the picture behind the element, instead of into the first <img> inside it. */
  asBackground: z.boolean().optional(),
});

const MoveElementOpSchema = z.object({
  type: z.literal("moveElement"),
  target: ElementTargetRefSchema,
  destination: ElementTargetRefSchema,
  position: InsertPositionSchema,
});

const DuplicateElementOpSchema = z.object({
  type: z.literal("duplicateElement"),
  target: ElementTargetRefSchema,
  position: z.enum(["before", "after"]).default("after"),
  newEditorId: z.string().optional(),
});

const RemoveElementOpSchema = z.object({
  type: z.literal("removeElement"),
  target: ElementTargetRefSchema,
  softHide: z.boolean().default(false),
});

const AddResponsiveRuleOpSchema = z.object({
  type: z.literal("addResponsiveRule"),
  target: ElementTargetRefSchema,
  breakpoint: BreakpointNameSchema,
  mediaQuery: z.string().optional(),
  containerQuery: z.string().optional(),
  properties: z.record(z.string(), z.string()),
});

const AddAnimationOpSchema = z.object({
  type: z.literal("addAnimation"),
  target: ElementTargetRefSchema,
  preset: z.enum([
    "fade-in",
    "slide-up",
    "slide-down",
    "slide-left",
    "slide-right",
    "scale-in",
    "rotate-in",
    "hover-lift",
    "scroll-reveal",
    "stagger",
    "parallax",
    "sticky",
    "custom",
  ]),
  durationMs: z.number().min(0).max(10000).default(400),
  delayMs: z.number().min(0).max(10000).default(0),
  easing: z.string().default("cubic-bezier(0.22, 1, 0.36, 1)"),
  iterations: z.union([z.number().positive(), z.literal("infinite")]).default(1),
  direction: z.enum(["normal", "reverse", "alternate", "alternate-reverse"]).default("normal"),
  fillMode: z.enum(["none", "forwards", "backwards", "both"]).default("both"),
  trigger: z.enum(["load", "hover", "focus", "scroll", "click"]).default("load"),
  transformOrigin: z.string().optional(),
  respectReducedMotion: z.boolean().default(true),
});

const AttachBundledBehaviorOpSchema = z.object({
  type: z.literal("attachBundledBehavior"),
  target: ElementTargetRefSchema,
  behavior: BundledBehaviorKindSchema,
  options: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});

export const EditOperationSchema = z.discriminatedUnion("type", [
  SetTextOpSchema,
  SetStyleOpSchema,
  RemoveStyleOpSchema,
  SetAttributeOpSchema,
  RemoveAttributeOpSchema,
  InsertElementOpSchema,
  InsertIconOpSchema,
  InsertSectionOpSchema,
  ReplaceImageOpSchema,
  MoveElementOpSchema,
  DuplicateElementOpSchema,
  RemoveElementOpSchema,
  AddResponsiveRuleOpSchema,
  AddAnimationOpSchema,
  AttachBundledBehaviorOpSchema,
]);

export type EditOperation = z.infer<typeof EditOperationSchema>;

export const AIEditPlanSchema = z.object({
  schemaVersion: z.literal(OPERATION_SCHEMA_VERSION).default(OPERATION_SCHEMA_VERSION),
  summary: z.string().min(1).max(600),
  reasoning: z.string().max(1500).optional(),
  requiresClarification: z.boolean().default(false),
  clarificationQuestion: z.string().optional(),
  operations: z.array(EditOperationSchema).default([]),
  warnings: z.array(z.string()).default([]),
});

export type AIEditPlan = z.infer<typeof AIEditPlanSchema>;

export const OperationStatusSchema = z.enum([
  "pending",
  "validated",
  "applied",
  "failed",
  "rolled-back",
  "paused-conflict",
]);
export type OperationStatus = z.infer<typeof OperationStatusSchema>;

export const OperationRecordSchema = z.object({
  operationId: z.string(),
  transactionId: z.string(),
  target: ElementTargetRefSchema,
  resolvedSelector: z.string().optional(),
  resolvedEditorId: z.string().optional(),
  /** What a person would call the element, as it was before the change: Heading “Hello”. */
  targetName: z.string().optional(),
  targetConfidence: z.number().min(0).max(1).optional(),
  operation: EditOperationSchema,
  originalState: z.record(z.string(), z.unknown()).optional(),
  proposedState: z.record(z.string(), z.unknown()).optional(),
  inverseOperation: z.record(z.string(), z.unknown()).optional(),
  validationResult: z.object({
    valid: z.boolean(),
    errors: z.array(z.string()).default([]),
    warnings: z.array(z.string()).default([]),
  }),
  timestamp: z.number(),
  status: OperationStatusSchema,
  error: z.string().optional(),
});

export type OperationRecord = z.infer<typeof OperationRecordSchema>;

export const PatchTransactionSchema = z.object({
  transactionId: z.string(),
  source: z.enum(["manual", "ai", "mcp", "persistence", "undo", "redo"]),
  label: z.string(),
  url: z.string(),
  timestamp: z.number(),
  operations: z.array(OperationRecordSchema),
  status: z.enum(["committed", "partial-failure", "rolled-back", "cancelled"]),
  aiPrompt: z.string().optional(),
});

export type PatchTransaction = z.infer<typeof PatchTransactionSchema>;

export const AIQualityReportSchema = z.object({
  transactionId: z.string().optional(),
  timestamp: z.number(),
  appliedOperations: z.number().int().nonnegative(),
  failedOperations: z.number().int().nonnegative(),
  targetConfidence: z.number().min(0).max(1),
  layoutWarnings: z.array(z.string()),
  responsiveWarnings: z.array(z.string()),
  accessibilityWarnings: z.array(z.string()),
  securityValidation: z.object({
    passed: z.boolean(),
    blockedReasons: z.array(z.string()),
  }),
  unsupportedCapabilities: z.array(z.string()),
  performanceObservations: z.array(z.string()),
  selfCorrectionAttempts: z.number().int().nonnegative(),
  recommendedFollowUp: z.array(z.string()),
});

export type AIQualityReport = z.infer<typeof AIQualityReportSchema>;
