# ohmframe-mcp-server

`@ohmframe/mcp-server` is the Ohmframe MCP server. It gives AI agents (Claude Code, Cursor, Codex and other MCP hosts) DFM, should-cost, tolerance and engineering reference tools backed by the Ohmframe portal at `ai.ohmframe.com`.

Status: **pre-release (0.x)**. Not yet published to npm. Plan step **M-1** in the portal's `docs/platform-rebuild-action-plan.md`.

## How it works

```
your CAD file ──► ohmframe-step-features (local, no network) ──► feature JSON
                                                                    │
agent host ──stdio──► ohmframe-mcp ──HTTPS + ohm_ key──► ai.ohmframe.com ──► result + credits
```

- Raw CAD never leaves your machine through this server. `dfm_analyze` takes **feature set v0** JSON only. The server checks it locally against the published schema before sending (≤ 256 KB, no unknown fields).
- The portal enforces the same rules again: key scopes, workspace egress policy, credits and receipts.

## Tools

| Tool | Portal route | Credits | Key scope |
|---|---|---|---|
| `dfm_analyze` | `/api/dfm` (lands in portal step A-5) | 3 | `brain:dfm` |
| `cost_estimate` | `/api/cost/estimate` | 2 | `brain:cost` |
| `tolerance_stackup` | `/api/tolerance` | 2 | `brain:tolerance` |
| `gdt_check` | `/api/gdt` | 2 | `brain:gdt` |
| `standards_lookup` | `/api/standards` | 1 | `brain:reference` |
| `material_select` | `/api/material` | 2 | `brain:reference` |
| `fmea_generate` | `/api/fmea` | 3 | `brain:fmea` |
| `patent_prior_art` | `/api/patent` | 3 | `brain:patent` (off unless `OHMFRAME_ENABLE_PATENT=1`) |
| `job_status` | `/api/jobs/:id` | 0 | `jobs:read` |

**Long tools** run as portal jobs (portal A-7): `gdt_check`, `standards_lookup`, `material_select`, `fmea_generate` and `patent_prior_art`.

1. The server submits with `Prefer: respond-async`.
2. It polls the job and sends MCP progress notifications when the host asks for them.
3. It returns the result.

If the job outlives `OHMFRAME_JOB_TIMEOUT_MS`, the call returns `job_pending` with `details.jobId`; `job_status` picks it up later at no cost. Cancelling the tool call cancels the job, which refunds its credits.

Re-checking unchanged input within 30 days is free. Every result includes `requestId` and `creditsRemaining`.

### Errors

Failed calls return `isError: true` with one of these `error` codes:

| Code | Meaning | Agent should |
|---|---|---|
| `missing_api_key` | `OHMFRAME_API_KEY` not set | Tell the user |
| `unauthorized` | Key invalid, expired, revoked, or plan without API access | Tell the user; do not retry |
| `credits_exhausted` | Workspace out of credits (`details.needed`, `details.remaining`) | Stop and tell the user |
| `insufficient_scope` | Key lacks the tool's scope (`details.required`) | Tell the user |
| `egress_policy` | Workspace policy refused the input (`details.mode`, `details.reason`) | Send feature JSON instead; do not retry as is |
| `invalid_input` | Input failed validation (local `problems` or portal message) | Fix the input |
| `rate_limited` | Too many calls (`retryAfterSeconds`) | Wait, retry once |
| `tool_unavailable` | Portal does not offer this tool yet | Skip it |
| `upstream_error`, `network_error` | Temporary problem | Retry later |
| `job_pending` | Long job still running (`details.jobId`) | Call `job_status` later |
| `job_cancelled` | Job cancelled and refunded | Resubmit if still needed |

## Skill pack

`skills/ohmframe-release-brain/` is the Release Brain skill (plan M-3): `SKILL.md` plus examples. It teaches an agent to:

1. extract features locally with `uvx ohmframe-step-features`;
2. call `dfm_analyze` with the JSON;
3. report critical and major issues first, and say which rules need a person.

It never uploads raw CAD.

Copy the folder into your agent host's skills directory, for example `~/.claude/skills/` for Claude Code. `manifest.json` pins every file by SHA-256. `npm run check:skills` verifies the pins and fails CI on drift; after an intended edit, regenerate with `node scripts/skill-manifest.mjs --write`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `OHMFRAME_API_KEY` | none | `ohm_` key (Pro MCP, Team or Enterprise plan) |
| `OHMFRAME_BASE_URL` | `https://ai.ohmframe.com` | Portal origin; must be https except localhost |
| `OHMFRAME_EGRESS` | workspace setting | `summaries_only` or `local_only` to tighten egress for this machine |
| `OHMFRAME_PROJECT` | none | Project reference shown on receipts |
| `OHMFRAME_ENABLE_PATENT` | off | `1` registers `patent_prior_art` |
| `OHMFRAME_TIMEOUT_MS` | `120000` | Per-request timeout |
| `OHMFRAME_JOB_TIMEOUT_MS` | `600000` | How long a long tool waits for its job before returning `job_pending` |

Example host config (after publishing):

```json
{
  "mcpServers": {
    "ohmframe": {
      "command": "npx",
      "args": ["-y", "@ohmframe/mcp-server"],
      "env": { "OHMFRAME_API_KEY": "ohm_..." }
    }
  }
}
```

Until it is published, build locally and point the host at `node /path/to/ohmframe-mcp-server/dist/cli.js`.

## Development

```bash
npm ci
npm run lint && npm run typecheck && npm test
npm run build && node scripts/smoke.mjs
npm run check:licenses
```

- Node 20 and 22 are tested in CI.
- `schemas/feature-set.v0.schema.json` is a copy of the portal's generated schema. When the portal changes it, copy the new file here; the portal is the source of truth.
- Git Flow: `feature/*` → `develop`; `release/*` → `main` with a tag. npm publishing with provenance comes from `release/*` (plan M-5).
- License policy matches the portal's `docs/license-policy.md`: permissive licenses only for shipped dependencies.
