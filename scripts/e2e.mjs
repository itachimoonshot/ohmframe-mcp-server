#!/usr/bin/env node
/**
 * M-4 end-to-end MCP client test over real stdio against a local mock portal.
 *
 * Verifies:
 * - tools/list (default tool set, credit costs, patent_prior_art gated off)
 * - dfm_analyze with valid feature-set v0 JSON (Authorization, X-Ohmframe-Egress, X-Ohmframe-Project)
 * - Zero raw STEP bytes leave the machine when STEP text is smuggled into dfm_analyze
 * - cost_estimate round-trip with creditsRemaining & requestId
 * - Long async tool (fmea_generate): Prefer: respond-async -> 202 -> poll -> MCP progress -> result (no 524)
 * - job_pending -> job_status free resume
 * - Error paths: revoked key (401 -> unauthorized), credits exhausted (402), insufficient scope / cancelled sub (403),
 *   egress policy (422), usage/rate limit (429 with retryAfterSeconds)
 * - Never echoes OHMFRAME_API_KEY in stdout, stderr, or tool results
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cliPath = path.join(repoRoot, "dist", "cli.js");
const exampleFeatureSet = JSON.parse(
  readFileSync(path.join(repoRoot, "schemas", "examples", "bracket.feature-set.json"), "utf8")
);

const VALID_KEY = `ohm_${"e2".repeat(32)}`;
const REVOKED_KEY = `ohm_${"00".repeat(32)}`;
const NO_SUB_KEY = `ohm_${"11".repeat(32)}`;
const NO_CREDITS_KEY = `ohm_${"22".repeat(32)}`;
const RATE_LIMITED_KEY = `ohm_${"33".repeat(32)}`;
const EGRESS_BLOCK_KEY = `ohm_${"44".repeat(32)}`;

const receivedRequests = [];
const jobPolls = new Map();

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) return resolve({ raw, json: null });
      try {
        resolve({ raw, json: JSON.parse(raw) });
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "X-Request-Id": `req-${receivedRequests.length}`,
    ...headers,
  });
  res.end(JSON.stringify(body));
}

const portal = createHttpServer(async (req, res) => {
  const { raw, json } = await readJson(req);
  const auth = req.headers.authorization ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";

  receivedRequests.push({
    method: req.method,
    url: req.url,
    headers: req.headers,
    raw,
    json,
  });

  // Assert raw STEP never arrives at the portal
  if (raw.includes("ISO-10303-21")) {
    return sendJson(res, 422, { error: "egress_policy", mode: "summaries_only", reason: "raw_cad_detected" });
  }

  if (token === REVOKED_KEY) {
    return sendJson(res, 401, { error: "API key has been revoked" });
  }
  if (token === NO_CREDITS_KEY) {
    return sendJson(
      res,
      402,
      { error: "credits_exhausted", needed: 2, remaining: 0 },
      { "X-Ohmframe-Credits-Remaining": "0" }
    );
  }
  if (token === NO_SUB_KEY) {
    return sendJson(res, 403, { error: "insufficient_scope", required: ["brain:cost"] });
  }
  if (token === RATE_LIMITED_KEY) {
    return sendJson(res, 429, { error: "Rate limit exceeded", retryAfter: 15 }, { "Retry-After": "15" });
  }
  if (token === EGRESS_BLOCK_KEY) {
    return sendJson(res, 422, { error: "egress_policy", mode: "local_only", reason: "workspace_local_only" });
  }
  if (token !== VALID_KEY) {
    return sendJson(res, 401, { error: "Unauthorized" });
  }

  if (req.method === "POST" && req.url === "/api/dfm") {
    return sendJson(
      res,
      200,
      {
        success: true,
        processDetected: json?.process ?? "cnc_machining",
        overallScore: 88,
        ruleResults: [{ ruleId: "CNC-001", status: "pass" }],
      },
      { "X-Ohmframe-Credits-Remaining": "497" }
    );
  }

  if (req.method === "POST" && req.url === "/api/cost/estimate") {
    return sendJson(
      res,
      200,
      {
        success: true,
        processLabel: "CNC Machining",
        estimate: { unitCost: { total: 18.5 }, quantity: json?.quantity ?? 100, totalCost: 1850 },
      },
      { "X-Ohmframe-Credits-Remaining": "495" }
    );
  }

  if (req.method === "POST" && req.url === "/api/fmea") {
    assert.equal(req.headers.prefer, "respond-async", "long tool must send Prefer: respond-async");
    const slow = json?.productName === "SlowPump";
    const jobId = slow ? "job_slow_1" : "job_fmea_1";
    jobPolls.set(jobId, 0);
    return sendJson(
      res,
      202,
      {
        success: true,
        jobId,
        state: "working",
        statusUrl: `/api/jobs/${jobId}`,
        pollIntervalMs: 1000,
      },
      { "X-Ohmframe-Credits-Remaining": "492" }
    );
  }

  if (req.method === "GET" && req.url === "/api/jobs/job_fmea_1") {
    const count = (jobPolls.get("job_fmea_1") ?? 0) + 1;
    jobPolls.set("job_fmea_1", count);
    if (count < 2) {
      return sendJson(res, 200, { jobId: "job_fmea_1", state: "working" });
    }
    return sendJson(res, 200, {
      jobId: "job_fmea_1",
      state: "completed",
      result: { success: true, failureModes: [{ id: "FM-1", rpn: 120 }] },
    });
  }

  if (req.method === "GET" && req.url === "/api/jobs/job_slow_1") {
    const count = (jobPolls.get("job_slow_1") ?? 0) + 1;
    jobPolls.set("job_slow_1", count);
    if (count <= 2) {
      return sendJson(res, 200, { jobId: "job_slow_1", state: "working" });
    }
    return sendJson(res, 200, {
      jobId: "job_slow_1",
      state: "completed",
      result: { success: true, resumed: true },
    });
  }

  return sendJson(res, 404, { error: "not_found" });
});

async function withMcpClient(envOverrides, fn) {
  let stderr = "";
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cliPath],
    stderr: "pipe",
    env: {
      ...process.env,
      OHMFRAME_BASE_URL: baseUrl,
      OHMFRAME_API_KEY: VALID_KEY,
      OHMFRAME_EGRESS: "summaries_only",
      OHMFRAME_PROJECT: "e2e-bracket",
      OHMFRAME_TIMEOUT_MS: "5000",
      OHMFRAME_JOB_TIMEOUT_MS: "10000",
      ...envOverrides,
    },
  });
  transport.stderr?.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  const client = new Client({ name: "ohmframe-e2e", version: "0.1.0" });
  await client.connect(transport);
  try {
    await fn(client, () => stderr);
  } finally {
    await client.close();
    const key = envOverrides.OHMFRAME_API_KEY ?? VALID_KEY;
    if (key) {
      assert.equal(stderr.includes(key), false, "stderr must never contain OHMFRAME_API_KEY");
    }
  }
}

await new Promise((resolve) => portal.listen(0, "127.0.0.1", resolve));
const { port } = portal.address();
const baseUrl = `http://127.0.0.1:${port}`;

try {
  // 1. Main happy path + raw STEP refusal + async job progress
  await withMcpClient({}, async (client) => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(names.includes("dfm_analyze"), "dfm_analyze listed");
    assert.ok(names.includes("cost_estimate"), "cost_estimate listed");
    assert.ok(names.includes("fmea_generate"), "fmea_generate listed");
    assert.ok(names.includes("job_status"), "job_status listed");
    assert.ok(!names.includes("patent_prior_art"), "patent_prior_art gated off by default");
    console.log(`ok: tools/list (${names.length} tools)`);

    // Smuggled raw STEP must be rejected locally BEFORE any network request
    const beforeStep = receivedRequests.length;
    const smuggled = await client.callTool({
      name: "dfm_analyze",
      arguments: {
        featureSet: {
          ...exampleFeatureSet,
          rawStep: "ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;",
        },
      },
    });
    assert.equal(smuggled.isError, true);
    assert.equal(smuggled.structuredContent?.error, "invalid_input");
    assert.equal(receivedRequests.length, beforeStep, "no HTTP request may be sent for invalid/raw-STEP payload");
    console.log("ok: dfm_analyze rejected smuggled raw STEP locally (0 bytes sent)");

    // Valid feature JSON reaches /api/dfm with auth + egress + project headers
    const dfm = await client.callTool({
      name: "dfm_analyze",
      arguments: { featureSet: exampleFeatureSet, process: "cnc_machining" },
    });
    assert.ok(!dfm.isError, `dfm_analyze failed: ${JSON.stringify(dfm)}`);
    assert.equal(dfm.structuredContent?.creditsRemaining, 497);
    assert.ok(typeof dfm.structuredContent?.requestId === "string");
    const dfmReq = receivedRequests.at(-1);
    assert.equal(dfmReq.url, "/api/dfm");
    assert.equal(dfmReq.headers["x-ohmframe-egress"], "summaries_only");
    assert.equal(dfmReq.headers["x-ohmframe-project"], "e2e-bracket");
    assert.ok(!dfmReq.raw.includes("ISO-10303-21"), "only feature JSON leaves the machine");
    console.log("ok: dfm_analyze sent feature JSON only and returned score + credits");

    // cost_estimate
    const cost = await client.callTool({
      name: "cost_estimate",
      arguments: {
        process: "cnc_machining",
        quantity: 100,
        material: { type: "aluminum" },
        geometry: { boundingBox: { dimensions: [100, 60, 20] } },
      },
    });
    assert.ok(!cost.isError, `cost_estimate failed: ${JSON.stringify(cost)}`);
    assert.equal(cost.structuredContent?.creditsRemaining, 495);
    assert.equal(cost.structuredContent?.result?.estimate?.totalCost, 1850);
    console.log("ok: cost_estimate returned unit/total cost + credits");

    // Long async job with progress notifications (no 524)
    const progressEvents = [];
    const fmea = await client.callTool(
      {
        name: "fmea_generate",
        arguments: { productName: "Coolant Pump", productDescription: "24V brushless centrifugal pump" },
      },
      undefined,
      {
        onprogress: (p) => progressEvents.push(p),
      }
    );
    assert.ok(!fmea.isError, `fmea_generate failed: ${JSON.stringify(fmea)}`);
    assert.ok(progressEvents.length >= 1, "expected at least one MCP progress notification");
    assert.equal(fmea.structuredContent?.creditsRemaining, 492);
    assert.equal(fmea.structuredContent?.result?.failureModes?.[0]?.id, "FM-1");
    console.log(`ok: fmea_generate ran asynchronously (${progressEvents.length} progress notifications, no 524)`);
  });

  // 2. job_pending -> job_status free resume
  await withMcpClient({ OHMFRAME_JOB_TIMEOUT_MS: "1500" }, async (client) => {
    const pending = await client.callTool({
      name: "fmea_generate",
      arguments: { productName: "SlowPump", productDescription: "Long running analysis" },
    });
    assert.equal(pending.isError, true);
    assert.equal(pending.structuredContent?.error, "job_pending");
    const jobId = pending.structuredContent?.details?.jobId;
    assert.equal(jobId, "job_slow_1");

    // Resume via job_status until complete
    await client.callTool({ name: "job_status", arguments: { jobId } });
    const done = await client.callTool({ name: "job_status", arguments: { jobId } });
    assert.ok(!done.isError, `job_status failed: ${JSON.stringify(done)}`);
    assert.equal(done.structuredContent?.result?.resumed, true);
    console.log("ok: job_pending resumed cleanly via job_status");
  });

  // 3. Error paths over real stdio MCP
  const errorCases = [
    ["revoked key (401)", REVOKED_KEY, "unauthorized"],
    ["credits exhausted (402)", NO_CREDITS_KEY, "credits_exhausted"],
    ["cancelled subscription / missing scope (403)", NO_SUB_KEY, "insufficient_scope"],
    ["workspace egress policy (422)", EGRESS_BLOCK_KEY, "egress_policy"],
    ["usage/rate limit (429)", RATE_LIMITED_KEY, "rate_limited"],
  ];

  for (const [label, key, expectedCode] of errorCases) {
    await withMcpClient({ OHMFRAME_API_KEY: key }, async (client) => {
      const r = await client.callTool({
        name: "cost_estimate",
        arguments: { process: "cnc_machining", quantity: 10 },
      });
      assert.equal(r.isError, true, `${label} must return isError=true`);
      assert.equal(r.structuredContent?.error, expectedCode, `${label} mapped to ${expectedCode}`);
      assert.equal(JSON.stringify(r).includes(key), false, `${label} must never echo API key`);
      if (expectedCode === "rate_limited") {
        assert.equal(r.structuredContent?.retryAfterSeconds, 15);
      }
      console.log(`ok: error path ${label} -> ${expectedCode}`);
    });
  }

  // Final global check: zero raw STEP payloads across entire session
  assert.ok(
    receivedRequests.every((r) => !r.raw.includes("ISO-10303-21")),
    "no raw STEP data ever reached the portal"
  );
  console.log(`e2e passed: ${receivedRequests.length} portal requests verified, 0 STEP bytes sent`);
} finally {
  portal.close();
}
