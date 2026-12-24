import { createTwoFilesPatch } from "diff";
import type {
  DesignSystemProfile,
  FeedbackComment,
  PatchTransaction,
} from "@webmorph/shared-schema";
import { googleFontUrl, kebabToCamel } from "@webmorph/utils";

export type ExportFormat =
  | "html"
  | "css"
  | "responsive-css"
  | "json-patch"
  | "react-jsx"
  | "react-tsx"
  | "nextjs"
  | "tailwind"
  | "shopify-liquid"
  | "vue"
  | "revision-report"
  | "diff";

export interface ExportInput {
  format: ExportFormat;
  componentName?: string;
  pageUrl?: string;
  elementHtml?: string;
  originalHtml?: string;
  transactions: PatchTransaction[];
  responsiveCss?: string;
  designSystem?: DesignSystemProfile;
  comments?: FeedbackComment[];
  isSourceVerified?: boolean;
}

export interface ExportArtifact {
  format: ExportFormat;
  filename: string;
  mimeType: string;
  content: string;
  provenanceLabel: "verified-source-patch" | "inferred-reconstruction";
  notes: string[];
}

function sanitizeComponentName(name?: string): string {
  const cleaned = (name ?? "TweakoSection").replace(/[^a-zA-Z0-9]/g, "");
  if (!cleaned) return "TweakoSection";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function collectStyleRulesFromTransactions(
  transactions: PatchTransaction[],
): Map<string, Record<string, string>> {
  const bySelector = new Map<string, Record<string, string>>();
  for (const tx of transactions) {
    if (tx.status !== "committed") continue;
    for (const rec of tx.operations) {
      if (rec.status !== "applied") continue;
      const selector = rec.resolvedSelector ?? (typeof rec.target === "string" ? rec.target : ".webmorph-target");
      if (rec.operation.type === "setStyle") {
        const existing = bySelector.get(selector) ?? {};
        bySelector.set(selector, { ...existing, ...rec.operation.properties });
      }
    }
  }
  return bySelector;
}

function generateCssFromTransactions(transactions: PatchTransaction[]): string {
  const rules = collectStyleRulesFromTransactions(transactions);
  const fonts = new Set([...rules.values()].map((props) => googleFontUrl(props["font-family"] ?? "")).filter(Boolean));
  const blocks = [...fonts].map((url) => `@import url("${url}");`);
  for (const [selector, props] of rules.entries()) {
    const decls = Object.entries(props)
      .map(([k, v]) => `  ${k}: ${v};`)
      .join("\n");
    blocks.push(`${selector} {\n${decls}\n}`);
  }
  return blocks.join("\n\n");
}

function inlineStyleToReactStyleObject(styleAttr: string): string {
  const entries: string[] = [];
  for (const part of styleAttr.split(";")) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const prop = kebabToCamel(part.slice(0, idx).trim());
    const val = part.slice(idx + 1).trim().replace(/"/g, '\\"');
    entries.push(`${prop}: "${val}"`);
  }
  return `{{ ${entries.join(", ")} }}`;
}

function htmlToJsx(html: string): string {
  return html
    .replace(/\bclass=/g, "className=")
    .replace(/\bfor=/g, "htmlFor=")
    .replace(/\btabindex=/g, "tabIndex=")
    .replace(/\baria-hidden="true"/g, 'aria-hidden={true}')
    .replace(/\bstyle="([^"]*)"/g, (_, styleStr: string) => `style=${inlineStyleToReactStyleObject(styleStr)}`)
    .replace(/<(img|hr|br|input)([^>]*?)(?<!\/)>/gi, "<$1$2 />");
}

const CSS_TO_TAILWIND_MAP: Array<[string, (v: string) => string | null]> = [
  ["display", (v) => (v === "flex" ? "flex" : v === "inline-flex" ? "inline-flex" : v === "grid" ? "grid" : v === "none" ? "hidden" : null)],
  ["flex-direction", (v) => (v === "column" ? "flex-col" : v === "row" ? "flex-row" : null)],
  ["align-items", (v) => (v === "center" ? "items-center" : v === "flex-start" ? "items-start" : v === "stretch" ? "items-stretch" : null)],
  ["justify-content", (v) => (v === "center" ? "justify-center" : v === "space-between" ? "justify-between" : null)],
  ["text-align", (v) => (["left", "center", "right"].includes(v) ? `text-${v}` : null)],
  ["position", (v) => (["relative", "absolute", "fixed", "sticky"].includes(v) ? v : null)],
  ["font-weight", (v) => (v === "700" || v === "bold" ? "font-bold" : v === "600" ? "font-semibold" : v === "500" ? "font-medium" : null)],
  ["gap", (v) => `gap-[${v}]`],
  ["padding", (v) => `p-[${v.replace(/\s+/g, "_")}]`],
  ["margin", (v) => `m-[${v.replace(/\s+/g, "_")}]`],
  ["font-size", (v) => `text-[${v}]`],
  ["color", (v) => `text-[${v}]`],
  ["background-color", (v) => `bg-[${v}]`],
  ["border-radius", (v) => `rounded-[${v}]`],
  ["width", (v) => (v === "100%" ? "w-full" : `w-[${v}]`)],
];

