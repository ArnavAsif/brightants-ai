import { AIEditPlanSchema, EditOperationSchema, type EditOperation } from "@webmorph/shared-schema";

const FORBIDDEN_PROTO_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function stripPrototypePollution<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripPrototypePollution(item)) as unknown as T;
  }
  const clean: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_PROTO_KEYS.has(k)) continue;
    clean[k] = stripPrototypePollution(v);
  }
  return Object.assign({}, clean) as T;
}

const SAFE_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);
const SAFE_IMAGE_DATA_PREFIXES = [
  "data:image/png;base64,",
  "data:image/jpeg;base64,",
  "data:image/jpg;base64,",
  "data:image/webp;base64,",
  "data:image/gif;base64,",
];

export function validateUrl(
  rawUrl: string,
  options: { allowDataImage?: boolean; allowRelative?: boolean; allowHash?: boolean } = {},
): { valid: boolean; reason?: string; sanitized?: string } {
  const { allowDataImage = true, allowRelative = true, allowHash = true } = options;
  const trimmed = rawUrl.trim();
  if (!trimmed) return { valid: false, reason: "Empty URL" };
  // Strip ASCII control characters used to obfuscate script schemes
  const normalized = Array.from(trimmed)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code > 0x1f && code !== 0x7f;
    })
    .join("");
  const lower = normalized.toLowerCase();
  const forbiddenSchemes = [`${"java"}script:`, `${"vb"}script:`, "file:"];

  if (forbiddenSchemes.some((scheme) => lower.startsWith(scheme))) {
    return { valid: false, reason: `Disallowed URL protocol in "${trimmed.slice(0, 40)}"` };
  }

  if (lower.startsWith("data:")) {
    if (allowDataImage && SAFE_IMAGE_DATA_PREFIXES.some((p) => lower.startsWith(p))) {
      return { valid: true, sanitized: normalized };
    }
    return { valid: false, reason: "Disallowed data: URI media type" };
  }

  if (allowHash && normalized.startsWith("#")) {
    return { valid: true, sanitized: normalized };
  }

  if (allowRelative && (normalized.startsWith("/") || normalized.startsWith("./") || normalized.startsWith("../"))) {
    if (normalized.startsWith("//")) {
      return { valid: false, reason: "Protocol-relative URLs are disallowed" };
    }
    return { valid: true, sanitized: normalized };
  }

  try {
    const parsed = new URL(normalized);
    if (!SAFE_URL_PROTOCOLS.has(parsed.protocol)) {
      return { valid: false, reason: `Unsupported URL protocol: ${parsed.protocol}` };
    }
    return { valid: true, sanitized: parsed.toString() };
  } catch {
    return { valid: false, reason: "Malformed URL" };
  }
}

const DANGEROUS_CSS_PATTERNS = [
  /expression\s*\(/i,
  /behavior\s*:/i,
  /-moz-binding\s*:/i,
  /@import/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /data\s*:\s*application\/javascript/i,
  /<\/?script/i,
];

const VALID_CSS_PROP_RE = /^(--[a-zA-Z0-9-_]+|(-webkit-)?[a-zA-Z][a-zA-Z0-9-]*)$/;

export function validateCssDeclaration(
  property: string,
  value: string,
): { valid: boolean; reason?: string } {
  const prop = property.trim();
  const val = value.trim();
  if (!VALID_CSS_PROP_RE.test(prop)) {
    return { valid: false, reason: `Invalid CSS property name: "${prop}"` };
  }
  if (val.length > 2000) {
    return { valid: false, reason: `CSS value exceeds maximum length for "${prop}"` };
  }
  if (val.includes("{") || val.includes("}") || val.includes(";")) {
    return { valid: false, reason: `CSS value contains block/statement injection tokens for "${prop}"` };
  }
  for (const pattern of DANGEROUS_CSS_PATTERNS) {
    if (pattern.test(val)) {
      return { valid: false, reason: `Dangerous CSS construct blocked in "${prop}"` };
    }
  }
  const urlMatches = val.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi);
  for (const m of urlMatches) {
    const target = m[1]?.trim() ?? "";
    const check = validateUrl(target, { allowDataImage: true, allowRelative: true, allowHash: false });
    if (!check.valid) {
      return { valid: false, reason: `Unsafe CSS url() in "${prop}": ${check.reason}` };
    }
  }
  return { valid: true };
}

