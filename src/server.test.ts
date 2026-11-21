import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";
import { loadConfig, type Config } from "./config.js";
import type { FetchLike } from "./portal-client.js";
import { createServer } from "./server.js";
import { TOOLS } from "./tools.js";

const example = JSON.parse(
  readFileSync(new URL("../schemas/examples/bracket.feature-set.json", import.meta.url), "utf8")
);

const baseConfig: Config = {
  apiKey: "ohm_" + "a".repeat(64),
  baseUrl: "https://portal.test",
  egress: undefined,
  project: undefined,
  enablePatent: false,
  timeoutMs: 5_000,
  jobTimeoutMs: 5_000,
};

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function connect(config: Partial<Config> = {}, fetchImpl?: FetchLike) {
  const server = createServer({ ...baseConfig, ...config }, fetchImpl);
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

type Payload = Record<string, unknown>;
const payload = (r: unknown) => (r as { structuredContent: Payload }).structuredContent;

describe("tool list", () => {
  it("lists every tool except patent by default, each stating its credit cost", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([...TOOLS.filter((t) => !t.gated).map((t) => t.name), "job_status"].sort());
    for (const t of tools.filter((x) => x.name !== "job_status")) {
      expect(t.description).toMatch(/Cost: \d+ credits? per call/);
      expect(t.annotations?.readOnlyHint).toBe(true);
    }
  });

  it("adds patent_prior_art when enabled", async () => {
    const client = await connect({ enablePatent: true });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("patent_prior_art");
  });

  it("tool credit weights match the portal's TOOL_CREDITS", () => {
    const portal = { dfm: 3, cost: 2, tolerance: 2, gdt: 2, standards: 1, material: 2, fmea: 3, patent: 3 };
    const byPath = Object.fromEntries(TOOLS.map((t) => [t.path.split("/")[2], t.credits]));
    expect(byPath).toEqual(portal);
  });
});

