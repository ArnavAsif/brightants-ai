import { z } from "zod";

export const AIProviderTypeSchema = z.enum([
  "openai",
  "anthropic",
  "gemini",
  "openai-compatible",
  "ollama",
]);
export type AIProviderType = z.infer<typeof AIProviderTypeSchema>;

export const AIProviderCapabilitiesSchema = z.object({
  streaming: z.boolean(),
  structuredOutputs: z.boolean(),
  vision: z.boolean(),
  toolCalling: z.boolean(),
  promptCaching: z.boolean(),
  maxContextTokens: z.number().int().positive(),
});
export type AIProviderCapabilities = z.infer<typeof AIProviderCapabilitiesSchema>;

export const AIModelConfigSchema = z.object({
  provider: AIProviderTypeSchema,
  model: z.string().min(1),
  baseUrl: z.string().url().optional(),
  maxTokens: z.number().int().min(128).max(32768).default(2048),
  temperature: z.number().min(0).max(2).default(0.2),
  taskTier: z.enum(["small", "large"]).default("small"),
});
export type AIModelConfig = z.infer<typeof AIModelConfigSchema>;

export const ContextScopeSchema = z.enum([
  "selected-element",
  "selected-elements",
  "current-section",
  "current-viewport",
  "current-page",
  "authorized-project",
]);
export type ContextScope = z.infer<typeof ContextScopeSchema>;

export const PrivacySettingsSchema = z.object({
  localOnlyMode: z.boolean().default(false),
  allowAiContextSharing: z.boolean().default(true),
  allowScreenshotSharing: z.boolean().default(false),
  redactEmailsAndPhones: z.boolean().default(true),
  maxContextTokens: z.number().int().min(500).max(32000).default(4000),
});
export type PrivacySettings = z.infer<typeof PrivacySettingsSchema>;

export const AITaskCategorySchema = z.enum([
  "text-modification",
  "style-modification",
  "layout-modification",
  "element-insertion",
  "element-removal",
  "element-replacement",
  "section-generation",
  "responsive-improvement",
  "animation-creation",
  "accessibility-improvement",
  "website-redesign",
  "bug-diagnosis",
  "code-export",
  "source-code-sync",
]);
export type AITaskCategory = z.infer<typeof AITaskCategorySchema>;

export const AIImageRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  aspectRatio: z.enum(["1:1", "3:4", "4:3", "9:16", "16:9", "21:9"]).default("16:9"),
  siteTitle: z.string().max(200).optional(),
});
export type AIImageRequest = z.input<typeof AIImageRequestSchema>;

export const AIRequestPayloadSchema = z.object({
  requestId: z.string(),
  prompt: z.string().min(1).max(8000),
  locale: z.enum(["en", "bn"]).default("en"),
  scope: ContextScopeSchema.default("selected-element"),
  modelConfig: AIModelConfigSchema,
  context: z.record(z.string(), z.unknown()),
  conversationHistory: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string(),
      }),
    )
    .default([]),
  attachments: z
    .array(
      z.object({
        kind: z.enum(["reference-image", "screenshot"]),
        mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
        dataUrl: z.string(),
      }),
    )
    .default([]),
  stream: z.boolean().default(true),
});
export type AIRequestPayload = z.infer<typeof AIRequestPayloadSchema>;
