import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Config } from "./config.js";
import { z } from "zod";
import { callPortal, callPortalAsync, jobOutcome, send, type FetchLike, type PortalResult } from "./portal-client.js";
import { TOOLS, type ToolDef } from "./tools.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string };

export const SERVER_NAME = "ohmframe";
export const SERVER_VERSION = typeof pkg.version === "string" && pkg.version ? pkg.version : "0.1.0";

function textResult(payload: Record<string, unknown>, isError: boolean): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
    ...(isError && { isError: true }),
  };
}

/** Turn a portal result into an MCP tool result with billing metadata. */
export function toToolResult(tool: ToolDef, result: PortalResult): CallToolResult {
  const meta = {
    tool: tool.name,
    requestId: result.requestId,
    creditsRemaining: result.creditsRemaining,
  };
  if (result.ok) return textResult({ ...meta, result: result.data }, false);

  const { ok: _ok, ...error } = result;
  return textResult({ ...meta, ...error }, true);
}

/** Resume a job that outlived a tool call's wait (error job_pending). Free; needs jobs:read. */
export const JOB_STATUS: ToolDef = {
  name: "job_status",
  title: "Check a running Ohmframe job",
  path: "/api/jobs",
  credits: 0,
  scope: "jobs:read",
  description:
    "Get the state or result of a long Ohmframe job by jobId, after a tool returned job_pending. " +
    "Free (no credits). Needs key scope jobs:read.",
  inputSchema: {},
};

export function enabledTools(config: Config): ToolDef[] {
  return TOOLS.filter((t) => t.gated !== "patent" || config.enablePatent);
}

export function createServer(config: Config, fetchImpl: FetchLike = fetch): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Ohmframe engineering tools. Extract geometry locally with ohmframe-step-features and pass the " +
        "feature JSON; never upload raw CAD. Every result reports creditsRemaining; stop and tell the user " +
        "on credits_exhausted, and do not retry calls that failed with unauthorized, insufficient_scope or egress_policy.",
    }
  );

  for (const tool of enabledTools(config)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: {
          title: tool.title,
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      },
      async (args: Record<string, unknown>, extra) => {
        const problems = tool.preflight?.(args);
        if (problems) {
          return textResult(
            {
              tool: tool.name,
              error: "invalid_input",
              message: "Input failed local validation; nothing was sent and no credits were used.",
              problems,
            },
            true
          );
        }
        if (!tool.async) return toToolResult(tool, await callPortal(config, tool.path, args, fetchImpl));

        const progressToken = extra._meta?.progressToken;
        const result = await callPortalAsync(config, tool.path, args, fetchImpl, {
          signal: extra.signal,
          onProgress: progressToken === undefined
            ? undefined
            : (state, polls) =>
                extra
                  .sendNotification({
                    method: "notifications/progress",
                    params: { progressToken, progress: polls, message: `job ${state}` },
                  })
                  .catch(() => {}),
        });
        return toToolResult(tool, result);
      }
    );
  }

  server.registerTool(
    JOB_STATUS.name,
    {
      title: JOB_STATUS.title,
      description: JOB_STATUS.description,
      inputSchema: { jobId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/) },
      annotations: { title: JOB_STATUS.title, readOnlyHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ jobId }) => {
      const r = await send(config, "GET", `/api/jobs/${jobId}`, undefined, fetchImpl);
      if (!r.ok) return toToolResult(JOB_STATUS, r);
      const job = r.data as { jobId: string; state: string };
      const done = jobOutcome(job, r.requestId, r.creditsRemaining);
      return toToolResult(JOB_STATUS, done ?? { ...r, data: { jobId: job.jobId, state: job.state } });
    }
  );

  return server;
}
