#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { createServer, SERVER_VERSION } from "./server.js";

async function main() {
  if (process.argv.includes("--version")) {
    console.log(SERVER_VERSION);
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
