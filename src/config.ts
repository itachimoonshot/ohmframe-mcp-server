/** Runtime settings, read from environment variables (see README). */
export interface Config {
  /** `ohm_` key from the Ohmframe portal. Missing = every tool returns an auth error. */
  apiKey: string | undefined;
  /** Portal origin, no trailing slash. */
  baseUrl: string;
  /** Optional egress mode sent as X-Ohmframe-Egress. The portal only lets it tighten. */
  egress: "cloud_full" | "summaries_only" | "local_only" | undefined;
  /** Optional project reference sent as X-Ohmframe-Project (appears on receipts). */
  project: string | undefined;
  /** Register patent_prior_art (needs the brain:patent key scope, off by default). */
  enablePatent: boolean;
  /** Per-request timeout in milliseconds. */
  timeoutMs: number;
  /** How long a tool call waits for an async job before returning job_pending. */
  jobTimeoutMs: number;
}

export const DEFAULT_BASE_URL = "https://ai.ohmframe.com";
const EGRESS = new Set(["cloud_full", "summaries_only", "local_only"]);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const baseUrl = (env.OHMFRAME_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const url = new URL(baseUrl);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !local) {
    throw new Error(`OHMFRAME_BASE_URL must use https (got ${url.protocol}//${url.host})`);
  }

  const egress = env.OHMFRAME_EGRESS?.trim();
  if (egress && !EGRESS.has(egress)) {
    throw new Error(`OHMFRAME_EGRESS must be one of cloud_full, summaries_only, local_only`);
  }

  const timeout = Number(env.OHMFRAME_TIMEOUT_MS ?? 120_000);
  const jobTimeout = Number(env.OHMFRAME_JOB_TIMEOUT_MS ?? 600_000);
  return {
    apiKey: env.OHMFRAME_API_KEY?.trim() || undefined,
    baseUrl,
    egress: (egress || undefined) as Config["egress"],
    project: env.OHMFRAME_PROJECT?.trim() || undefined,
    enablePatent: env.OHMFRAME_ENABLE_PATENT === "1",
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : 120_000,
    jobTimeoutMs: Number.isFinite(jobTimeout) && jobTimeout > 0 ? jobTimeout : 600_000,
  };
}
