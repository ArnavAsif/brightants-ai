import { z } from "zod";

export const BoundingBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  top: z.number(),
  left: z.number(),
  right: z.number(),
  bottom: z.number(),
});

export type BoundingBox = z.infer<typeof BoundingBoxSchema>;

export const ElementFingerprintSchema = z.object({
  editorId: z.string().min(1),
  tagName: z.string().min(1),
  id: z.string().optional(),
  dataAttributes: z.record(z.string(), z.string()).default({}),
  ariaLabel: z.string().optional(),
  role: z.string().optional(),
  nameAttr: z.string().optional(),
  hrefAttr: z.string().optional(),
  classTokens: z.array(z.string()).default([]),
  cssSelector: z.string().min(1),
  domPath: z.array(
    z.object({
      tag: z.string(),
      index: z.number().int().nonnegative(),
      id: z.string().optional(),
      classes: z.array(z.string()).default([]),
    }),
  ),
  textHash: z.string().optional(),
  textPreview: z.string().max(160).optional(),
  structuralHash: z.string().min(1),
  parentTag: z.string().optional(),
  parentSelector: z.string().optional(),
  siblingContext: z.object({
    prevTag: z.string().optional(),
    nextTag: z.string().optional(),
    childCount: z.number().int().nonnegative(),
    siblingIndex: z.number().int().nonnegative(),
  }),
  geometryHint: z
    .object({
      xRatio: z.number(),
      yRatio: z.number(),
      width: z.number(),
      height: z.number(),
    })
    .optional(),
  shadowHostPath: z.array(z.string()).default([]),
  frameOrigin: z.string().optional(),
});

export type ElementFingerprint = z.infer<typeof ElementFingerprintSchema>;

export const ElementTargetRefSchema = z.union([
  z.literal("selected-element"),
  z.literal("selected-section"),
  z.literal("document-body"),
  z.object({
    editorId: z.string().optional(),
    selector: z.string().optional(),
    fingerprint: ElementFingerprintSchema.optional(),
  }),
  z.string().min(1),
]);

export type ElementTargetRef = z.infer<typeof ElementTargetRefSchema>;

export const ResolutionConfidenceLevelSchema = z.enum(["high", "medium", "low", "unresolved"]);
export type ResolutionConfidenceLevel = z.infer<typeof ResolutionConfidenceLevelSchema>;

export const ResolutionResultSchema = z.object({
  found: z.boolean(),
  confidence: z.number().min(0).max(1),
  level: ResolutionConfidenceLevelSchema,
  strategy: z.string(),
  requiresConfirmation: z.boolean(),
  candidateCount: z.number().int().nonnegative(),
  matchedEditorId: z.string().optional(),
  matchedSelector: z.string().optional(),
  reason: z.string().optional(),
});

export type ResolutionResult = z.infer<typeof ResolutionResultSchema>;

export const CapabilityKindSchema = z.enum([
  "standard-dom",
  "open-shadow-dom",
  "closed-shadow-dom",
  "same-origin-iframe",
  "cross-origin-iframe",
  "svg",
  "canvas",
  "webgl",
  "restricted-page",
  "sandboxed-document",
]);

export type CapabilityKind = z.infer<typeof CapabilityKindSchema>;

export const CapabilityReportSchema = z.object({
  url: z.string(),
  isRestrictedPage: z.boolean(),
  restrictedReason: z.string().optional(),
  supported: z.array(CapabilityKindSchema),
  limited: z.array(
    z.object({
      kind: CapabilityKindSchema,
      count: z.number().int().nonnegative(),
      limitation: z.string(),
    }),
  ),
  detectedFrameworks: z.array(
    z.object({
      name: z.string(),
      confidence: z.number().min(0).max(1),
      signals: z.array(z.string()),
    }),
  ),
});

export type CapabilityReport = z.infer<typeof CapabilityReportSchema>;

export const ElementInspectionSchema = z.object({
  editorId: z.string(),
  tagName: z.string(),
  label: z.string(),
  selector: z.string(),
  fingerprint: ElementFingerprintSchema,
  boundingBox: BoundingBoxSchema,
  computedStyles: z.record(z.string(), z.string()),
  inlineStyles: z.record(z.string(), z.string()),
  attributes: z.record(z.string(), z.string()),
  textContent: z.string(),
  /** The pieces of text that make up this element, each with the element it sits in. Empty for a mere container. */
  texts: z.array(z.object({ editorId: z.string(), index: z.number().int().nonnegative(), text: z.string() })),
  hasNestedMarkup: z.boolean(),
  childCount: z.number().int().nonnegative(),
  capability: CapabilityKindSchema,
  layoutContext: z.object({
    display: z.string(),
    position: z.string(),
    parentDisplay: z.string(),
    parentPosition: z.string(),
    isFlexChild: z.boolean(),
    isGridChild: z.boolean(),
    canReorderSafely: z.boolean(),
    reorderLimitation: z.string().optional(),
    parentIsRow: z.boolean(),
    /** Where it sits in the space around it; "fill" when there is no room left, null when it is somewhere in between. */
    alignX: z.enum(["start", "center", "end", "fill"]).nullable(),
    alignY: z.enum(["start", "center", "end", "fill"]).nullable(),
    /** Width of the space it sits in, in px. */
    roomWidth: z.number(),
    previousId: z.string().optional(),
    nextId: z.string().optional(),
  }),
  /** The colors an SVG is drawn with, each with the shapes that use it. Empty for anything else. */
  paints: z.array(
    z.object({
      color: z.string(),
      uses: z.array(z.object({ editorId: z.string(), prop: z.enum(["fill", "stroke"]) })),
      /** Of the first line drawn in this color. */
      lineWidth: z.number().optional(),
    }),
  ),
  accessibility: z.object({
    role: z.string().optional(),
    ariaLabel: z.string().optional(),
    accessibleName: z.string().optional(),
    tabIndex: z.number().int().nullable(),
    focusable: z.boolean(),
    alt: z.string().optional(),
    warnings: z.array(z.string()),
  }),
  breadcrumbs: z.array(
    z.object({
      editorId: z.string(),
      tagName: z.string(),
      label: z.string(),
      selector: z.string(),
    }),
  ),
});

export type ElementInspection = z.infer<typeof ElementInspectionSchema>;
