# BrightAnts AI — Testing, Verification & Troubleshooting

## Automated Verification Commands

```bash
pnpm install              # Install all 24 workspace packages & apps
pnpm build                # Build all packages, API, dashboard, bridge, MCP, and MV3 extension
pnpm typecheck            # Strict TypeScript check across all workspaces
pnpm lint                 # ESLint 10 security & quality rules (forbids eval, new Function, script URLs)
pnpm test                 # Unit & integration tests (Vitest + happy-dom + fake-indexeddb)
pnpm test:compatibility   # Universal Website Compatibility Test Lab suite
pnpm test:security        # XSS, SVG, CSS injection, prototype pollution, PII redaction & path traversal tests
pnpm test:performance     # 1,500-node DOM latency benchmarks & observer cleanup checks
pnpm test:e2e             # Playwright Chromium MV3 extension E2E & visual regression tests
pnpm verify:versions      # Verify version consistency across all apps & manifest
pnpm package:extension    # Package validated MV3 Chrome Web Store ZIP
```

## Troubleshooting

- **PowerShell script execution blocked on Windows**: Invoke `pnpm.cmd` instead of `pnpm` or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- **Content script disconnected after extension reload**: Refresh the target tab or click **Edit** again; the MV3 service worker automatically re-injects the isolated content script.
- **Framework re-render conflict notice**: If a React/Vue app overwrites a live patched element 3 times within 2 seconds, WebMorph pauses that binding safely to prevent infinite mutation loops. Use Source Sync to edit the underlying component instead.
- **MCP server reports disconnected bridge**: Start the local bridge with `pnpm --filter @webmorph/local-bridge dev` and export `WEBMORPH_BRIDGE_TOKEN`.
