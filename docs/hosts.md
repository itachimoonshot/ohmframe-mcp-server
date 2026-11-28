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

> Before `@ohmframe/mcp-server` is published to npm, point any host at `node /path/to/ohmframe-mcp-server/dist/cli.js` after running `npm ci && npm run build`.

## Manual Host Verification Matrix (Issue #4)

| Host | Version tested | `tools/list` | `dfm_analyze` (feature JSON) | `cost_estimate` | Long job progress | Notes / Screenshot |
|---|---|---|---|---|---|---|
| Claude Code | _pending npm publish_ | — | — | — | — | Automated stdio E2E green in CI (`npm run test:e2e`) |
| Cursor | _pending npm publish_ | — | — | — | — | Automated stdio E2E green in CI (`npm run test:e2e`) |
| Codex | _pending npm publish_ | — | — | — | — | Automated stdio E2E green in CI (`npm run test:e2e`) |
| Prism | _pending npm publish_ | — | — | — | — | Automated stdio E2E green in CI (`npm run test:e2e`) |
