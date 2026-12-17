# MCP Host Configuration & Verification

This guide documents how to connect `@ohmframe/mcp-server` to supported MCP hosts and tracks manual host verification runs for issue `#4`.

Never commit files containing a live `ohm_` API key to version control.

## Host Snippets

### Claude Code
- **Config location:** `.mcp.json` (project) or `claude mcp add`
- **Command:**
  ```bash
  claude mcp add ohmframe -e OHMFRAME_API_KEY=ohm_YOUR_API_KEY -e OHMFRAME_PROJECT=my-project -- npx -y @ohmframe/mcp-server
  ```
- **JSON (`.mcp.json`):**
  ```json
  {
    "mcpServers": {
      "ohmframe": {
        "command": "npx",
        "args": ["-y", "@ohmframe/mcp-server"],
        "env": {
          "OHMFRAME_API_KEY": "ohm_YOUR_API_KEY",
          "OHMFRAME_PROJECT": "my-project"
        }
      }
    }
  }
  ```

### Cursor
- **Config location:** `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global)
- **JSON:**
  ```json
  {
    "mcpServers": {
      "ohmframe": {
        "command": "npx",
        "args": ["-y", "@ohmframe/mcp-server"],
        "env": {
          "OHMFRAME_API_KEY": "ohm_YOUR_API_KEY",
          "OHMFRAME_PROJECT": "my-project"
        }
      }
    }
  }
  ```
- Reload MCP servers in **Settings → Tools & MCP**.

### Codex
- **Config location:** `~/.codex/config.toml` or `codex mcp add`
- **Command:**
  ```bash
  codex mcp add ohmframe --env OHMFRAME_API_KEY=ohm_YOUR_API_KEY --env OHMFRAME_PROJECT=my-project -- npx -y @ohmframe/mcp-server
  ```
- **TOML (`~/.codex/config.toml`):**
  ```toml
  [mcp_servers.ohmframe]
  command = "npx"
  args = ["-y", "@ohmframe/mcp-server"]

  [mcp_servers.ohmframe.env]
  OHMFRAME_API_KEY = "ohm_YOUR_API_KEY"
  OHMFRAME_PROJECT = "my-project"
  ```

### Prism (and generic stdio MCP hosts)
Configure a stdio MCP server with:
- **Command:** `npx`
- **Args:** `["-y", "@ohmframe/mcp-server"]`
- **Env:** `OHMFRAME_API_KEY=ohm_YOUR_API_KEY` (and optional `OHMFRAME_PROJECT`, `OHMFRAME_EGRESS`)

> `@ohmframe/mcp-server@0.1.0` is live on npm (`npx -y @ohmframe/mcp-server`). For local development from a git checkout, run `npm ci && npm run build` and point your host at `node /path/to/ohmframe-mcp-server/dist/cli.js`.

## Verification Matrix (Issue #4)

### Automated & Clean-Environment `npx` Verification

- **CI E2E (`npm run test:e2e`, Node 20 & 22):** Verified 15 scripted MCP stdio requests against a mocked portal — `tools/list` (8 tools), `dfm_analyze` smuggled-STEP local rejection (0 bytes sent), `dfm_analyze` feature-set v0 JSON + credits, `cost_estimate`, async `fmea_generate` with 2 progress notifications (no `524`), `job_pending` → `job_status` resume, and error mappings (`401` → `unauthorized`, `402` → `credits_exhausted`, `403` → `insufficient_scope`, `422` → `egress_policy`, `429` → `rate_limited`).
- **Clean-environment published npm check (`npx -y @ohmframe/mcp-server@0.1.0`, macOS arm64, 2026-12-03):** Verified `--version` (`0.1.0`), `--help`, stdio `initialize` (`protocolVersion: 2025-06-18`, `serverInfo.name: "ohmframe"`), `tools/list` (8 tools), and local `dfm_analyze` smuggled-STEP rejection (`invalid_input`, 0 bytes sent, 0 credits used) with clean env (`PATH`/`HOME`/`USER` only).

### Interactive Host Verification (Live Portal Key)

| Host | Version / Environment | `tools/list` | `dfm_analyze` (feature JSON) | `cost_estimate` | Long job progress | Notes |
|---|---|---|---|---|---|---|
| Clean `npx` stdio client | `@ohmframe/mcp-server@0.1.0` (Node 20/22/25) | PASS (8 tools) | PASS (local STEP guard + CI mocked portal) | PASS (CI mocked portal) | PASS (CI 2 progress notifications) | Verified via live `npx -y @ohmframe/mcp-server@0.1.0` + `npm run test:e2e` |
| Claude Code | `2.1.331` (config verified) | Automated via `npx` | Pending live-key interactive run | Pending live-key interactive run | Pending live-key interactive run | Use `claude mcp add ohmframe -e OHMFRAME_API_KEY=ohm_... -- npx -y @ohmframe/mcp-server` |
| Cursor | _manual GUI run_ | Automated via `npx` | Pending live-key interactive run | Pending live-key interactive run | Pending live-key interactive run | Configure `.cursor/mcp.json` or `~/.cursor/mcp.json` |
| Codex | _manual CLI run_ | Automated via `npx` | Pending live-key interactive run | Pending live-key interactive run | Pending live-key interactive run | Configure `~/.codex/config.toml` or `codex mcp add` |
| Prism | _manual host run_ | Automated via `npx` | Pending live-key interactive run | Pending live-key interactive run | Pending live-key interactive run | Generic stdio MCP configuration above |
