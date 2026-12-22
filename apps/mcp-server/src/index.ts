import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { validateEditOperationSecurity } from "@webmorph/security-engine";
import { exportChanges, type ExportFormat } from "@webmorph/code-exporter";

export interface McpToolDescriptor {
  name: string;
  access: "read-only" | "mutation" | "source-authorized";
  description: string;
}

export const WEBMORPH_MCP_TOOLS: McpToolDescriptor[] = [
  { name: "get_connection_status", access: "read-only", description: "Check BrightAnts local bridge and extension connection status." },
  { name: "list_connected_tabs", access: "read-only", description: "List browser tabs currently connected to BrightAnts AI." },
  { name: "get_active_website", access: "read-only", description: "Return URL and title of the active connected website." },
  { name: "get_page_context", access: "read-only", description: "Return redacted page context for the active tab." },
  { name: "get_selected_element", access: "read-only", description: "Return inspection data for the currently selected DOM element." },
  { name: "get_element_styles", access: "read-only", description: "Return computed and inline CSS styles for the selected element." },
  { name: "get_element_structure", access: "read-only", description: "Return structural fingerprint, tag, and breadcrumbs of the selected element." },
  { name: "get_design_system", access: "read-only", description: "Return the automatically extracted DesignSystemProfile." },
  { name: "inspect_layout", access: "read-only", description: "Inspect Flex/Grid/Flow layout context and alignment metadata." },
  { name: "select_element", access: "mutation", description: "Select an element on the active webpage by selector or editorId." },
  { name: "apply_style_patch", access: "mutation", description: "Apply validated CSS style properties to a target element." },
  { name: "apply_text_patch", access: "mutation", description: "Update text content while preserving nested markup." },
  { name: "insert_element", access: "mutation", description: "Insert a validated HTML element from the BrightAnts element library." },
  { name: "insert_icon", access: "mutation", description: "Insert a safe bundled SVG icon into a target element." },
  { name: "insert_section", access: "mutation", description: "Insert a responsive, design-matched section." },
  { name: "apply_responsive_patch", access: "mutation", description: "Apply breakpoint-specific responsive CSS rules." },
  { name: "preview_changes", access: "mutation", description: "Preview a batch of structured edit operations before committing." },
  { name: "get_pending_changes", access: "read-only", description: "Return pending preview changes on the active tab." },
  { name: "get_change_history", access: "read-only", description: "Return committed edit transaction history." },
  { name: "undo_changes", access: "mutation", description: "Undo the latest edit transaction on the active tab." },
  { name: "redo_changes", access: "mutation", description: "Redo the previously undone transaction." },
  { name: "capture_screenshot", access: "read-only", description: "Request a viewport screenshot from the connected extension tab." },
  { name: "export_changes", access: "read-only", description: "Export live modifications in HTML, CSS, React, Next.js, Tailwind, Vue, or Shopify Liquid." },
  { name: "connect_local_project", access: "source-authorized", description: "Authorize and register a local project directory on the local bridge." },
  { name: "find_source_component", access: "read-only", description: "Locate candidate source files matching a browser element fingerprint." },
  { name: "generate_source_patch", access: "source-authorized", description: "Generate a source code patch proposal and unified diff without writing to disk." },
  { name: "preview_source_diff", access: "read-only", description: "Return the unified diff for a generated source patch proposal." },
  { name: "apply_approved_source_patch", access: "source-authorized", description: "Apply a developer-approved source patch using its explicit approval token." },
  { name: "run_project_validation", access: "source-authorized", description: "Run allowlisted project validation scripts (typecheck, lint, test, build) with explicit authorization." },
];

export interface BridgeClientConfig {
  bridgeUrl: string;
  bridgeToken?: string;
}

