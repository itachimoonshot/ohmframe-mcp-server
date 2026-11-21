import type { Config } from "./config.js";

/**
 * Error codes an agent can act on. Each maps from a portal status so the
 * agent sees one stable vocabulary whatever the HTTP detail.
 */
export type PortalErrorCode =
  | "missing_api_key"
  | "unauthorized" // 401: key invalid, expired, revoked or plan without API access
  | "credits_exhausted" // 402
  | "insufficient_scope" // 403
  | "tool_unavailable" // 404: this portal does not offer the tool yet
  | "egress_policy" // 422 with error=egress_policy
  | "invalid_input" // other 400/422
  | "rate_limited" // 429
  | "upstream_error" // 5xx
  | "network_error"; // timeout, DNS, TLS

export type PortalResult =
  | {
      ok: true;
      status: number;
      data: unknown;
      requestId: string | null;
      creditsRemaining: number | null;
    }
  | {
      ok: false;
      status: number | null;
      error: PortalErrorCode;
      message: string;
      requestId: string | null;
      creditsRemaining: number | null;
      retryAfterSeconds?: number;
      /** Extra fields from the portal body that help the agent (needed, mode, reason, required...). */
      details?: Record<string, unknown>;
    };

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const PASSTHROUGH = ["needed", "remaining", "mode", "reason", "field", "required", "current", "limit"];

function numberHeader(res: Response, name: string): number | null {
  const v = res.headers.get(name);
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function errorCodeFor(status: number, body: Record<string, unknown>): PortalErrorCode {
  if (status === 401) return "unauthorized";
  if (status === 402) return "credits_exhausted";
  if (status === 403) return "insufficient_scope";
  if (status === 404 || status === 405) return "tool_unavailable";
  if (status === 422 && body.error === "egress_policy") return "egress_policy";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "upstream_error";
  return "invalid_input";
}

const HINTS: Partial<Record<PortalErrorCode, string>> = {
  missing_api_key: "Set OHMFRAME_API_KEY to an ohm_ key from https://ai.ohmframe.com/account (Pro MCP, Team or Enterprise plan).",
  unauthorized: "The ohm_ key was rejected (invalid, expired, revoked, or the plan has no API access). Create or rotate a key in the portal.",
  credits_exhausted: "The workspace is out of credits. A workspace owner can add credits, or wait for next month's allowance.",
  insufficient_scope: "The ohm_ key lacks the scope for this tool. Create a key with the needed scope.",
  tool_unavailable: "This Ohmframe portal does not offer this tool yet.",
  egress_policy: "The workspace egress policy refused this input. Send extracted feature JSON or numbers, not raw CAD, meshes, PDFs or images.",
  rate_limited: "Too many calls. Wait for retryAfterSeconds, then retry once.",
  upstream_error: "Ohmframe had a temporary problem. Retry later; quote requestId if it persists.",
  network_error: "Could not reach the Ohmframe portal. Check the network and OHMFRAME_BASE_URL.",
};

/** POST JSON to a portal route with the configured key and headers. Never throws. */
export async function callPortal(
  config: Config,
  path: string,
  body: unknown,
  fetchImpl: FetchLike = fetch
): Promise<PortalResult> {
  if (!config.apiKey) {
    return {
      ok: false,
      status: null,
      error: "missing_api_key",
      message: HINTS.missing_api_key!,
      requestId: null,
      creditsRemaining: null,
    };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    Authorization: `Bearer ${config.apiKey}`,
    "User-Agent": "ohmframe-mcp-server",
  };
  if (config.egress) headers["X-Ohmframe-Egress"] = config.egress;
  if (config.project) headers["X-Ohmframe-Project"] = config.project;

  let res: Response;
  try {
    res = await fetchImpl(`${config.baseUrl}${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      status: null,
      error: "network_error",
      message: timedOut ? `The portal did not answer within ${config.timeoutMs} ms.` : HINTS.network_error!,
      requestId: null,
      creditsRemaining: null,
    };
  }

  const requestId = res.headers.get("x-request-id");
  const creditsRemaining = numberHeader(res, "x-ohmframe-credits-remaining");
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON body (proxy error page); never pass HTML on to the agent
  }

  if (res.ok) {
    if (parsed === null) {
      return {
        ok: false,
        status: res.status,
        error: "upstream_error",
        message: "The portal returned a response that is not JSON.",
        requestId,
        creditsRemaining,
      };
    }
    return { ok: true, status: res.status, data: parsed, requestId, creditsRemaining };
  }

  const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  const error = errorCodeFor(res.status, obj);
  const portalMessage = typeof obj.message === "string" ? obj.message : typeof obj.error === "string" ? obj.error : null;
  const details: Record<string, unknown> = {};
  for (const key of PASSTHROUGH) if (key in obj) details[key] = obj[key];
  const retryAfter = numberHeader(res, "retry-after") ?? (typeof obj.retryAfter === "number" ? obj.retryAfter : null);

  return {
    ok: false,
    status: res.status,
    error,
    message: [portalMessage, HINTS[error]].filter(Boolean).join(" "),
    requestId: requestId ?? (typeof obj.requestId === "string" ? obj.requestId : null),
    creditsRemaining,
    ...(retryAfter !== null && { retryAfterSeconds: retryAfter }),
    ...(Object.keys(details).length > 0 && { details }),
  };
}
