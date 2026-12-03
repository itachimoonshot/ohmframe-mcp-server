# `@ohmframe/mcp-server`

`@ohmframe/mcp-server` is the Ohmframe Model Context Protocol (MCP) server. We built it so AI engineering agents (Claude Code, Cursor, Codex, and other MCP hosts) can call Ohmframe Release Brain tools—DFM analysis, should-cost estimation, tolerance stack-up, GD&T, FMEA, material selection, and standards lookup—backed by [ai.ohmframe.com](https://ai.ohmframe.com).

## How it works

```
your CAD file ──► ohmframe-step-features (local, no network) ──► feature JSON
                                                                    │
agent host ──stdio──► ohmframe-mcp ──HTTPS + ohm_ key──► ai.ohmframe.com ──► result + credits
```

- **Raw CAD never leaves your machine through this server.** `dfm_analyze` accepts **feature set v0** JSON only and validates it locally against the published JSON Schema (`<= 256 KB`, no unknown fields, unique feature IDs) before any HTTP request is sent.
- **Server-side enforcement.** The Ohmframe portal enforces key scopes, workspace egress policy (`local_only` / `summaries_only` / `cloud_full`), credit metering, and run receipts on every request.

## Prerequisites

1. **Node.js 20+** (`node -v`).
2. **An Ohmframe API key (`ohm_...`)** created in [ai.ohmframe.com/account](https://ai.ohmframe.com/account) (Pro MCP, Team, or Enterprise plan) with the scopes for the tools you want to call.
3. *(Recommended for DFM)* `ohmframe-step-features` to extract compact feature JSON locally from STEP files without uploading raw CAD.

## Quick start (connect your agent)

`@ohmframe/mcp-server` is published on npm (`v0.1.0`+) and runs directly via `npx -y @ohmframe/mcp-server` with Node.js 20+. For local source development, build this repository (`npm ci && npm run build`) and point your host at `node /path/to/ohmframe-mcp-server/dist/cli.js`.

### Claude Code

Run in your project directory:

```bash
claude mcp add ohmframe -e OHMFRAME_API_KEY=ohm_YOUR_API_KEY -- npx -y @ohmframe/mcp-server
```

Or save to `.mcp.json` in your project root (do not commit live keys):

```json
{
  "mcpServers": {
    "ohmframe": {
      "command": "npx",
      "args": ["-y", "@ohmframe/mcp-server"],
      "env": {
        "OHMFRAME_API_KEY": "ohm_YOUR_API_KEY"
      }
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global), then reload MCP servers in **Settings → Tools & MCP**:

```json
{
  "mcpServers": {
    "ohmframe": {
      "command": "npx",
      "args": ["-y", "@ohmframe/mcp-server"],
      "env": {
        "OHMFRAME_API_KEY": "ohm_YOUR_API_KEY"
      }
    }
  }
}
```

### Codex

Run:

```bash
codex mcp add ohmframe --env OHMFRAME_API_KEY=ohm_YOUR_API_KEY -- npx -y @ohmframe/mcp-server
```

Or add to `~/.codex/config.toml`:

```toml
[mcp_servers.ohmframe]
command = "npx"
args = ["-y", "@ohmframe/mcp-server"]

[mcp_servers.ohmframe.env]
OHMFRAME_API_KEY = "ohm_YOUR_API_KEY"
```

### CLI flags

```bash
npx -y @ohmframe/mcp-server --version
npx -y @ohmframe/mcp-server --help
```

See [docs/mcp-guide.md](docs/mcp-guide.md) for the complete install, scopes, and egress guide, and [docs/hosts.md](docs/hosts.md) for host-specific snippets and verification status.

## Tools

| Tool | Portal route | Credits | Key scope |
|---|---|---|---|
| `dfm_analyze` | `/api/dfm` | 3 | `brain:dfm` |
| `cost_estimate` | `/api/cost/estimate` | 2 | `brain:cost` |
| `tolerance_stackup` | `/api/tolerance` | 2 | `brain:tolerance` |
| `gdt_check` | `/api/gdt` | 2 | `brain:gdt` |
| `standards_lookup` | `/api/standards` | 1 | `brain:reference` |
| `material_select` | `/api/material` | 2 | `brain:reference` |
| `fmea_generate` | `/api/fmea` | 3 | `brain:fmea` |
| `patent_prior_art` | `/api/patent` | 3 | `brain:patent` (off unless `OHMFRAME_ENABLE_PATENT=1`) |
| `job_status` | `/api/jobs/:id` | 0 | `jobs:read` |

**Long tools** run as portal jobs (`gdt_check`, `standards_lookup`, `material_select`, `fmea_generate`, and `patent_prior_art`):

1. The server submits with `Prefer: respond-async`.
2. It polls the job and emits MCP `notifications/progress` updates when the host requests them.
3. It returns the finished result without hitting proxy timeouts (`524`).

If a job exceeds `OHMFRAME_JOB_TIMEOUT_MS`, the tool returns `job_pending` with `details.jobId`; call `job_status` later at no credit cost. Cancelling an in-flight tool call cancels the job and refunds its credits.

Re-checking unchanged input within 30 days is free. Every result includes `requestId` and `creditsRemaining`.

### Error codes

Failed calls return `isError: true` with a stable `error` code:

| Code | Meaning | Agent action |
|---|---|---|
| `missing_api_key` | `OHMFRAME_API_KEY` not set | Ask the user to configure an `ohm_` key |
| `unauthorized` | Key invalid, expired, revoked, or plan without API access | Tell the user; do not retry |
| `credits_exhausted` | Workspace out of credits (`details.needed`, `details.remaining`) | Stop and tell the user |
| `insufficient_scope` | Key lacks the tool's scope (`details.required`) | Ask the user for a key with that scope |
| `egress_policy` | Workspace policy refused the input (`details.mode`, `details.reason`) | Send feature JSON instead; do not retry raw CAD |
| `invalid_input` | Input failed local or portal validation (`problems`) | Fix the input |
| `rate_limited` | Too many calls (`retryAfterSeconds`) | Wait and retry once |
| `tool_unavailable` | Portal does not expose this tool yet | Skip it |
| `upstream_error`, `network_error` | Temporary portal/network error | Retry later; quote `requestId` if persistent |
| `job_pending` | Long job still running (`details.jobId`) | Call `job_status` later |
| `job_cancelled` | Job cancelled and refunded | Resubmit if still needed |

## Skill pack

`skills/ohmframe-release-brain/` ships the Release Brain skill (`SKILL.md` and examples). Copy the folder into your host's skills directory (for example `~/.claude/skills/` for Claude Code). `manifest.json` pins every file by SHA-256 and `npm run check:skills` verifies integrity in CI. After editing any skill file, regenerate the manifest with `node scripts/skill-manifest.mjs --write`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `OHMFRAME_API_KEY` | none | `ohm_` API key (Pro MCP, Team, or Enterprise plan) |
| `OHMFRAME_BASE_URL` | `https://ai.ohmframe.com` | Portal origin; must use `https://` except `localhost` / `127.0.0.1` |
| `OHMFRAME_EGRESS` | workspace setting | `summaries_only` or `local_only` to tighten egress for this machine |
| `OHMFRAME_PROJECT` | none | Project tag recorded on Ohmframe run receipts |
| `OHMFRAME_ENABLE_PATENT` | off | `1` registers `patent_prior_art` |
| `OHMFRAME_TIMEOUT_MS` | `120000` | Per-request HTTP timeout in milliseconds |
| `OHMFRAME_JOB_TIMEOUT_MS` | `600000` | Async job polling limit before returning `job_pending` |

## Versioning & Releases

We follow [Semantic Versioning 2.0.0](https://semver.org/) and maintain [CHANGELOG.md](CHANGELOG.md).

- **Git Flow:** `feature/*` → `develop`; `release/*` → `main` with a matching tag (`vX.Y.Z` or `release/X.Y.Z`).
- **Publishing:** `.github/workflows/publish.yml` verifies lint, typecheck, unit tests, build, skill manifest pins, license policy, dependency audit, stdio E2E, and tarball install before running `npm publish --provenance --access public` via GitHub OIDC (`id-token: write`).

## Development

```bash
npm ci
npm run lint && npm run typecheck && npm test
npm run build && npm run check:skills && npm run check:licenses
npm run test:e2e && npm run pack:check
```

- Node 20 and 22 are tested in CI.
- `schemas/feature-set.v0.schema.json` mirrors the portal's generated schema (`https://ai.ohmframe.com/api/schemas/feature-set.v0.json`).
- Licensed under [Apache-2.0](LICENSE). Shipped dependencies are gated by `npm run check:licenses` to permissive licenses only.