export function createWebMorphMcpServer(config?: Partial<BridgeClientConfig>) {
  const bridgeUrl = (config?.bridgeUrl ?? process.env["WEBMORPH_BRIDGE_URL"] ?? "http://127.0.0.1:4319").replace(/\/$/, "");
  const bridgeToken = config?.bridgeToken ?? process.env["WEBMORPH_BRIDGE_TOKEN"] ?? "";

  const server = new McpServer({
    name: "brightants-ai",
    version: "0.3.0",
  });

  const cachedPatches = new Map<string, { unifiedDiff: string; approvalToken: string; projectId: string }>();

  async function callBridge<T = unknown>(
    endpoint: string,
    options: { method?: "GET" | "POST"; body?: unknown } = {},
  ): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
    try {
      const res = await fetch(`${bridgeUrl}${endpoint}`, {
        method: options.method ?? "GET",
        headers: {
          "Content-Type": "application/json",
          ...(bridgeToken ? { Authorization: `Bearer ${bridgeToken}` } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const json = (await res.json().catch(() => ({}))) as T & { error?: string };
      if (!res.ok) {
        return {
          ok: false,
          status: res.status,
          error: json.error ?? `Local bridge HTTP ${res.status}`,
        };
      }
      return { ok: true, status: res.status, data: json };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: `BrightAnts Local Bridge disconnected at ${bridgeUrl}: ${err instanceof Error ? err.message : String(err)}. Start the bridge with \`pnpm --filter @webmorph/local-bridge dev\`.`,
      };
    }
  }

  function okResult(data: unknown) {
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }

  function errResult(message: string) {
    return { isError: true, content: [{ type: "text" as const, text: JSON.stringify({ error: message }, null, 2) }] };
  }

  async function getFirstTab() {
    const res = await callBridge<{ tabs: Array<Record<string, unknown>> }>("/api/relay/tabs");
    if (!res.ok) return { error: res.error ?? "Bridge unavailable" };
    const tab = res.data?.tabs?.[0];
    if (!tab) return { error: "No Chrome tab is currently connected to BrightAnts AI." };
    return { tab };
  }

  // 1. get_connection_status
  server.tool("get_connection_status", "Check BrightAnts local bridge and extension connection status.", {}, async () => {
    const health = await callBridge("/health");
    if (!health.ok) return errResult(health.error ?? "Disconnected");
    return okResult({ connected: true, bridgeUrl, health: health.data });
  });

  // 2. list_connected_tabs
  server.tool("list_connected_tabs", "List browser tabs currently connected to BrightAnts AI.", {}, async () => {
    const res = await callBridge("/api/relay/tabs");
    if (!res.ok) return errResult(res.error ?? "Disconnected");
    return okResult(res.data);
  });

  // 3. get_active_website
  server.tool("get_active_website", "Return URL and title of the active connected website.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    return okResult({ tabId: tab["tabId"], url: tab["url"], title: tab["title"] });
  });

  // 4. get_page_context
  server.tool("get_page_context", "Return redacted page context for the active tab.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    return okResult(tab);
  });

  // 5. get_selected_element
  server.tool("get_selected_element", "Return inspection data for the currently selected DOM element.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    return okResult({ selectedElement: tab["selectedElement"] ?? null });
  });

  // 6. get_element_styles
  server.tool("get_element_styles", "Return computed and inline CSS styles for the selected element.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    const sel = tab["selectedElement"] as Record<string, unknown> | undefined;
    return okResult({
      computedStyles: sel?.["computedStyles"] ?? {},
      inlineStyles: sel?.["inlineStyles"] ?? {},
    });
  });

  // 7. get_element_structure
  server.tool("get_element_structure", "Return structural fingerprint, tag, and breadcrumbs of the selected element.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    const sel = tab["selectedElement"] as Record<string, unknown> | undefined;
    return okResult({
      tagName: sel?.["tagName"] ?? null,
      selector: sel?.["selector"] ?? null,
      fingerprint: sel?.["fingerprint"] ?? null,
      breadcrumbs: sel?.["breadcrumbs"] ?? [],
    });
  });

  // 8. get_design_system
  server.tool("get_design_system", "Return the automatically extracted DesignSystemProfile.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    return okResult({ designSystem: tab["designSystem"] ?? null });
  });

  // 9. inspect_layout
  server.tool("inspect_layout", "Inspect Flex/Grid/Flow layout context and alignment metadata.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    const sel = tab["selectedElement"] as Record<string, unknown> | undefined;
    return okResult({
      layoutContext: sel?.["layoutContext"] ?? null,
      boundingBox: sel?.["boundingBox"] ?? null,
    });
  });

  // Helper to queue validated tab mutation commands
  async function queueTabCommand(command: unknown) {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    const res = await callBridge("/api/relay/command", {
      method: "POST",
      body: { tabId: tab["tabId"], command },
    });
    if (!res.ok) return errResult(res.error ?? "Failed to queue command");
    return okResult(res.data);
  }

  // 10. select_element
  server.tool(
    "select_element",
    "Select an element on the active webpage by CSS selector or editorId.",
    { target: z.string().min(1) },
    async ({ target }) => queueTabCommand({ type: "SELECT_ELEMENT", target }),
  );

  // 11. apply_style_patch
  server.tool(
    "apply_style_patch",
    "Apply validated CSS style properties to a target element.",
    {
      target: z.string().default("selected-element"),
      properties: z.record(z.string(), z.string()),
    },
    async ({ target, properties }) => {
      const sec = validateEditOperationSecurity({ type: "setStyle", target, properties, important: false });
      if (!sec.valid || !sec.sanitizedOperation) return errResult(sec.errors.join("; "));
      return queueTabCommand({
        type: "APPLY_OPERATIONS",
        operations: [sec.sanitizedOperation],
        label: "MCP style patch",
        source: "mcp",
      });
    },
  );

  // 12. apply_text_patch
  server.tool(
    "apply_text_patch",
    "Update text content while preserving nested markup.",
    {
      target: z.string().default("selected-element"),
      text: z.string(),
      preserveNestedMarkup: z.boolean().default(true),
    },
    async ({ target, text, preserveNestedMarkup }) => {
      const sec = validateEditOperationSecurity({ type: "setText", target, text, preserveNestedMarkup });
      if (!sec.valid || !sec.sanitizedOperation) return errResult(sec.errors.join("; "));
      return queueTabCommand({
        type: "APPLY_OPERATIONS",
        operations: [sec.sanitizedOperation],
        label: "MCP text patch",
        source: "mcp",
      });
    },
  );

  // 13. insert_element
  server.tool(
    "insert_element",
    "Insert a validated HTML element from the BrightAnts element library.",
    {
      target: z.string().default("selected-element"),
      position: z.enum(["before", "after", "inside-start", "inside-end", "section-start", "section-end"]).default("after"),
      elementType: z.string().optional(),
      html: z.string().optional(),
      text: z.string().optional(),
    },
    async (args) => {
      const sec = validateEditOperationSecurity({
        type: "insertElement",
        target: args.target,
        position: args.position,
        elementType: args.elementType,
        html: args.html,
        text: args.text,
        attributes: {},
        styles: {},
      });
      if (!sec.valid || !sec.sanitizedOperation) return errResult(sec.errors.join("; "));
      return queueTabCommand({
        type: "APPLY_OPERATIONS",
        operations: [sec.sanitizedOperation],
        label: "MCP insert element",
        source: "mcp",
      });
    },
  );

  // 14. insert_icon
  server.tool(
    "insert_icon",
    "Insert a safe bundled SVG icon into a target element.",
    {
      target: z.string().default("selected-element"),
      icon: z.string().min(1),
      position: z.enum(["inside-start", "inside-end"]).default("inside-end"),
      size: z.number().min(8).max(128).default(16),
    },
    async ({ target, icon, position, size }) => {
      const sec = validateEditOperationSecurity({
        type: "insertIcon",
        target,
        icon,
        position,
        size,
        strokeWidth: 2,
        ariaHidden: true,
      });
      if (!sec.valid || !sec.sanitizedOperation) return errResult(sec.errors.join("; "));
      return queueTabCommand({
        type: "APPLY_OPERATIONS",
        operations: [sec.sanitizedOperation],
        label: `MCP insert icon ${icon}`,
        source: "mcp",
      });
    },
  );

  // 15. insert_section
  server.tool(
    "insert_section",
    "Insert a responsive, design-matched section.",
    {
      target: z.string().default("selected-section"),
      sectionType: z.enum([
        "hero", "features", "services", "about", "testimonials", "pricing", "faq",
        "cta", "product-showcase", "product-grid", "gallery", "team", "statistics",
        "newsletter", "contact", "header", "footer",
      ]),
      position: z.enum(["before", "after", "inside-end"]).default("after"),
      title: z.string().optional(),
    },
    async (args) => {
      const sec = validateEditOperationSecurity({
        type: "insertSection",
        target: args.target,
        position: args.position,
        sectionType: args.sectionType,
        title: args.title,
        matchDesignSystem: true,
        isVisualMockup: args.sectionType === "newsletter" || args.sectionType === "contact",
      });
      if (!sec.valid || !sec.sanitizedOperation) return errResult(sec.errors.join("; "));
      return queueTabCommand({
        type: "APPLY_OPERATIONS",
        operations: [sec.sanitizedOperation],
        label: `MCP insert ${args.sectionType} section`,
        source: "mcp",
      });
    },
  );

  // 16. apply_responsive_patch
  server.tool(
    "apply_responsive_patch",
    "Apply breakpoint-specific responsive CSS rules.",
    {
      target: z.string().default("selected-element"),
      breakpoint: z.enum([
        "global", "desktop-1920", "desktop-1440", "laptop-1280",
        "tablet-1024", "tablet-768", "mobile-430", "mobile-390", "mobile-375", "custom",
      ]),
      properties: z.record(z.string(), z.string()),
    },
    async ({ target, breakpoint, properties }) => {
      const sec = validateEditOperationSecurity({
        type: "addResponsiveRule",
        target,
        breakpoint,
        properties,
      });
      if (!sec.valid || !sec.sanitizedOperation) return errResult(sec.errors.join("; "));
      return queueTabCommand({
        type: "APPLY_OPERATIONS",
        operations: [sec.sanitizedOperation],
        label: `MCP responsive rule (${breakpoint})`,
        source: "mcp",
      });
    },
  );

  // 17. preview_changes
  server.tool(
    "preview_changes",
    "Preview a batch of structured edit operations before committing.",
    { operations: z.array(z.record(z.string(), z.unknown())).min(1), label: z.string().default("MCP preview") },
    async ({ operations, label }) => {
      const safeOps = [];
      for (const op of operations) {
        const sec = validateEditOperationSecurity(op);
        if (!sec.valid || !sec.sanitizedOperation) return errResult(sec.errors.join("; "));
        safeOps.push(sec.sanitizedOperation);
      }
      return queueTabCommand({
        type: "APPLY_OPERATIONS",
        operations: safeOps,
        label,
        source: "mcp",
        previewOnly: true,
      });
    },
  );

  // 18. get_pending_changes
  server.tool("get_pending_changes", "Return pending preview changes on the active tab.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    return okResult({ pendingChanges: tab["pendingChanges"] ?? [] });
  });

  // 19. get_change_history
  server.tool("get_change_history", "Return committed edit transaction history.", {}, async () => {
    const { tab, error } = await getFirstTab();
    if (error || !tab) return errResult(error ?? "No active tab");
    return okResult({ history: tab["changeHistory"] ?? [] });
  });

  // 20. undo_changes
  server.tool("undo_changes", "Undo the latest edit transaction on the active tab.", {}, async () =>
    queueTabCommand({ type: "UNDO" }),
  );

  // 21. redo_changes
  server.tool("redo_changes", "Redo the previously undone transaction.", {}, async () =>
    queueTabCommand({ type: "REDO" }),
  );

  // 22. capture_screenshot
  server.tool("capture_screenshot", "Request a viewport screenshot from the connected extension tab.", {}, async () =>
    queueTabCommand({ type: "CAPTURE_TAB_SCREENSHOT" }),
  );

  // 23. export_changes
  server.tool(
    "export_changes",
    "Export live modifications in HTML, CSS, React, Next.js, Tailwind, Vue, or Shopify Liquid.",
    {
      format: z.enum([
        "html", "css", "responsive-css", "json-patch", "react-jsx", "react-tsx",
        "nextjs", "tailwind", "shopify-liquid", "vue", "revision-report", "diff",
      ]),
      componentName: z.string().optional(),
      elementHtml: z.string().optional(),
    },
    async ({ format, componentName, elementHtml }) => {
      const tabRes = await getFirstTab();
      const history = (tabRes.tab?.["changeHistory"] as never[]) ?? [];
      const artifact = exportChanges({
        format: format as ExportFormat,
        componentName,
        pageUrl: String(tabRes.tab?.["url"] ?? ""),
        elementHtml,
        transactions: history,
      });
      return okResult(artifact);
    },
  );

  // 24. connect_local_project
  server.tool(
    "connect_local_project",
    "Authorize and register a local project directory on the local bridge.",
    { rootPath: z.string().min(1), name: z.string().optional() },
    async ({ rootPath, name }) => {
      const res = await callBridge("/api/projects/register", { method: "POST", body: { rootPath, name } });
      if (!res.ok) return errResult(res.error ?? "Failed to connect project");
      return okResult(res.data);
    },
  );

  // 25. find_source_component
  server.tool(
    "find_source_component",
    "Locate candidate source files matching a browser element fingerprint.",
    { projectId: z.string().min(1), fingerprint: z.record(z.string(), z.unknown()) },
    async ({ projectId, fingerprint }) => {
      const res = await callBridge("/api/source/find", { method: "POST", body: { projectId, fingerprint } });
      if (!res.ok) return errResult(res.error ?? "Source search failed");
      return okResult(res.data);
    },
  );

  // 26. generate_source_patch
  server.tool(
    "generate_source_patch",
    "Generate a source code patch proposal and unified diff without writing to disk.",
    {
      projectId: z.string().min(1),
      relativePath: z.string().min(1),
      operations: z.array(z.record(z.string(), z.unknown())).min(1),
      originalTextHint: z.string().optional(),
    },
    async (args) => {
      const res = await callBridge<{
        patch: { patchId: string; unifiedDiff: string; projectId: string };
        approvalToken: string;
      }>("/api/source/propose-patch", { method: "POST", body: args });
      if (!res.ok || !res.data) return errResult(res.error ?? "Failed to generate patch");
      cachedPatches.set(res.data.patch.patchId, {
        unifiedDiff: res.data.patch.unifiedDiff,
        approvalToken: res.data.approvalToken,
        projectId: res.data.patch.projectId,
      });
      return okResult(res.data);
    },
  );

  // 27. preview_source_diff
  server.tool(
    "preview_source_diff",
    "Return the unified diff for a generated source patch proposal.",
    { patchId: z.string().min(1) },
    async ({ patchId }) => {
      const cached = cachedPatches.get(patchId);
      if (!cached) return errResult(`No cached source diff found for patchId "${patchId}".`);
      return okResult({ patchId, unifiedDiff: cached.unifiedDiff });
    },
  );

  // 28. apply_approved_source_patch
  server.tool(
    "apply_approved_source_patch",
    "Apply a developer-approved source patch using its explicit approval token.",
    {
      projectId: z.string().min(1),
      patchId: z.string().min(1),
      explicitApprovalToken: z.string().min(1),
    },
    async ({ projectId, patchId, explicitApprovalToken }) => {
      const res = await callBridge("/api/source/apply-patch", {
        method: "POST",
        body: { projectId, patchId, explicitApprovalToken, preserveUncommittedChanges: true },
      });
      if (!res.ok) return errResult(res.error ?? "Failed to apply source patch");
      return okResult(res.data);
    },
  );

  // 29. run_project_validation
  server.tool(
    "run_project_validation",
    "Run allowlisted project validation scripts (typecheck, lint, test, build) with explicit authorization.",
    {
      projectId: z.string().min(1),
      scripts: z.array(z.enum(["typecheck", "lint", "test", "build"])).default(["typecheck"]),
      authorizeValidationCommand: z.boolean(),
    },
    async ({ projectId, scripts, authorizeValidationCommand }) => {
      if (!authorizeValidationCommand) {
        return errResult("Explicit authorization (authorizeValidationCommand: true) is required.");
      }
      const res = await callBridge("/api/project/validate", {
        method: "POST",
        body: { projectId, scripts, authorizeValidationCommand },
      });
      if (!res.ok) return errResult(res.error ?? "Validation failed");
      return okResult(res.data);
    },
  );

  return server;
}

const isMain =
  typeof process !== "undefined" &&
  process.argv[1] &&
  (process.argv[1].endsWith("index.ts") || process.argv[1].endsWith("index.js"));

if (isMain) {
  const server = createWebMorphMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
