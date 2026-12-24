import { z } from "zod";
import { AIEditPlanSchema, BreakpointNameSchema, EditOperationSchema } from "./operations.js";
import { ElementTargetRefSchema } from "./identity.js";
import { ContextScopeSchema } from "./ai.js";

/** Edges of the page the panel can be docked to; Chrome's own side panel only has one side. */
export const PageDockSchema = z.enum(["left", "bottom"]);
export type PageDock = z.infer<typeof PageDockSchema>;

export const ExtensionMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("PING") }),
  z.object({ type: z.literal("TOGGLE_EDITOR"), enabled: z.boolean() }),
  z.object({
    type: z.literal("SET_MODE"),
    mode: z.enum(["edit", "interact"]),
  }),
  z.object({ type: z.literal("GET_EDITOR_STATE") }),
  z.object({ type: z.literal("SELECT_ELEMENT"), target: ElementTargetRefSchema }),
  z.object({
    type: z.literal("NAVIGATE_SELECTION"),
    direction: z.enum(["parent", "child", "prev-sibling", "next-sibling"]),
  }),
  z.object({ type: z.literal("GET_DOM_TREE"), maxDepth: z.number().int().min(1).max(12).default(6) }),
  z.object({
    type: z.literal("APPLY_OPERATIONS"),
    operations: z.array(EditOperationSchema).min(1),
    label: z.string().default("Manual edit"),
    source: z.enum(["manual", "ai", "mcp", "persistence"]).default("manual"),
    previewOnly: z.boolean().default(false),
  }),
  /** Shows styles on the selected element while a slider moves, without saving them. Null takes them off. */
  z.object({ type: z.literal("TRY_STYLES"), properties: z.record(z.string(), z.string()).nullable() }),
  /** The same for a text while it is being typed. TRY_STYLES with null takes it off. */
  z.object({ type: z.literal("TRY_TEXT"), editorId: z.string(), index: z.number().int().nonnegative(), text: z.string() }),
  z.object({ type: z.literal("APPLY_AI_PLAN"), plan: AIEditPlanSchema, prompt: z.string().optional() }),
  z.object({ type: z.literal("PREVIEW_AI_PLAN"), plan: AIEditPlanSchema, prompt: z.string().optional() }),
  z.object({ type: z.literal("REJECT_PREVIEW") }),
  z.object({ type: z.literal("COMMIT_PREVIEW") }),
  z.object({ type: z.literal("UNDO") }),
  z.object({ type: z.literal("REDO") }),
  z.object({ type: z.literal("RESET_ELEMENT"), target: ElementTargetRefSchema }),
  z.object({ type: z.literal("RESET_PAGE") }),
  z.object({ type: z.literal("TOGGLE_COMPARE"), showOriginal: z.boolean() }),
  z.object({
    type: z.literal("SET_BREAKPOINT"),
    breakpoint: BreakpointNameSchema,
    /** Viewport width to emulate; omit to return to the real viewport. */
    customWidth: z.number().int().min(280).max(3840).optional(),
  }),
  z.object({ type: z.literal("SET_PANEL_DOCK"), dock: PageDockSchema }),
  /** Removes the panel docked in the page, if there is one. */
  z.object({ type: z.literal("CLOSE_PANEL") }),
  /** Panel to background: moves the panel to a window of its own, with this device preview running. */
  z.object({ type: z.literal("OPEN_PANEL_WINDOW"), breakpoint: BreakpointNameSchema.optional() }),
  z.object({ type: z.literal("EXTRACT_DESIGN_SYSTEM") }),
  z.object({
    type: z.literal("COLLECT_AI_CONTEXT"),
    scope: ContextScopeSchema.default("selected-element"),
    prompt: z.string().default(""),
  }),
  z.object({ type: z.literal("GET_CAPABILITY_REPORT") }),
  z.object({ type: z.literal("GET_DIAGNOSTICS") }),
  /** The picked image, background image or SVG as a file, or its address when the website does not let it be read. */
  z.object({ type: z.literal("GET_PICTURE_FILE") }),
  z.object({ type: z.literal("EXPORT_CHANGES"), format: z.string() }),
  z.object({ type: z.literal("CAPTURE_TAB_SCREENSHOT") }),
  /** Panel to background: builds the before/after report and opens it in a new tab. */
  z.object({ type: z.literal("CREATE_CHANGE_REPORT"), withPrompts: z.boolean().default(false) }),
  /** Background to page: which state the page must show while its pictures are taken. */
  z.object({ type: z.literal("CHANGE_REPORT_STEP"), step: z.enum(["start", "original", "end"]) }),
  z.object({
    type: z.literal("LOCK_ELEMENT"),
    editorId: z.string(),
    locked: z.boolean(),
  }),
  z.object({
    type: z.literal("RENAME_LAYER"),
    editorId: z.string(),
    label: z.string(),
  }),
]);

export type ExtensionMessage = z.infer<typeof ExtensionMessageSchema>;

export const ExtensionResponseSchema = z.object({
  ok: z.boolean(),
  data: z.unknown().optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
      actionableHint: z.string().optional(),
    })
    .optional(),
});

export type ExtensionResponse<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    actionableHint?: string;
  };
};
