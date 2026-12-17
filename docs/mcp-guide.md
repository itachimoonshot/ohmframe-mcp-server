# Ohmframe MCP Server (`@ohmframe/mcp-server`) — Setup, Scopes & Egress Guide

`@ohmframe/mcp-server` connects any stdio Model Context Protocol (MCP) host — Claude Code, Cursor, Codex, Prism, or custom agents — to Ohmframe's Release Brain tools at `https://ai.ohmframe.com` without ever uploading raw CAD files.

## 1. Install & Verify

Requires **Node.js 20+** and an Ohmframe workspace API key (`ohm_...`) from `https://ai.ohmframe.com/account` (Pro MCP, Team, or Enterprise plan).

```bash
# Verify the published npm package in a clean environment
npx -y @ohmframe/mcp-server --version
npx -y @ohmframe/mcp-server --help
```

*(Optional, recommended for STEP DFM)* Install `ohmframe-step-features` locally so your agent extracts compact `feature-set.v0` JSON offline on your machine before calling `dfm_analyze`.

## 2. Add to Your MCP Host

Never commit live `ohm_` keys to git. Pass `OHMFRAME_API_KEY` through your host's local MCP config or environment.

### Claude Code
```bash
claude mcp add ohmframe \
  -e OHMFRAME_API_KEY=ohm_YOUR_API_KEY \
  -e OHMFRAME_PROJECT=my-project \
  -- npx -y @ohmframe/mcp-server
```

### Cursor (`.cursor/mcp.json` or `~/.cursor/mcp.json`)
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

### Codex (`~/.codex/config.toml`)
```toml
[mcp_servers.ohmframe]
command = "npx"
args = ["-y", "@ohmframe/mcp-server"]

[mcp_servers.ohmframe.env]
OHMFRAME_API_KEY = "ohm_YOUR_API_KEY"
OHMFRAME_PROJECT = "my-project"
```

### Generic stdio Host (Prism, etc.)
- **Command:** `npx`
- **Args:** `["-y", "@ohmframe/mcp-server"]`
- **Env:** `OHMFRAME_API_KEY=ohm_YOUR_API_KEY`, optional `OHMFRAME_PROJECT`, `OHMFRAME_EGRESS`

See [docs/hosts.md](hosts.md) for host-specific details and verification status.

## 3. API Key Scopes & Tool Credit Weights

Grant only the scopes your workflow needs when creating an `ohm_` key at `https://ai.ohmframe.com/account`:

| Tool | Required Scope | Credits | Execution Mode |
|---|---|---|---|
| `dfm_analyze` | `brain:dfm` | 3 | Synchronous (feature-set v0 JSON only) |
| `cost_estimate` | `brain:cost` | 2 | Synchronous |
| `tolerance_stackup` | `brain:tolerance` | 2 | Synchronous |
| `gdt_check` | `brain:gdt` | 2 | Async job (`Prefer: respond-async` + progress) |
| `standards_lookup` | `brain:reference` | 1 | Async job (`Prefer: respond-async` + progress) |
| `material_select` | `brain:reference` | 2 | Async job (`Prefer: respond-async` + progress) |
| `fmea_generate` | `brain:fmea` | 3 | Async job (`Prefer: respond-async` + progress) |
| `patent_prior_art` | `brain:patent` | 3 | Async job (opt-in: requires `OHMFRAME_ENABLE_PATENT=1`) |
| `job_status` | `jobs:read` | 0 | Poll an in-flight async job by `jobId` |

Re-checking identical input within 30 days is free. Every response includes `requestId` and `creditsRemaining`.

## 4. Egress Policy & Zero-Raw-CAD Guarantee

1. **Local schema enforcement:** `dfm_analyze` validates inputs locally against `schemas/feature-set.v0.schema.json` (`<= 256 KB`, strict `additionalProperties: false`, unique feature IDs). Smuggled STEP/IGES/Parasolid blobs are rejected locally (`invalid_input`) with **0 bytes sent** and **0 credits charged**.
2. **Workspace egress policy:** Enforced server-side per workspace (`local_only`, `summaries_only`, `cloud_full`).
3. **Client-side tightening (`OHMFRAME_EGRESS`):** Set `OHMFRAME_EGRESS=summaries_only` or `OHMFRAME_EGRESS=local_only` to enforce an equal-or-stricter cap on a specific machine.
4. **HTTPS-only transport:** `OHMFRAME_BASE_URL` defaults to `https://ai.ohmframe.com`; non-HTTPS URLs are refused except `localhost` / `127.0.0.1` for local development.

## 5. Long-Running Jobs & Error Handling

- Long tools submit with `Prefer: respond-async`, poll the portal job endpoint, and emit MCP `notifications/progress` frames so hosts never hit proxy timeouts (`524`).
- If a job runs longer than `OHMFRAME_JOB_TIMEOUT_MS` (default `600000` ms), the tool returns `job_pending` with `details.jobId`; resume later via `job_status` (0 credits).
- Cancelling an in-flight call cancels the portal job and refunds its credits.
- Structured errors (`missing_api_key`, `unauthorized`, `credits_exhausted`, `insufficient_scope`, `egress_policy`, `invalid_input`, `rate_limited`, `tool_unavailable`, `job_pending`, `job_cancelled`) return `isError: true` with machine-readable recovery hints.
