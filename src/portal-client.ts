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
  | "network_error" // timeout, DNS, TLS
  | "job_pending" // async job still running at the wait limit (details.jobId)
  | "job_cancelled";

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
  job_pending: "The job is still running. Call job_status with details.jobId later; credits are already reserved.",
  job_cancelled: "The job was cancelled; its credits were refunded.",
};

/** POST JSON to a portal route with the configured key and headers. Never throws. */
export function callPortal(config: Config, path: string, body: unknown, fetchImpl: FetchLike = fetch) {
  return send(config, "POST", path, body, fetchImpl);
}

/** One HTTP call to the portal, mapped to a PortalResult. Never throws. */
export async function send(
  config: Config,
  method: "GET" | "POST" | "DELETE",
  path: string,
  body: unknown,
  fetchImpl: FetchLike = fetch,
  extraHeaders: Record<string, string> = {}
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
  Object.assign(headers, extraHeaders);
  if (method !== "POST") delete headers["Content-Type"];

  let res: Response;
  try {
    res = await fetchImpl(`${config.baseUrl}${path}`, {
      method,
      headers,
      ...(method === "POST" && { body: JSON.stringify(body) }),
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

// ---------------------------------------------------------------- async jobs (portal A-7)

export type JobProgress = (state: string, polls: number) => void | Promise<void>;

interface JobView {
  jobId: string;
  state: string;
  result?: unknown;
  error?: unknown;
  resultStatus?: number;
  statusUrl?: string;
  pollIntervalMs?: number;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });

/** Turn a finished job view into the same result shape as a synchronous call. */
export function jobOutcome(job: JobView, requestId: string | null, creditsRemaining: number | null): PortalResult | null {
  if (job.state === "completed") {
    return { ok: true, status: 200, data: job.result ?? null, requestId, creditsRemaining };
  }
  if (job.state === "failed") {
    const status = job.resultStatus ?? 500;
    const body = job.error && typeof job.error === "object" ? (job.error as Record<string, unknown>) : {};
    const error = errorCodeFor(status, body);
    const portalMessage = typeof body.error === "string" ? body.error : null;
    return {
      ok: false,
      status,
      error,
      message: [portalMessage, HINTS[error], "Failed jobs are not charged."].filter(Boolean).join(" "),
      requestId,
      creditsRemaining: null, // the failed job was refunded after the 202 count was reported
      details: { jobId: job.jobId },
    };
  }
  if (job.state === "cancelled") {
    return {
      ok: false,
      status: null,
      error: "job_cancelled",
      message: HINTS.job_cancelled!,
      requestId,
      creditsRemaining: null,
      details: { jobId: job.jobId },
    };
  }
  return null;
}

/**
 * Submit with `Prefer: respond-async` and wait for the job, reporting progress.
 * A synchronous answer (older portal, or route without async) passes through.
 * If the caller aborts, the job is cancelled so its credits are refunded.
 */
export async function callPortalAsync(
  config: Config,
  path: string,
  body: unknown,
  fetchImpl: FetchLike = fetch,
  opts: { onProgress?: JobProgress; signal?: AbortSignal } = {}
): Promise<PortalResult> {
  const first = await send(config, "POST", path, body, fetchImpl, { Prefer: "respond-async" });
  if (!first.ok || first.status !== 202) return first;

  const submitted = first.data as JobView;
  const statusPath = submitted.statusUrl ?? `/api/jobs/${submitted.jobId}`;
  const interval = Math.min(5_000, Math.max(1_000, submitted.pollIntervalMs ?? 2_000));
  const deadline = Date.now() + config.jobTimeoutMs;
  let polls = 0;
  let transient = 0;

  while (Date.now() < deadline) {
    await sleep(interval, opts.signal);
    if (opts.signal?.aborted) {
      await send(config, "DELETE", statusPath, undefined, fetchImpl);
      return {
        ok: false,
        status: null,
        error: "job_cancelled",
        message: "The tool call was cancelled, so the job was cancelled and refunded.",
        requestId: first.requestId,
        creditsRemaining: null,
        details: { jobId: submitted.jobId },
      };
    }
    const r = await send(config, "GET", statusPath, undefined, fetchImpl);
    polls++;
    if (!r.ok) {
      // Ride out brief network or 5xx blips; give up on anything else
      if ((r.error === "network_error" || r.error === "upstream_error" || r.error === "rate_limited") && ++transient <= 3) {
        continue;
      }
      return { ...r, details: { ...(r.details ?? {}), jobId: submitted.jobId } };
    }
    transient = 0;
    const job = r.data as JobView;
    await opts.onProgress?.(job.state, polls);
    const done = jobOutcome(job, first.requestId, first.creditsRemaining);
    if (done) return done;
  }

  return {
    ok: false,
    status: 202,
    error: "job_pending",
    message: HINTS.job_pending!,
    requestId: first.requestId,
    creditsRemaining: first.creditsRemaining,
    details: { jobId: submitted.jobId },
  };
}
