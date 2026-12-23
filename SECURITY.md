# Tweako AI: Security

For what was found and fixed in 0.5.0, and how API keys are handled, see [docs/SECURITY_AUDIT.md](./docs/SECURITY_AUDIT.md). The privacy policy is [apps/website/public/privacy.html](./apps/website/public/privacy.html).

## Core Security Controls

- **Zero Arbitrary Code Execution**: Tweako AI never invokes `eval()`, `new Function()`, `setTimeout(string)`, or remote script loading. All extension logic is bundled locally per Chrome Manifest V3 rules.
- **Structured AI Protocol**: AI responses are treated as untrusted data. Only Zod-validated structured editing operations pass into the security engine and patch engine.
- **XSS & Injection Prevention**:
  - HTML insertions strip `<script>`, `<iframe>`, `<object>`, `<embed>`, `<meta>`, `<base>`, `<form action="javascript:">`, inline `on*` handlers, and dangerous URL protocols (`javascript:`, `vbscript:`, unsafe `data:`).
  - SVG insertions restrict tags/attributes to a safe presentation allowlist and forbid `<script>`, `<foreignObject>`, and event handlers.
  - CSS declarations block `expression()`, `behavior:`, `-moz-binding`, `@import`, and `url(javascript:...)`.
  - Prototype pollution keys (`__proto__`, `constructor`, `prototype`) are stripped from all external payloads.
- **Prompt Injection Defense**: All DOM text, attributes, comments, and ARIA labels are sanitized and fenced inside explicit untrusted-data boundaries before reaching an LLM.
- **Sensitive Data Redaction**: Passwords, credit card patterns, bearer tokens, API keys, emails/phones (configurable), and `input[type="password"]` / `autocomplete="cc-*"` values are redacted before leaving the browser.
- **Local Bridge Isolation**:
  - Binds exclusively to `127.0.0.1`.
  - Requires short-lived pairing tokens and explicit allowlisted origins.
  - Canonicalizes paths (`path.resolve` + realpath boundary check) to block path traversal (`../`) and symlink escapes.
  - Requires explicit separate confirmation for destructive file operations or terminal validation commands.

## Reporting Vulnerabilities

Document or report security findings via the project issue tracker or maintainer contact. Never disclose active exploit tokens or user credentials in public reports.
