import fs from "node:fs";
import path from "node:path";
import { createTwoFilesPatch } from "diff";
import type {
  EditOperation,
  ElementFingerprint,
  SourceFilePatch,
  SourceMappingCandidate,
} from "@webmorph/shared-schema";
import { isPathWithinRoot } from "@webmorph/security-engine";
import { createId, stableHash } from "@webmorph/utils";

const SOURCE_EXTENSIONS = new Set([
  ".tsx",
  ".jsx",
  ".ts",
  ".js",
  ".vue",
  ".svelte",
  ".liquid",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".php",
]);

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  ".nuxt",
  ".output",
  ".wxt",
  "dist",
  "build",
  "coverage",
  ".turbo",
]);

export function detectProjectFramework(rootDir: string): {
  framework: string;
  confidence: number;
  packageManager: "pnpm" | "npm" | "yarn" | "bun" | "unknown";
} {
  let packageManager: "pnpm" | "npm" | "yarn" | "bun" | "unknown" = "unknown";
  if (fs.existsSync(path.join(rootDir, "pnpm-lock.yaml"))) packageManager = "pnpm";
  else if (fs.existsSync(path.join(rootDir, "yarn.lock"))) packageManager = "yarn";
  else if (fs.existsSync(path.join(rootDir, "bun.lockb"))) packageManager = "bun";
  else if (fs.existsSync(path.join(rootDir, "package-lock.json"))) packageManager = "npm";

  const pkgPath = path.join(rootDir, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if ("next" in deps) return { framework: "Next.js", confidence: 0.96, packageManager };
      if ("nuxt" in deps) return { framework: "Nuxt", confidence: 0.95, packageManager };
      if ("@angular/core" in deps) return { framework: "Angular", confidence: 0.95, packageManager };
      if ("svelte" in deps) return { framework: "Svelte", confidence: 0.94, packageManager };
      if ("vue" in deps) return { framework: "Vue", confidence: 0.94, packageManager };
      if ("react" in deps) return { framework: "React", confidence: 0.92, packageManager };
    } catch {
      // malformed package.json
    }
  }

  if (fs.existsSync(path.join(rootDir, "sections")) && fs.existsSync(path.join(rootDir, "layout", "theme.liquid"))) {
    return { framework: "Shopify Theme (Liquid)", confidence: 0.95, packageManager };
  }
  if (fs.existsSync(path.join(rootDir, "wp-config.php")) || fs.existsSync(path.join(rootDir, "functions.php"))) {
    return { framework: "WordPress", confidence: 0.9, packageManager };
  }
  if (fs.existsSync(path.join(rootDir, "artisan"))) {
    return { framework: "Laravel", confidence: 0.92, packageManager };
  }
  return { framework: "Static HTML/CSS/JS", confidence: 0.6, packageManager };
}

function walkSourceFiles(rootDir: string, maxFiles = 600): string[] {
  const files: string[] = [];
  const stack: string[] = [rootDir];

  while (stack.length > 0 && files.length < maxFiles) {
    const dir = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name) && !entry.name.startsWith(".")) {
          stack.push(path.join(dir, entry.name));
        }
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SOURCE_EXTENSIONS.has(ext)) {
          files.push(path.join(dir, entry.name));
        }
      }
    }
  }

  return files;
}