describe("calls", () => {
  it("posts to the route with the key and headers, and returns the result with credits", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () =>
      reply(200, { success: true, totalNominal: 10 }, { "X-Request-Id": "req-1", "X-Ohmframe-Credits-Remaining": "498" })
    );
    const client = await connect({ egress: "summaries_only", project: "bracket-rev-b" }, fetchImpl);
    const r = await client.callTool({
      name: "tolerance_stackup",
      arguments: { dimensions: [{ name: "A", nominal: 10, tolerance: 0.1, direction: "positive" }], method: "rss" },
    });

    expect(r.isError).toBeFalsy();
    expect(payload(r)).toMatchObject({ requestId: "req-1", creditsRemaining: 498, result: { totalNominal: 10 } });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://portal.test/api/tolerance");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${baseConfig.apiKey}`);
    expect(headers["X-Ohmframe-Egress"]).toBe("summaries_only");
    expect(headers["X-Ohmframe-Project"]).toBe("bracket-rev-b");
  });

  it("validates feature JSON locally and sends nothing when it is invalid", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const client = await connect({}, fetchImpl);
    const bad = structuredClone(example);
    bad.features[0].type = "sprocket";
    const r = await client.callTool({ name: "dfm_analyze", arguments: { featureSet: bad } });
    expect(r.isError).toBe(true);
    expect(payload(r).error).toBe("invalid_input");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects raw STEP smuggled into the feature set", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const client = await connect({}, fetchImpl);
    const r = await client.callTool({
      name: "dfm_analyze",
      arguments: { featureSet: { ...example, stepContent: "ISO-10303-21;\nHEADER;" } },
    });
    expect(r.isError).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects duplicate feature ids", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const client = await connect({}, fetchImpl);
    const dup = structuredClone(example);
    dup.features[1].id = dup.features[0].id;
    const r = await client.callTool({ name: "dfm_analyze", arguments: { featureSet: dup } });
    expect((payload(r).problems as string[])[0]).toMatch(/duplicate/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends a valid feature set", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => reply(200, { results: [] }));
    const client = await connect({}, fetchImpl);
    const r = await client.callTool({ name: "dfm_analyze", arguments: { featureSet: example, process: "cnc_machining" } });
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(fetchImpl.mock.calls[0]![1].body as string)).toEqual({ featureSet: example, process: "cnc_machining" });
  });

  it("reports a missing key without calling the portal", async () => {
    const fetchImpl = vi.fn<FetchLike>();
    const client = await connect({ apiKey: undefined }, fetchImpl);
    const r = await client.callTool({ name: "standards_lookup", arguments: { applicationDescription: "EV charger" } });
    expect(payload(r).error).toBe("missing_api_key");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("portal errors map to stable codes", () => {
  it.each([
    [401, { error: "Invalid, expired or unauthorized API key" }, {}, "unauthorized"],
    [402, { error: "credits_exhausted", needed: 3, remaining: 1 }, { "X-Ohmframe-Credits-Remaining": "1" }, "credits_exhausted"],
    [403, { error: "insufficient_scope", required: ["brain:gdt"] }, {}, "insufficient_scope"],
    [404, "<html>Not found</html>", {}, "tool_unavailable"],
    [422, { error: "egress_policy", mode: "summaries_only", reason: "raw_cad_detected" }, {}, "egress_policy"],
    [400, { error: "Feature description is required" }, {}, "invalid_input"],
    [429, { error: "Too many requests", retryAfter: 30 }, { "Retry-After": "30" }, "rate_limited"],
    [502, "<html>Bad gateway</html>", {}, "upstream_error"],
  ])("%i → %s", async (status, body, headers, code) => {
    const client = await connect({}, async () => reply(status, body, headers));
    const r = await client.callTool({ name: "gdt_check", arguments: { featureDescription: "Ø10 bore" } });
    expect(r.isError).toBe(true);
    const p = payload(r);
    expect(p.error).toBe(code);
    expect(JSON.stringify(p)).not.toContain("<html>");
    if (status === 402) expect(p).toMatchObject({ creditsRemaining: 1, details: { needed: 3, remaining: 1 } });
    if (status === 429) expect(p.retryAfterSeconds).toBe(30);
    if (status === 422) expect(p.details).toMatchObject({ mode: "summaries_only", reason: "raw_cad_detected" });
  });

  it("maps a network failure", async () => {
    const client = await connect({}, async () => {
      throw new TypeError("fetch failed");
    });
    const r = await client.callTool({ name: "gdt_check", arguments: { featureDescription: "Ø10 bore" } });
    expect(payload(r).error).toBe("network_error");
  });

  it("never echoes the key", async () => {
    const client = await connect({}, async () => reply(401, { error: "bad key" }));
    const r = await client.callTool({ name: "gdt_check", arguments: { featureDescription: "x" } });
    expect(JSON.stringify(r)).not.toContain(baseConfig.apiKey!);
  });
});

describe("loadConfig", () => {
  it("defaults to the production portal", () => {
    expect(loadConfig({}).baseUrl).toBe("https://ai.ohmframe.com");
  });
  it("refuses plain http except on localhost", () => {
    expect(() => loadConfig({ OHMFRAME_BASE_URL: "http://evil.example" })).toThrow(/https/);
    expect(loadConfig({ OHMFRAME_BASE_URL: "http://localhost:3000/" }).baseUrl).toBe("http://localhost:3000");
  });
  it("rejects unknown egress modes", () => {
    expect(() => loadConfig({ OHMFRAME_EGRESS: "anything" })).toThrow();
  });
});

describe("async jobs (portal A-7)", () => {
  const submitted = { success: true, jobId: "job1", state: "working", statusUrl: "/api/jobs/job1", pollIntervalMs: 1000 };

  /** Fake portal: 202 on submit, then the given job states on each poll. */
  function portal(states: Array<Record<string, unknown>>) {
    const calls: Array<{ url: string; method: string; prefer?: string }> = [];
    const impl = vi.fn<FetchLike>(async (url, init) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ url, method: String(init.method), prefer: headers.Prefer });
      if (init.method === "POST") return reply(202, submitted, { "X-Request-Id": "req-9", "X-Ohmframe-Credits-Remaining": "497" });
      if (init.method === "DELETE") return reply(200, { jobId: "job1", state: "cancelled" });
      return reply(200, states.shift() ?? { jobId: "job1", state: "working" });
    });
    return { impl, calls };
  }

  it("submits with Prefer: respond-async, polls, and returns the result with credits", async () => {
    const { impl, calls } = portal([
      { jobId: "job1", state: "working" },
      { jobId: "job1", state: "completed", result: { success: true, items: [1, 2] } },
    ]);
    const client = await connect({}, impl);
    const r = await client.callTool({ name: "fmea_generate", arguments: { productName: "Pump", productDescription: "Centrifugal" } });
    expect(r.isError).toBeFalsy();
    expect(payload(r)).toMatchObject({ requestId: "req-9", creditsRemaining: 497, result: { items: [1, 2] } });
    expect(calls[0]).toMatchObject({ method: "POST", prefer: "respond-async", url: "https://portal.test/api/fmea" });
    expect(calls.slice(1).map((c) => c.url)).toEqual(["https://portal.test/api/jobs/job1", "https://portal.test/api/jobs/job1"]);
  }, 10_000);

  it("reports a failed job with the portal's error code and no charge", async () => {
    const { impl } = portal([{ jobId: "job1", state: "failed", resultStatus: 502, error: { success: false, error: "AI service unavailable" } }]);
    const client = await connect({}, impl);
    const r = await client.callTool({ name: "gdt_check", arguments: { featureDescription: "bore" } });
    expect(r.isError).toBe(true);
    expect(payload(r)).toMatchObject({ error: "upstream_error", details: { jobId: "job1" } });
    expect(String(payload(r).message)).toMatch(/not charged/);
  }, 10_000);

  it("returns job_pending at the wait limit, and job_status picks it up later", async () => {
    const { impl } = portal([]);
    const client = await connect({ jobTimeoutMs: 1_500 }, impl);
    const r = await client.callTool({ name: "standards_lookup", arguments: { applicationDescription: "EV charger" } });
    expect(payload(r)).toMatchObject({ error: "job_pending", details: { jobId: "job1" } });

    const later = await connect({}, async () => reply(200, { jobId: "job1", state: "completed", result: { standards: ["IEC 61851"] } }));
    const s = await later.callTool({ name: "job_status", arguments: { jobId: "job1" } });
    expect(payload(s)).toMatchObject({ tool: "job_status", result: { standards: ["IEC 61851"] } });
  }, 10_000);

  it("sends progress notifications when the client asks for them", async () => {
    const { impl } = portal([{ jobId: "job1", state: "working" }, { jobId: "job1", state: "completed", result: {} }]);
    const client = await connect({}, impl);
    const progress: unknown[] = [];
    await client.callTool(
      { name: "material_select", arguments: { applicationDescription: "bracket" } },
      undefined,
      { onprogress: (p) => progress.push(p) }
    );
    expect(progress.length).toBeGreaterThanOrEqual(1);
  }, 10_000);

  it("passes a synchronous answer straight through", async () => {
    const client = await connect({}, async () => reply(200, { success: true, sync: true }));
    const r = await client.callTool({ name: "gdt_check", arguments: { featureDescription: "bore" } });
    expect(payload(r)).toMatchObject({ result: { sync: true } });
  });

  it("job_status rejects malformed ids before calling the portal", async () => {
    const impl = vi.fn<FetchLike>();
    const client = await connect({}, impl);
    const r = await client.callTool({ name: "job_status", arguments: { jobId: "../keys" } });
    expect(r.isError).toBe(true);
    expect(impl).not.toHaveBeenCalled();
  });
});
