#!/usr/bin/env node
// Start the built server over stdio, initialize, list tools, and check the result.
import { spawn } from "node:child_process";

const child = spawn(process.execPath, ["dist/cli.js"], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, OHMFRAME_API_KEY: "" } });
const send = (msg) => child.stdin.write(JSON.stringify(msg) + "\n");
let buf = "";
const timer = setTimeout(() => fail("timed out"), 10_000);

function fail(why) {
  console.error(`smoke test failed: ${why}`);
  child.kill();
  process.exit(1);
}

child.stdout.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    const msg = JSON.parse(line);
    if (msg.id === 1) {
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
      send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    } else if (msg.id === 2) {
      const names = msg.result.tools.map((t) => t.name);
      if (!names.includes("dfm_analyze") || names.includes("patent_prior_art")) fail(`unexpected tools ${names}`);
      console.log(`smoke test passed: ${names.length} tools (${names.join(", ")})`);
      clearTimeout(timer);
      child.kill();
    }
  }
});

send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } },
});
