import type { FeedResponse, HealthResponse, ScoreResponse, StudyResponse } from "../types";

export const SOLANA_BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL;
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

async function fetchApiJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const base = getApiBaseUrl();
  const res = await fetch(`${base}${path}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const errObj =
      payload && typeof payload === "object"
        ? (payload as { error?: string; message?: string })
        : {};
    throw new ApiClientError(
      errObj.error ?? `HTTP_${res.status}`,
      errObj.message ?? `Request failed with HTTP ${res.status}.`,
      res.status
    );
  }

  return payload as T;
}

export function isValidSolanaAddress(address: string): boolean {
  return SOLANA_BASE58_RE.test(address.trim());
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return fetchApiJson<HealthResponse>("/api/health", signal);
}

export async function fetchTokenScore(
  address: string,
  options: { deep?: boolean; signal?: AbortSignal } = {}
): Promise<ScoreResponse> {
  const trimmed = encodeURIComponent(address.trim());
  const suffix = options.deep ? "?deep=1" : "";
  return fetchApiJson<ScoreResponse>(`/api/score/${trimmed}${suffix}`, options.signal);
}

export async function fetchTokenFeed(signal?: AbortSignal): Promise<FeedResponse> {
  return fetchApiJson<FeedResponse>("/api/feed", signal);
}

export async function fetchStudyEvidence(signal?: AbortSignal): Promise<StudyResponse> {
  return fetchApiJson<StudyResponse>("/api/study", signal);
}
