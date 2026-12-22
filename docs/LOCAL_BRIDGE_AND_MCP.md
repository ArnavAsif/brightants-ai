# BrightAnts AI — Local Bridge & MCP Server Integration

## Local Development Bridge (`apps/local-bridge`)

The local bridge connects approved browser edits back to an explicitly authorized local repository:

1. Binds strictly to `127.0.0.1:4319`.
2. Requires one-time secret pairing (`POST /pair`) issuing an expiring Bearer token (30 min TTL).
3. Rejects all origins other than `chrome-extension://`, `http://127.0.0.1:*`, and `http://localhost:*`.
4. Canonicalizes every file path and verifies `fs.realpathSync` containment within registered project roots to prevent path traversal (`../`) and symlink escapes.
5. Requires an explicit per-patch `approvalToken` (`POST /api/source/apply-patch`), checks file hash integrity to avoid overwriting uncommitted developer edits (`HTTP 409`), and stores exact backups for one-click rollback (`POST /api/source/rollback`).
6. Validation commands (`POST /api/project/validate`) require `authorizeValidationCommand: true` and are restricted strictly to allowlisted scripts (`typecheck`, `lint`, `test`, `build`).

## MCP Server (`apps/mcp-server`)

The BrightAnts AI MCP server exposes **29 typed tools** over `stdio` for Codex, Claude Code, Gemini CLI, and VS Code MCP clients.

### Client Configuration Example

```json
{
  "mcpServers": {
    "webmorph-ai": {
      "command": "node",
      "args": ["D:/chrome extentions/webmorph-ai/apps/mcp-server/dist/index.js"],
      "env": {
        "WEBMORPH_BRIDGE_URL": "http://127.0.0.1:4319",
        "WEBMORPH_BRIDGE_TOKEN": "<paired-token>"
      }
    }
  }
}
```

### Tool Access Separation

- **Read-Only Inspection (15 tools)**: `get_connection_status`, `list_connected_tabs`, `get_active_website`, `get_page_context`, `get_selected_element`, `get_element_styles`, `get_element_structure`, `get_design_system`, `inspect_layout`, `get_pending_changes`, `get_change_history`, `capture_screenshot`, `export_changes`, `find_source_component`, `preview_source_diff`.
- **Browser Mutation (10 tools)**: `select_element`, `apply_style_patch`, `apply_text_patch`, `insert_element`, `insert_icon`, `insert_section`, `apply_responsive_patch`, `preview_changes`, `undo_changes`, `redo_changes`.
- **Authorized Source Sync (4 tools)**: `connect_local_project`, `generate_source_patch`, `apply_approved_source_patch`, `run_project_validation`.
