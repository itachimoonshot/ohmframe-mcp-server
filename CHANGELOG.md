# Changelog

All notable changes to `@ohmframe/mcp-server` are documented in this file.

This project adheres to [Semantic Versioning 2.0.0](https://semver.org/) and uses the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

## SemVer Policy

- **0.x (pre-1.0):** Minor bumps (`0.x.0`) may introduce breaking changes to tool schemas or CLI flags; patch bumps (`0.x.y`) are backwards-compatible fixes and non-breaking additions.
- **1.0+:** Major bumps (`X.0.0`) for breaking changes to MCP tool names, required arguments, error code vocabulary, or CLI flags; minor bumps (`X.Y.0`) for new tools or optional parameters; patch bumps (`X.Y.Z`) for fixes and documentation updates.
- **Supported Node.js versions:** Active LTS releases (currently Node `>=20`). Dropping an EOL Node version requires at least a minor bump during `0.x` and a major bump at `1.0+`.

## [Unreleased]

### Added
- Scripted end-to-end stdio MCP test suite (`npm run test:e2e` / `scripts/e2e.mjs`) covering tool discovery, `dfm_analyze` with feature-set v0 JSON, local refusal of smuggled raw STEP (0 bytes sent), `cost_estimate`, async jobs with progress notifications, `job_pending` → `job_status` resume, and portal error mappings (`401`, `402`, `403`, `422`, `429`).
- Packaging and clean-install verification script (`npm run pack:check` / `scripts/pack-check.mjs`) validating `npm pack --dry-run`, LF CLI shebang, TypeScript `.d.ts` declarations, and clean tarball installation.
- GitHub Actions release workflow (`.github/workflows/publish.yml`) configured for `npm publish --provenance --access public` on `v*.*.*` and `release/*` tags (plus dry-run `workflow_dispatch`).
- `--help` / `-h` and `-v` flags in `ohmframe-mcp` CLI, dynamic `SERVER_VERSION` loaded from `package.json`, and host setup documentation (`docs/hosts.md`).
- Apache-2.0 `LICENSE` and public npm package metadata (`exports`, `types`, `repository`, `publishConfig`).

## [0.1.0] - 2026-11-21

### Added
- Initial `@ohmframe/mcp-server` stdio MCP server exposing Ohmframe Release Brain tools (`dfm_analyze`, `cost_estimate`, `tolerance_stackup`, `gdt_check`, `standards_lookup`, `material_select`, `fmea_generate`, opt-in `patent_prior_art`, and `job_status`).
- Local JSON Schema validation for `feature-set.v0` (≤ 256 KB, no raw CAD, unique feature IDs).
- Asynchronous portal job polling (`Prefer: respond-async`) with MCP progress notifications and cancellation refunds.
- Hash-pinned Release Brain skill pack (`skills/ohmframe-release-brain/`).
