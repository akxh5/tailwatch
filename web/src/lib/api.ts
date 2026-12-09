import type { FeedResponse, HealthResponse, ScoreResponse, StudyResponse } from "../types";

export const SOLANA_BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const SLOW_REQUEST_THRESHOLD_MS = 3_000;
export const COLD_START_RETRY_WINDOW_MS = 90_000;
export const COLD_START_ATTEMPT_TIMEOUT_MS = 25_000;
export const COLD_START_RETRY_DELAY_MS = 2_500;
export const WAKING_SERVER_MESSAGE =
  "Waking the server, this can take up to a minute...";

let hasServerWoken = false;

export function resetApiWakeStateForTests(): void {
  hasServerWoken = false;
}

export function getApiBaseUrl(): string {
  const configured = (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL;
  if (typeof configured === "string" && configured.trim() !== "") {
    return configured.trim().replace(/\/+$/, "");
  }
  return "";
}

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
  }
}

export interface ApiRequestOptions {
  signal?: AbortSignal;
  onWakingChange?: (waking: boolean) => void;
  fetchFn?: typeof fetch;
  nowFn?: () => number;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  slowThresholdMs?: number;
  maxRetryMs?: number;
  attemptTimeoutMs?: number;
  retryDelayMs?: number;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === "AbortError" || err.message === "Aborted")
  );
}

/**
 * Only treat transport failures, timeouts, or gateway/wake 5xx responses without an
 * application-level Tailwatch JSON error as cold-start wake failures.
 */
function isColdStartRetryableHttpError(
  status: number,
  errCode: string | undefined
): boolean {
  if (status < 500) {
    return false;
  }
  if (errCode) {
    // Explicit Tailwatch server error codes mean Node is already booted and running.
    return false;
  }
  return status === 502 || status === 503 || status === 504 || status >= 500;
}

export async function fetchApiJson<T>(
  path: string,
  signalOrOptions?: AbortSignal | ApiRequestOptions
): Promise<T> {
  const options: ApiRequestOptions =
    signalOrOptions && "aborted" in signalOrOptions
      ? { signal: signalOrOptions }
      : (signalOrOptions ?? {});

  const fetchImpl = options.fetchFn ?? globalThis.fetch;
  const nowFn = options.nowFn ?? (() => Date.now());
  const sleepImpl = options.sleepFn ?? defaultSleep;
  const slowThresholdMs = options.slowThresholdMs ?? SLOW_REQUEST_THRESHOLD_MS;
  const maxRetryMs = options.maxRetryMs ?? COLD_START_RETRY_WINDOW_MS;
  const attemptTimeoutMs = options.attemptTimeoutMs ?? COLD_START_ATTEMPT_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? COLD_START_RETRY_DELAY_MS;
  const externalSignal = options.signal;

  const isFirstWakeAttempt = !hasServerWoken;
  const base = getApiBaseUrl();
  const url = `${base}${path}`;
  const startedAt = nowFn();

  let wakingReported = false;
  const reportWaking = (value: boolean) => {
    if (value && wakingReported) return;
    if (!value && !wakingReported) return;
    wakingReported = value;
    options.onWakingChange?.(value);
  };

  const slowTimer = isFirstWakeAttempt
    ? globalThis.setTimeout(() => {
        if (!externalSignal?.aborted) {
          reportWaking(true);
        }
      }, slowThresholdMs)
    : null;

  try {
    while (true) {
      if (externalSignal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const attemptController = new AbortController();
      let timedOut = false;
      const onExternalAbort = () => attemptController.abort(externalSignal?.reason);
      externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

      const attemptTimer =
        attemptTimeoutMs > 0
          ? globalThis.setTimeout(() => {
              timedOut = true;
              attemptController.abort();
            }, attemptTimeoutMs)
          : null;

      let retryableError: ApiClientError | null = null;

      try {
        const res = await fetchImpl(url, {
          method: "GET",
          headers: { Accept: "application/json" },
          signal: attemptController.signal,
        });

        let payload: unknown = null;
        try {
          payload = await res.json();
        } catch {
          payload = null;
        }

        const errObj =
          payload && typeof payload === "object"
            ? (payload as { error?: string; message?: string })
            : {};

        if (res.ok) {
          hasServerWoken = true;
          return payload as T;
        }

        if (!isColdStartRetryableHttpError(res.status, errObj.error)) {
          hasServerWoken = true;
          throw new ApiClientError(
            errObj.error ?? `HTTP_${res.status}`,
            errObj.message ?? `Request failed with HTTP ${res.status}.`,
            res.status
          );
        }

        retryableError = new ApiClientError(
          `HTTP_${res.status}`,
          errObj.message ?? `Request failed with HTTP ${res.status}.`,
          res.status
        );
      } catch (err) {
        if (err instanceof ApiClientError) {
          throw err;
        }
        if (externalSignal?.aborted || (isAbortError(err) && !timedOut)) {
          throw err;
        }

        const message = timedOut
          ? "Server timed out while starting up. Please try again."
          : err instanceof Error
            ? err.message
            : "Failed to reach Tailwatch API.";
        retryableError = new ApiClientError("SERVER_UNAVAILABLE", message, 503);
      } finally {
        if (attemptTimer !== null) {
          globalThis.clearTimeout(attemptTimer);
        }
        externalSignal?.removeEventListener("abort", onExternalAbort);
      }

      const elapsedMs = Math.max(0, nowFn() - startedAt);
      if (!isFirstWakeAttempt || elapsedMs >= maxRetryMs) {
        if (isFirstWakeAttempt && elapsedMs >= maxRetryMs) {
          throw new ApiClientError(
            retryableError.code,
            "Server did not finish waking within 90 seconds. Please try again.",
            retryableError.status
          );
        }
        throw retryableError;
      }

      reportWaking(true);
      const remainingMs = maxRetryMs - elapsedMs;
      const delayMs = Math.min(retryDelayMs, remainingMs);
      if (delayMs > 0) {
        await sleepImpl(delayMs, externalSignal);
      }
      if (nowFn() - startedAt >= maxRetryMs) {
        throw new ApiClientError(
          retryableError.code,
          "Server did not finish waking within 90 seconds. Please try again.",
          retryableError.status
        );
      }
    }
  } finally {
    if (slowTimer !== null) {
      globalThis.clearTimeout(slowTimer);
    }
    reportWaking(false);
  }
}

export function isValidSolanaAddress(address: string): boolean {
  return SOLANA_BASE58_RE.test(address.trim());
}

export async function fetchHealth(
  signalOrOptions?: AbortSignal | ApiRequestOptions
): Promise<HealthResponse> {
  return fetchApiJson<HealthResponse>("/api/health", signalOrOptions);
}

export async function fetchTokenScore(
  address: string,
  options: { deep?: boolean } & ApiRequestOptions = {}
): Promise<ScoreResponse> {
  const { deep, ...requestOptions } = options;
  const trimmed = encodeURIComponent(address.trim());
  const suffix = deep ? "?deep=1" : "";
  return fetchApiJson<ScoreResponse>(`/api/score/${trimmed}${suffix}`, requestOptions);
}

export async function fetchTokenFeed(
  signalOrOptions?: AbortSignal | ApiRequestOptions
): Promise<FeedResponse> {
  return fetchApiJson<FeedResponse>("/api/feed", signalOrOptions);
}

export async function fetchStudyEvidence(
  signalOrOptions?: AbortSignal | ApiRequestOptions
): Promise<StudyResponse> {
  return fetchApiJson<StudyResponse>("/api/study", signalOrOptions);
}
