import type { ExportFormat } from "@webmorph/code-exporter";
import type { PatchTransaction } from "@webmorph/shared-schema";
import { nodeRules, nodesToHtml, type DesignNode } from "./nodes.js";

export const FORMATS = {
  HTML: "html",
  CSS: "css",
  React: "react-tsx",
  "Next.js": "nextjs",
  Tailwind: "tailwind",
  Vue: "vue",
  Liquid: "shopify-liquid",
} satisfies Record<string, ExportFormat>;

/** The design as the extension would record it: one committed change that styles each element. */
export function toExportInput(nodes: readonly DesignNode[], format: ExportFormat, componentName: string) {
  const timestamp = Date.now();
  const transaction: PatchTransaction = {
    transactionId: "website",
    source: "manual",
    label: "Playground design",
    url: "https://tweako.vercel.app/",
    timestamp,
    status: "committed",
    operations: Object.entries(nodeRules(nodes)).map(([selector, properties], index) => ({
      operationId: `op-${index}`,
      transactionId: "website",
      target: selector,
      resolvedSelector: selector,
      operation: { type: "setStyle", target: selector, properties, important: false },
      validationResult: { valid: true, errors: [], warnings: [] },
      timestamp,
      status: "applied",
    })),
  };
  // Vue carries its own style sheet, and Tailwind lists classes, so their markup stays clean
  const inline = format !== "vue" && format !== "tailwind";
  return { format, componentName, elementHtml: nodesToHtml(nodes, inline), transactions: [transaction] };
}
