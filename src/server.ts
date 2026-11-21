import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Config } from "./config.js";
import { callPortal, type FetchLike, type PortalResult } from "./portal-client.js";
import { TOOLS, type ToolDef } from "./tools.js";

export const SERVER_NAME = "ohmframe";
export const SERVER_VERSION = "0.1.0";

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
      async (args: Record<string, unknown>) => {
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
        return toToolResult(tool, await callPortal(config, tool.path, args, fetchImpl));
      }
    );
  }

  return server;
}
