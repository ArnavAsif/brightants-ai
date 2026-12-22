import { z } from "zod";

export const DesignTokenFrequencySchema = z.object({
  value: z.string(),
  count: z.number().int().nonnegative(),
  usage: z.string().optional(),
});

export const DesignSystemProfileSchema = z.object({
  url: z.string(),
  extractedAt: z.number(),
  colors: z.object({
    primary: z.array(z.string()),
    secondary: z.array(z.string()),
    accent: z.array(z.string()),
    backgrounds: z.array(z.string()),
    text: z.array(z.string()),
    borders: z.array(z.string()),
  }),
  typography: z.object({
    fontFamilies: z.array(DesignTokenFrequencySchema),
    headingScale: z.record(
      z.string(),
      z.object({
        fontSize: z.string(),
        fontWeight: z.string(),
        lineHeight: z.string(),
        fontFamily: z.string(),
      }),
    ),
    bodyFont: z.object({
      fontFamily: z.string(),
      fontSize: z.string(),
      fontWeight: z.string(),
      lineHeight: z.string(),
      color: z.string(),
    }),
    fontWeights: z.array(z.string()),
  }),
  spacingScale: z.array(z.string()),
  containerWidths: z.array(z.string()),
  borderRadii: z.array(DesignTokenFrequencySchema),
  shadows: z.array(DesignTokenFrequencySchema),
  buttonStyles: z.array(
    z.object({
      backgroundColor: z.string(),
      color: z.string(),
      borderRadius: z.string(),
      padding: z.string(),
      border: z.string(),
      fontWeight: z.string(),
      fontSize: z.string(),
    }),
  ),
  cardStyles: z.array(
    z.object({
      backgroundColor: z.string(),
      borderRadius: z.string(),
      border: z.string(),
      boxShadow: z.string(),
      padding: z.string(),
    }),
  ),
  gridPatterns: z.array(z.string()),
  breakpoints: z.array(z.number()),
  cssVariables: z.record(z.string(), z.string()),
  animationPatterns: z.array(z.string()),
  iconStyle: z.object({
    usesInlineSvg: z.boolean(),
    averageSizePx: z.number().optional(),
    dominantStrokeWidth: z.string().optional(),
  }),
});

export type DesignSystemProfile = z.infer<typeof DesignSystemProfileSchema>;
