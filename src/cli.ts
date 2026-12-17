#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createServer, SERVER_VERSION } from "./server.js";

const HELP_TEXT = `ohmframe-mcp v${SERVER_VERSION} — Ohmframe MCP server (stdio)

Usage:
  npx -y @ohmframe/mcp-server
  ohmframe-mcp [--version | --help]

Environment variables:
  OHMFRAME_API_KEY         ohm_ API key from https://ai.ohmframe.com/account
  OHMFRAME_BASE_URL        Portal origin (default: https://ai.ohmframe.com)
  OHMFRAME_EGRESS          Optional egress cap: summaries_only | local_only
  OHMFRAME_PROJECT         Optional project tag recorded on portal receipts
  OHMFRAME_ENABLE_PATENT   Set to 1 to register patent_prior_art
  OHMFRAME_TIMEOUT_MS      Per-request HTTP timeout in ms (default: 120000)
  OHMFRAME_JOB_TIMEOUT_MS  Async job polling timeout in ms (default: 600000)

Docs: https://github.com/itachimoonshot/ohmframe-mcp-server#readme`;

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--version") || args.includes("-v")) {
    console.log(SERVER_VERSION);
    return;
  }
  if (args.includes("--help") || args.includes("-h")) {
    console.log(HELP_TEXT);
    return;
  }
  const config = loadConfig();
  // stdout carries the protocol; diagnostics go to stderr only, and never the key
  if (!config.apiKey) console.error("ohmframe-mcp: OHMFRAME_API_KEY is not set; tools will return missing_api_key.");
  const server = createServer(config);
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error(`ohmframe-mcp: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