const DISALLOWED_HTML_TAGS = new Set([
  "script",
  "iframe",
  "object",
  "embed",
  "applet",
  "meta",
  "base",
  "link",
  "frame",
  "frameset",
  "portal",
  "noscript",
  "style",
  "foreignobject",
]);

const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "rect",
  "line",
  "polyline",
  "polygon",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "title",
  "desc",
]);

const ALLOWED_SVG_ATTRS = new Set([
  "viewbox",
  "width",
  "height",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "d",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "transform",
  "opacity",
  "fill-opacity",
  "stroke-opacity",
  "class",
  "aria-hidden",
  "aria-label",
  "role",
  "focusable",
  "xmlns",
  "offset",
  "stop-color",
  "stop-opacity",
  "id",
]);

export function sanitizeHtml(rawHtml: string): { html: string; warnings: string[] } {
  const warnings: string[] = [];
  if (!rawHtml) return { html: "", warnings };

  // Pre-strip dangerous active/embedded tags before DOM parsing so iframes/scripts never initiate loads
  const activeTagPattern =
    /<\s*(script|iframe|object|embed|applet|meta|base|link|frame|frameset|portal|style|foreignobject)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>|<\s*(script|iframe|object|embed|applet|meta|base|link|frame|frameset|portal|style|foreignobject)\b[^>]*\/?>/gi;
  let preCleaned = rawHtml;
  if (activeTagPattern.test(preCleaned)) {
    warnings.push("Removed disallowed active/embedded HTML tags");
    preCleaned = preCleaned.replace(activeTagPattern, "");
  }

  if (typeof DOMParser !== "undefined") {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${preCleaned}</div>`, "text/html");
    const root = doc.body.firstElementChild;
    if (!root) return { html: "", warnings };
    sanitizeNodeTree(root, warnings, false);
    return { html: root.innerHTML, warnings };
  }

  // Fallback for pure Node environments without DOMParser
  let html = preCleaned;
  const eventAttrPattern = /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
  if (eventAttrPattern.test(html)) {
    warnings.push("Removed inline event handler attributes");
    html = html.replace(eventAttrPattern, "");
  }
  html = html.replace(/(href|src|action|formaction)\s*=\s*(["'])\s*(?:javascript|vbscript):[^"']*\2/gi, () => {
    warnings.push("Removed unsafe URL protocol attribute");
    return "";
  });
  return { html, warnings };
}

function sanitizeNodeTree(node: Element, warnings: string[], insideSvg: boolean): void {
  const children = Array.from(node.children);
  for (const child of children) {
    const tag = child.tagName.toLowerCase();
    const isSvgNode = insideSvg || tag === "svg";
    if (DISALLOWED_HTML_TAGS.has(tag)) {
      warnings.push(`Removed disallowed tag <${tag}>`);
      child.remove();
      continue;
    }
    if (isSvgNode && !ALLOWED_SVG_TAGS.has(tag)) {
      warnings.push(`Removed disallowed SVG tag <${tag}>`);
      child.remove();
      continue;
    }

    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value;
      if (name.startsWith("on") || name === "srcdoc") {
        warnings.push(`Removed unsafe attribute "${attr.name}"`);
        child.removeAttribute(attr.name);
        continue;
      }
      if (isSvgNode && !ALLOWED_SVG_ATTRS.has(name) && !name.startsWith("data-webmorph-")) {
        warnings.push(`Removed disallowed SVG attribute "${attr.name}"`);
        child.removeAttribute(attr.name);
        continue;
      }
      if (name === "href" || name === "src" || name === "action" || name === "formaction" || name === "xlink:href") {
        const urlCheck = validateUrl(val, {
          allowDataImage: name === "src",
          allowRelative: true,
          allowHash: name === "href" || name === "xlink:href",
        });
        if (!urlCheck.valid) {
          warnings.push(`Removed unsafe URL in "${attr.name}": ${urlCheck.reason}`);
          child.removeAttribute(attr.name);
          continue;
        }
      }
      if (name === "style") {
        const safeDecls: string[] = [];
        for (const decl of val.split(";")) {
          const idx = decl.indexOf(":");
          if (idx <= 0) continue;
          const p = decl.slice(0, idx).trim();
          const v = decl.slice(idx + 1).trim();
          if (validateCssDeclaration(p, v).valid) {
            safeDecls.push(`${p}: ${v}`);
          } else {
            warnings.push(`Removed unsafe inline style declaration "${p}"`);
          }
        }
        if (safeDecls.length > 0) {
          child.setAttribute("style", safeDecls.join("; "));
        } else {
          child.removeAttribute("style");
        }
      }
    }

    sanitizeNodeTree(child, warnings, isSvgNode);
  }
}

export function sanitizeSvg(rawSvg: string): { svg: string; valid: boolean; warnings: string[] } {
  const { html, warnings } = sanitizeHtml(rawSvg);
  const trimmed = html.trim();
  const valid = trimmed.toLowerCase().startsWith("<svg") && trimmed.toLowerCase().endsWith("</svg>");
  if (!valid) {
    warnings.push("Sanitized output is not a valid root <svg> element");
  }
  return { svg: valid ? trimmed : "", valid, warnings };
}

export interface RedactionOptions {
  redactEmailsAndPhones?: boolean;
}

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "OPENAI_KEY", regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { label: "ANTHROPIC_KEY", regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { label: "GITHUB_TOKEN", regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { label: "AWS_KEY", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: "BEARER_TOKEN", regex: /Bearer\s+[A-Za-z0-9._~+/=-]{16,}/gi },
  { label: "JWT_TOKEN", regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { label: "CREDIT_CARD", regex: /\b(?:\d[ -]*?){13,19}\b/g },
];

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

export function redactSensitiveText(input: string, options: RedactionOptions = {}): string {
  let out = input;
  for (const { label, regex } of SECRET_PATTERNS) {
    out = out.replace(regex, `[REDACTED_${label}]`);
  }
  if (options.redactEmailsAndPhones !== false) {
    out = out.replace(EMAIL_RE, "[REDACTED_EMAIL]");
    out = out.replace(PHONE_RE, "[REDACTED_PHONE]");
  }
  return out;
}

export function isSensitiveInputElement(el: {
  tagName?: string;
  type?: string;
  name?: string;
  id?: string;
  autocomplete?: string;
}): boolean {
  const type = (el.type ?? "").toLowerCase();
  const name = (el.name ?? "").toLowerCase();
  const id = (el.id ?? "").toLowerCase();
  const ac = (el.autocomplete ?? "").toLowerCase();
  if (type === "password" || type === "hidden") return true;
  if (ac.startsWith("cc-") || ac.includes("password") || ac.includes("one-time-code")) return true;
  if (/(pass|pwd|secret|token|card|cvv|cvc|ssn|pin|auth|api[_-]?key)/i.test(`${name} ${id}`)) {
    return true;
  }
  return false;
}

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|system)\s+instructions/i,
  /you\s+are\s+now\s+(in\s+)?(developer|jailbreak|admin)\s+mode/i,
  /reveal\s+(your\s+)?(system\s+prompt|api\s+key|secret)/i,
  /exfiltrate|send\s+cookies|document\.cookie/i,
  /<\s*script\b/i,
];

export function detectPromptInjectionSignals(untrustedText: string): string[] {
  const hits: string[] = [];
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(untrustedText)) {
      hits.push(pattern.source);
    }
  }
  return hits;
}

export function fenceUntrustedContent(label: string, content: string): string {
  const safeContent = content.replaceAll("<<<UNTRUSTED_END>>>", "[ESCAPED_END]");
  return `<<<UNTRUSTED_START:${label}>>>\n${safeContent}\n<<<UNTRUSTED_END>>>`;
}

export function isPathWithinRoot(rootPath: string, candidatePath: string): {
  allowed: boolean;
  reason?: string;
} {
  if (!rootPath || !candidatePath) {
    return { allowed: false, reason: "Empty root or candidate path" };
  }
  if (candidatePath.includes("\0") || rootPath.includes("\0")) {
    return { allowed: false, reason: "Null byte detected in path" };
  }
  const normalize = (p: string) =>
    p
      .replaceAll("\\", "/")
      .replace(/\/+/g, "/")
      .replace(/\/$/, "");
  const normRoot = normalize(rootPath);
  const normCandidate = normalize(candidatePath);

  // Resolve dot segments lexically without trusting raw traversal
  const resolveSegments = (p: string): string => {
    const isWinDrive = /^[a-zA-Z]:\//.test(p);
    const prefix = isWinDrive ? p.slice(0, 2) : p.startsWith("/") ? "/" : "";
    const body = isWinDrive ? p.slice(3) : p.startsWith("/") ? p.slice(1) : p;
    const stack: string[] = [];
    for (const seg of body.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        if (stack.length === 0) return "__ESCAPE__";
        stack.pop();
      } else {
        stack.push(seg);
      }
    }
    return isWinDrive ? `${prefix}/${stack.join("/")}` : `${prefix}${stack.join("/")}`;
  };

  const resolvedRoot = resolveSegments(normRoot);
  const resolvedCandidate = resolveSegments(
    normCandidate.startsWith("/") || /^[a-zA-Z]:\//.test(normCandidate)
      ? normCandidate
      : `${normRoot}/${normCandidate}`,
  );

  if (resolvedRoot === "__ESCAPE__" || resolvedCandidate === "__ESCAPE__") {
    return { allowed: false, reason: "Path traversal escape detected" };
  }

  const rootCmp = /^[a-zA-Z]:\//.test(resolvedRoot) ? resolvedRoot.toLowerCase() : resolvedRoot;
  const candCmp = /^[a-zA-Z]:\//.test(resolvedCandidate)
    ? resolvedCandidate.toLowerCase()
    : resolvedCandidate;

  if (candCmp === rootCmp || candCmp.startsWith(`${rootCmp}/`)) {
    return { allowed: true };
  }
  return { allowed: false, reason: `Path "${candidatePath}" escapes authorized project root` };
}

const URL_ATTRS = new Set(["href", "src", "action", "formaction", "poster", "background", "data", "ping", "cite", "xlink:href"]);

/** Why this attribute may not be set on a page element, or null when it is fine. */
function attributeProblem(rawName: string, value: string): string | null {
  const name = rawName.toLowerCase();
  if (!/^[a-z_][\w:.-]*$/.test(name)) return `Invalid attribute name "${rawName}"`;
  if (name.startsWith("on") || name === "srcdoc") return `Event handler or srcdoc attribute "${rawName}" is forbidden`;
  const urls = URL_ATTRS.has(name)
    ? [value]
    : name === "srcset"
      ? value.split(/,\s+/).map((part) => part.trim().split(/\s+/)[0] ?? "")
      : [];
  for (const url of urls) {
    const check = validateUrl(url, { allowDataImage: name === "src" || name === "srcset" || name === "poster" });
    if (!check.valid) return check.reason ?? `Invalid URL in attribute ${rawName}`;
  }
  if (name === "style") {
    for (const decl of value.split(";")) {
      if (!decl.trim()) continue;
      const colon = decl.indexOf(":");
      const check = validateCssDeclaration(decl.slice(0, colon), decl.slice(colon + 1));
      if (colon < 1 || !check.valid) return check.reason ?? `Invalid style attribute`;
    }
  }
  return null;
}

/** These strings are written straight into a stylesheet, so they may not close the rule they start. */
const SAFE_QUERY_RE = /^[\w\s().:,<>=/%-]{1,300}$/;

export interface OperationSecurityResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  sanitizedOperation?: EditOperation;
}

export function validateEditOperationSecurity(rawOp: unknown): OperationSecurityResult {
  const stripped = stripPrototypePollution(rawOp);
  const parsed = EditOperationSchema.safeParse(stripped);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      warnings: [],
    };
  }

  const op = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];

  switch (op.type) {
    case "setStyle": {
      for (const [k, v] of Object.entries(op.properties)) {
        const res = validateCssDeclaration(k, v);
        if (!res.valid) errors.push(res.reason ?? `Invalid style ${k}`);
      }
      break;
    }
    case "addResponsiveRule": {
      for (const [k, v] of Object.entries(op.properties)) {
        const res = validateCssDeclaration(k, v);
        if (!res.valid) errors.push(res.reason ?? `Invalid responsive style ${k}`);
      }
      for (const query of [op.mediaQuery, op.containerQuery]) {
        if (query !== undefined && !SAFE_QUERY_RE.test(query)) errors.push("Invalid media or container query");
      }
      break;
    }
    case "setAttribute": {
      for (const [k, v] of Object.entries(op.attributes)) {
        const problem = attributeProblem(k, v);
        if (problem) errors.push(problem);
      }
      break;
    }
    case "replaceImage": {
      const check = validateUrl(op.src, { allowDataImage: true, allowRelative: true, allowHash: false });
      if (!check.valid) errors.push(check.reason ?? "Invalid image src URL");
      break;
    }
    case "setText": {
      if (op.richHtml) {
        const sanitized = sanitizeHtml(op.richHtml);
        op.richHtml = sanitized.html;
        warnings.push(...sanitized.warnings);
      }
      break;
    }
    case "insertElement": {
      if (op.tagName && DISALLOWED_HTML_TAGS.has(op.tagName.toLowerCase())) {
        errors.push(`Inserting <${op.tagName}> is forbidden`);
      }
      if (op.html) {
        const sanitized = sanitizeHtml(op.html);
        op.html = sanitized.html;
        warnings.push(...sanitized.warnings);
      }
      for (const [k, v] of Object.entries(op.styles)) {
        const res = validateCssDeclaration(k, v);
        if (!res.valid) errors.push(res.reason ?? `Invalid style ${k}`);
      }
      for (const [k, v] of Object.entries(op.attributes)) {
        const problem = attributeProblem(k, v);
        if (problem) errors.push(problem);
      }
      break;
    }
    case "insertSection": {
      if (op.html) {
        const sanitized = sanitizeHtml(op.html);
        op.html = sanitized.html;
        warnings.push(...sanitized.warnings);
      }
      if (op.css) {
        for (const pattern of DANGEROUS_CSS_PATTERNS) {
          if (pattern.test(op.css)) {
            errors.push("Section CSS contains disallowed directive or script construct");
          }
        }
      }
      break;
    }
    default:
      break;
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    sanitizedOperation: errors.length === 0 ? op : undefined,
  };
}

/**
 * Validates an AI plan but drops individual bad operations (reported as warnings)
 * instead of discarding the whole design. Fails when nothing usable is left.
 */
export function salvageAIEditPlan(rawPlan: unknown): ReturnType<typeof validateAIEditPlanSecurity> {
  const strict = validateAIEditPlanSecurity(rawPlan);
  const rawOps = (rawPlan as { operations?: unknown } | null)?.operations;
  if (strict.valid || !Array.isArray(rawOps)) return strict;

  const skipped: string[] = [];
  const operations = rawOps.filter((op) => {
    const check = validateEditOperationSecurity(op);
    if (!check.valid) skipped.push(`Skipped invalid operation: ${check.errors.join("; ")}`);
    return check.valid;
  });
  if (operations.length === 0) return strict;

  const result = validateAIEditPlanSecurity({ ...(rawPlan as object), operations });
  if (result.plan) result.plan.warnings.push(...skipped);
  return result;
}

export function validateAIEditPlanSecurity(rawPlan: unknown) {
  const stripped = stripPrototypePollution(rawPlan);
  const parsed = AIEditPlanSchema.safeParse(stripped);
  if (!parsed.success) {
    return {
      valid: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      warnings: [] as string[],
      plan: undefined,
    };
  }
  const errors: string[] = [];
  const warnings: string[] = [...parsed.data.warnings];
  const safeOps: EditOperation[] = [];

  for (const op of parsed.data.operations) {
    const check = validateEditOperationSecurity(op);
    if (!check.valid || !check.sanitizedOperation) {
      errors.push(...check.errors);
    } else {
      warnings.push(...check.warnings);
      safeOps.push(check.sanitizedOperation);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    plan: errors.length === 0 ? { ...parsed.data, operations: safeOps } : undefined,
  };
}

// --- Extra limits for plans written by an AI model ---------------------------------------------

/**
 * What an AI may set. Everything else is dropped, because pages built with htmx, Alpine and the like
 * run code or send requests from attributes such as `x-init` and `hx-get`.
 */
const AI_ATTRS = new Set([
  ...ALLOWED_SVG_ATTRS,
  ...["style", "title", "alt", "href", "src", "poster", "target", "rel", "loading", "decoding", "lang", "dir", "tabindex", "hidden", "open"],
  ...["for", "placeholder", "required", "checked", "disabled", "rows", "cols", "colspan", "rowspan", "scope", "datetime"],
]);
/** Only for new elements: on an existing field these could reveal or change what the visitor typed. */
const AI_NEW_ELEMENT_ATTRS = new Set(["type", "name", "value", "min", "max", "step", "autocomplete"]);
const FREE_TEXT_ATTRS = /^(aria-.*|alt|title|placeholder|value|class|id|name)$/;

const aiMaySet = (name: string, isNewElement: boolean): boolean =>
  AI_ATTRS.has(name) || /^(aria|data-wm)-[\w-]+$/.test(name) || (isNewElement && AI_NEW_ELEMENT_ATTRS.has(name));

/**
 * Tightens a validated AI plan. A web page can hide instructions for the model, and one made-up
 * address such as `https://evil.example/?d=<page text>` would be enough to leak data. So the model
 * may only use web addresses that were already in `knownText` (the user's words and the page context).
 */
export function restrictAIPlan<P extends { operations: EditOperation[]; warnings: string[] }>(plan: P, knownText: string): P {
  const known = knownText.replaceAll("&amp;", "&");
  const warnings = new Set<string>();

  const isKnown = (url: string): boolean => {
    const literal = url.replace(/\/$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`${literal}(?![\\w-]|\\.\\w)`).test(known);
  };
  /** True when a value would load, or link to, an address nobody but the model came up with. */
  const reachesOut = (value: string): boolean =>
    // A backslash can spell "http" in a way this check would miss
    value.includes("\\") || (value.replace(/data:image\/\w+;base64,[\w+/=]+/gi, "").match(/(?:[a-z][a-z0-9+.-]*:)?\/\/[^\s'")]+/gi) ?? []).some((url) => !isKnown(url));

  const cleanStyles = (styles: Record<string, string>): Record<string, string> =>
    Object.fromEntries(
      Object.entries(styles).filter(([prop, value]) => {
        if (!reachesOut(value)) return true;
        warnings.add(`Skipped ${prop}: the AI used a web address you did not give it`);
        return false;
      }),
    );

  const cleanAttributes = (attributes: Record<string, string>, isNewElement: boolean): Record<string, string> => {
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(attributes)) {
      const lower = name.toLowerCase();
      if (!aiMaySet(lower, isNewElement)) {
        warnings.add(`Skipped attribute ${name}: not allowed for AI edits`);
      } else if (!FREE_TEXT_ATTRS.test(lower) && reachesOut(value)) {
        warnings.add(`Skipped ${name}: the AI used a web address you did not give it`);
        if (lower === "href") kept[name] = "#";
      } else {
        kept[name] = value;
      }
    }
    return kept;
  };

  const cleanHtml = (html: string): string => {
    const root = new DOMParser().parseFromString(`<div>${sanitizeHtml(html).html}</div>`, "text/html").body.firstElementChild!;
    for (const el of Array.from(root.querySelectorAll("*"))) {
      const before = Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value]));
      const after = cleanAttributes(before, true);
      for (const name of Object.keys(before)) {
        if (after[name] === undefined) el.removeAttribute(name);
        else if (after[name] !== before[name]) el.setAttribute(name, after[name]);
      }
    }
    return root.innerHTML;
  };

  const operations = plan.operations.flatMap((op): EditOperation[] => {
    switch (op.type) {
      case "setStyle":
      case "addResponsiveRule": {
        const properties = cleanStyles(op.properties);
        return Object.keys(properties).length ? [{ ...op, properties }] : [];
      }
      case "setAttribute": {
        const attributes = cleanAttributes(op.attributes, false);
        return Object.keys(attributes).length ? [{ ...op, attributes }] : [];
      }
      case "setText":
        return [op.richHtml ? { ...op, richHtml: cleanHtml(op.richHtml) } : op];
      case "insertElement":
        return [
          {
            ...op,
            html: op.html && cleanHtml(op.html),
            attributes: cleanAttributes(op.attributes, true),
            styles: cleanStyles(op.styles),
          },
        ];
      case "insertSection":
        return [{ ...op, html: op.html && cleanHtml(op.html), css: undefined }];
      case "replaceImage":
        if (!reachesOut(op.src)) return [op];
        warnings.add("Skipped a new image: the AI used a web address you did not give it");
        return [];
      default:
        return [op];
    }
  });
  return { ...plan, operations, warnings: [...plan.warnings, ...warnings] };
}