export function findSourceCandidates(
  rootDir: string,
  fingerprint: Partial<ElementFingerprint> & {
    sourceAnnotation?: string;
    componentHint?: string;
  },
  limit = 6,
): SourceMappingCandidate[] {
  const files = walkSourceFiles(rootDir);
  const candidates: SourceMappingCandidate[] = [];

  for (const filePath of files) {
    const check = isPathWithinRoot(rootDir, filePath);
    if (!check.allowed) continue;

    let content: string;
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > 512_000) continue;
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      continue;
    }

    const relativePath = path.relative(rootDir, filePath).replaceAll("\\", "/");
    let score = 0;
    const signals: string[] = [];
    let matchedLine: number | undefined;

    const findLine = (needle: string): number | undefined => {
      const idx = content.indexOf(needle);
      if (idx < 0) return undefined;
      return content.slice(0, idx).split("\n").length;
    };

    if (fingerprint.sourceAnnotation && relativePath.includes(fingerprint.sourceAnnotation)) {
      score += 0.55;
      signals.push(`explicit source annotation: ${fingerprint.sourceAnnotation}`);
    }

    if (fingerprint.id) {
      const idLine = findLine(`id="${fingerprint.id}"`) ?? findLine(`id='${fingerprint.id}'`);
      if (idLine) {
        score += 0.35;
        matchedLine = matchedLine ?? idLine;
        signals.push(`id="${fingerprint.id}" at line ${idLine}`);
      }
    }

    if (fingerprint.dataAttributes) {
      for (const [k, v] of Object.entries(fingerprint.dataAttributes)) {
        const line = findLine(`${k}="${v}"`) ?? findLine(`${k}='${v}'`);
        if (line) {
          score += 0.35;
          matchedLine = matchedLine ?? line;
          signals.push(`${k}="${v}" at line ${line}`);
          break;
        }
      }
    }

    if (fingerprint.textPreview && fingerprint.textPreview.trim().length >= 4) {
      const probe = fingerprint.textPreview.trim().slice(0, 48);
      const line = findLine(probe);
      if (line) {
        score += 0.32;
        matchedLine = matchedLine ?? line;
        signals.push(`text match "${probe.slice(0, 28)}" at line ${line}`);
      }
    }

    if (fingerprint.classTokens && fingerprint.classTokens.length > 0) {
      const matchedClasses = fingerprint.classTokens.filter((cls) => content.includes(cls));
      if (matchedClasses.length > 0) {
        const ratio = matchedClasses.length / fingerprint.classTokens.length;
        score += Number((0.25 * ratio).toFixed(2));
        matchedLine = matchedLine ?? findLine(matchedClasses[0]!);
        signals.push(`class tokens (${matchedClasses.slice(0, 3).join(", ")})`);
      }
    }

    if (fingerprint.componentHint && content.includes(fingerprint.componentHint)) {
      score += 0.25;
      signals.push(`component hint ${fingerprint.componentHint}`);
    }

    if (fingerprint.tagName && content.includes(`<${fingerprint.tagName}`)) {
      score += 0.08;
    }

    if (score >= 0.25) {
      const lines = content.split("\n");
      const snippetStart = Math.max(0, (matchedLine ?? 1) - 2);
      const snippet = lines.slice(snippetStart, snippetStart + 6).join("\n");
      const compMatch = content.match(/(?:export\s+(?:default\s+)?)?(?:function|const)\s+([A-Z][A-Za-z0-9_]+)/);

      candidates.push({
        filePath,
        relativePath,
        line: matchedLine,
        componentName: compMatch?.[1],
        confidence: Math.min(0.99, Number(score.toFixed(2))),
        signals,
        snippet,
      });
    }
  }

  return candidates.sort((a, b) => b.confidence - a.confidence).slice(0, limit);
}

export function generateSourcePatchProposal(options: {
  projectId: string;
  rootDir: string;
  relativePath: string;
  operations: EditOperation[];
  originalTextHint?: string;
  confidence?: number;
}): SourceFilePatch {
  const fullPath = path.resolve(options.rootDir, options.relativePath);
  const pathCheck = isPathWithinRoot(options.rootDir, fullPath);
  if (!pathCheck.allowed) {
    throw new Error(pathCheck.reason ?? "Path outside authorized project root");
  }

  const original = fs.readFileSync(fullPath, "utf8");
  let updated = original;
  const summaries: string[] = [];

  for (const op of options.operations) {
    if (op.type === "setText" && options.originalTextHint && updated.includes(options.originalTextHint)) {
      updated = updated.replace(options.originalTextHint, op.text);
      summaries.push(`Updated text to "${op.text}"`);
    } else if (op.type === "setStyle") {
      const stylePairs = Object.entries(op.properties)
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ");
      if (fullPath.endsWith(".css") || fullPath.endsWith(".scss")) {
        const selector = typeof op.target === "string" ? op.target : ".webmorph-updated";
        const decls = Object.entries(op.properties)
          .map(([k, v]) => `  ${k}: ${v};`)
          .join("\n");
        updated = `${updated.trimEnd()}\n\n/* BrightAnts AI patch */\n${selector} {\n${decls}\n}\n`;
        summaries.push(`Appended CSS rule for ${selector}`);
      } else if (options.originalTextHint && updated.includes(options.originalTextHint)) {
        const comment = fullPath.endsWith(".html")
          ? `<!-- BrightAnts AI style update: ${stylePairs} -->\n`
          : `{/* BrightAnts AI style update: ${stylePairs} */}\n`;
        updated = updated.replace(options.originalTextHint, `${comment}${options.originalTextHint}`);
        summaries.push(`Annotated style update (${stylePairs})`);
      }
    } else if (op.type === "replaceImage" && options.originalTextHint && updated.includes(options.originalTextHint)) {
      updated = updated.replace(options.originalTextHint, op.src);
      summaries.push(`Replaced image source with ${op.src}`);
    }
  }

  const unifiedDiff = createTwoFilesPatch(
    `a/${options.relativePath}`,
    `b/${options.relativePath}`,
    original,
    updated,
    "Original",
    "Proposed",
  );

  return {
    patchId: createId("patch"),
    projectId: options.projectId,
    relativePath: options.relativePath.replaceAll("\\", "/"),
    originalContentHash: stableHash(original),
    unifiedDiff,
    proposedContent: updated,
    summary: summaries.join("; ") || "No direct deterministic text/style diff matched; manual review needed",
    confidence: options.confidence ?? 0.75,
    isInferred: summaries.length === 0,
    approved: false,
  };
}