function cssPropsToTailwindClasses(props: Record<string, string>): string {
  const classes: string[] = [];
  for (const [k, v] of Object.entries(props)) {
    const mapper = CSS_TO_TAILWIND_MAP.find(([prop]) => prop === k.toLowerCase());
    const mapped = mapper?.[1](v.trim());
    if (mapped) classes.push(mapped);
  }
  return classes.join(" ");
}

export function exportChanges(input: ExportInput): ExportArtifact {
  const provenanceLabel = input.isSourceVerified
    ? "verified-source-patch"
    : "inferred-reconstruction";
  const headerComment =
    provenanceLabel === "inferred-reconstruction"
      ? "Generated by Tweako (inferred browser reconstruction — review before merging into source)"
      : "Generated by Tweako (verified source-level modification)";

  const compName = sanitizeComponentName(input.componentName);
  const baseHtml = (input.elementHtml ?? "<section><!-- No element HTML provided --></section>").trim();
  const baseCss = generateCssFromTransactions(input.transactions);
  const responsiveCss = (input.responsiveCss ?? "").trim();

  switch (input.format) {
    case "html":
      return {
        format: "html",
        filename: `${compName.toLowerCase()}.html`,
        mimeType: "text/html",
        provenanceLabel,
        notes: [headerComment],
        content: `<!-- ${headerComment} -->\n${baseHtml}\n`,
      };

    case "css":
      return {
        format: "css",
        filename: `${compName.toLowerCase()}.css`,
        mimeType: "text/css",
        provenanceLabel,
        notes: [headerComment],
        content: `/* ${headerComment} */\n${baseCss || "/* No CSS style patches recorded */"}\n`,
      };

    case "responsive-css":
      return {
        format: "responsive-css",
        filename: `${compName.toLowerCase()}.responsive.css`,
        mimeType: "text/css",
        provenanceLabel,
        notes: [headerComment],
        content: `/* ${headerComment} */\n${[baseCss, responsiveCss].filter(Boolean).join("\n\n") || "/* No responsive CSS rules recorded */"}\n`,
      };

    case "json-patch":
      return {
        format: "json-patch",
        filename: "tweako-changes.json",
        mimeType: "application/json",
        provenanceLabel,
        notes: ["Machine-readable Tweako change manifest"],
        content: JSON.stringify(
          {
            schemaVersion: "1.0.0",
            provenance: provenanceLabel,
            exportedAt: new Date().toISOString(),
            pageUrl: input.pageUrl ?? "",
            transactionCount: input.transactions.length,
            transactions: input.transactions,
            responsiveCss,
          },
          null,
          2,
        ),
      };

    case "react-jsx":
      return {
        format: "react-jsx",
        filename: `${compName}.jsx`,
        mimeType: "text/javascript",
        provenanceLabel,
        notes: [headerComment],
        content: `// ${headerComment}\nimport React from "react";\n\nexport function ${compName}() {\n  return (\n    ${htmlToJsx(baseHtml)}\n  );\n}\n\nexport default ${compName};\n`,
      };

    case "react-tsx":
      return {
        format: "react-tsx",
        filename: `${compName}.tsx`,
        mimeType: "text/typescript",
        provenanceLabel,
        notes: [headerComment],
        content: `// ${headerComment}\nimport React from "react";\n\nexport interface ${compName}Props {\n  className?: string;\n}\n\nexport function ${compName}({ className }: ${compName}Props): React.JSX.Element {\n  return (\n    <div className={className}>\n      ${htmlToJsx(baseHtml)}\n    </div>\n  );\n}\n\nexport default ${compName};\n`,
      };

    case "nextjs":
      return {
        format: "nextjs",
        filename: `${compName}.tsx`,
        mimeType: "text/typescript",
        provenanceLabel,
        notes: [headerComment, "Includes Next.js App Router compatible typed component export"],
        content: `"use client";\n\n// ${headerComment}\nimport React from "react";\n\nexport interface ${compName}Props {\n  className?: string;\n}\n\nexport default function ${compName}({ className }: ${compName}Props): React.JSX.Element {\n  return (\n    <div className={className}>\n      ${htmlToJsx(baseHtml)}\n    </div>\n  );\n}\n`,
      };

    case "tailwind": {
      const rules = collectStyleRulesFromTransactions(input.transactions);
      const lines = Array.from(rules.entries()).map(
        ([sel, props]) => `<!-- ${sel} => class="${cssPropsToTailwindClasses(props)}" -->`,
      );
      return {
        format: "tailwind",
        filename: `${compName.toLowerCase()}.tailwind.html`,
        mimeType: "text/html",
        provenanceLabel,
        notes: [headerComment, "Mapped CSS declarations to Tailwind v4 utility/arbitrary classes"],
        content: `<!-- ${headerComment} -->\n${lines.join("\n")}\n${baseHtml}\n`,
      };
    }

    case "shopify-liquid": {
      const headingColor = input.designSystem?.colors.text[0] ?? "#0f172a";
      const accentColor = input.designSystem?.colors.primary[0] ?? "#2563eb";
      const bgColor = input.designSystem?.colors.backgrounds[0] ?? "#ffffff";
      const sectionHandle = compName.toLowerCase();
      return {
        format: "shopify-liquid",
        filename: `sections/${sectionHandle}.liquid`,
        mimeType: "text/plain",
        provenanceLabel,
        notes: [headerComment, "Includes valid Shopify section schema, settings, blocks, and presets"],
        content: `{% comment %} ${headerComment} {% endcomment %}\n<section id="shopify-section-{{ section.id }}" class="wm-${sectionHandle}" style="background-color: {{ section.settings.background_color }}; color: {{ section.settings.text_color }}; padding: {{ section.settings.padding_y }}px 24px;">\n  <div style="max-width: 1160px; margin: 0 auto;">\n    {% if section.settings.heading != blank %}\n      <h2>{{ section.settings.heading | escape }}</h2>\n    {% endif %}\n    {% if section.settings.subheading != blank %}\n      <p>{{ section.settings.subheading | escape }}</p>\n    {% endif %}\n    <div class="wm-${sectionHandle}__content">\n      ${baseHtml}\n    </div>\n    {% if section.blocks.size > 0 %}\n      <div class="wm-${sectionHandle}__blocks" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px;margin-top:24px;">\n        {% for block in section.blocks %}\n          <div {{ block.shopify_attributes }}>\n            <h3>{{ block.settings.title | escape }}</h3>\n            <p>{{ block.settings.body | escape }}</p>\n          </div>\n        {% endfor %}\n      </div>\n    {% endif %}\n  </div>\n</section>\n\n{% schema %}\n{\n  "name": "${compName}",\n  "tag": "section",\n  "class": "section",\n  "settings": [\n    { "type": "text", "id": "heading", "label": "Heading", "default": "${compName}" },\n    { "type": "textarea", "id": "subheading", "label": "Subheading", "default": "Customize this section in the Shopify theme editor." },\n    { "type": "color", "id": "background_color", "label": "Background color", "default": "${bgColor}" },\n    { "type": "color", "id": "text_color", "label": "Text color", "default": "${headingColor}" },\n    { "type": "color", "id": "accent_color", "label": "Accent color", "default": "${accentColor}" },\n    { "type": "range", "id": "padding_y", "label": "Vertical padding", "min": 16, "max": 120, "step": 4, "unit": "px", "default": 64 }\n  ],\n  "blocks": [\n    {\n      "type": "item",\n      "name": "Content Item",\n      "settings": [\n        { "type": "text", "id": "title", "label": "Title", "default": "Feature item" },\n        { "type": "textarea", "id": "body", "label": "Description", "default": "Describe this item." }\n      ]\n    }\n  ],\n  "presets": [\n    { "name": "${compName}" }\n  ]\n}\n{% endschema %}\n`,
      };
    }

    case "vue":
      return {
        format: "vue",
        filename: `${compName}.vue`,
        mimeType: "text/plain",
        provenanceLabel,
        notes: [headerComment],
        content: `<!-- ${headerComment} -->\n<script setup lang="ts">\ndefineProps<{ className?: string }>();\n</script>\n\n<template>\n  <div :class="className">\n    ${baseHtml}\n  </div>\n</template>\n\n<style scoped>\n${baseCss}\n${responsiveCss}\n</style>\n`,
      };

    case "revision-report": {
      const lines = [
        `# Tweako Revision Report`,
        ``,
        `- **Page**: ${input.pageUrl ?? "N/A"}`,
        `- **Exported At**: ${new Date().toISOString()}`,
        `- **Provenance**: ${provenanceLabel}`,
        `- **Transactions**: ${input.transactions.length}`,
        ``,
        `## Applied Changes`,
        ...input.transactions.map(
          (tx, i) =>
            `${i + 1}. **${tx.label}** (${tx.source}, status: \`${tx.status}\`, ${tx.operations.length} operation(s))${tx.aiPrompt ? ` — Prompt: "${tx.aiPrompt}"` : ""}`,
        ),
      ];
      if (input.comments && input.comments.length > 0) {
        lines.push("", "## Client Feedback & Approvals");
        for (const c of input.comments) {
          lines.push(`- [${c.status.toUpperCase()}] **${c.author}** (${c.scope}): ${c.body}`);
        }
      }
      return {
        format: "revision-report",
        filename: "revision-report.md",
        mimeType: "text/markdown",
        provenanceLabel,
        notes: ["Structured stakeholder revision report"],
        content: lines.join("\n") + "\n",
      };
    }

    case "diff": {
      const before = input.originalHtml ?? "";
      const after = baseHtml;
      const patch = createTwoFilesPatch("original.html", "modified.html", before, after, "Original", "Modified");
      return {
        format: "diff",
        filename: "changes.diff",
        mimeType: "text/x-diff",
        provenanceLabel,
        notes: ["Unified diff comparing original vs modified markup"],
        content: patch,
      };
    }
  }
}
