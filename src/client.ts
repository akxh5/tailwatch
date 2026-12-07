import { DiskCache } from "./cache.js";
import type {
  OhlcvResponse,
  PaginatedPoolsResult,
  PoolResource,
  PoolsResponse,
  TokenResponse,
} from "./types.js";
import {
  BudgetExhaustedError,
  consumeDailyCallBudget,
  DEFAULT_USAGE_FILE,
} from "./usage.js";

export { BudgetExhaustedError };

export const DEFAULT_BASE_URL = "https://pro-api.coingecko.com/api/v3";

export class ApiError extends Error {
  readonly status: number;
  readonly url: string;
  readonly body?: string;

  constructor(status: number, url: string, message: string, body?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

export class NotFoundError extends ApiError {
  constructor(url: string, message = "Resource not found (404)", body?: string) {
    super(404, url, message, body);
    this.name = "NotFoundError";
  }
}

export class RateLimitError extends ApiError {
  readonly retryAfterMs?: number;

  constructor(
    url: string,
    message = "Rate limit exceeded (429)",
    retryAfterMs?: number,
    body?: string
  ) {
    super(429, url, message, body);
    this.name = "RateLimitError";
    this.retryAfterMs = retryAfterMs;
  }
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  randomFn?: () => number;
}

export interface CoinGeckoClientOptions extends RetryOptions {
  apiKey: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  /** Disk cache instance. Defaults to a DiskCache when using real fetch, or disabled when mock fetchFn is provided. */
  cache?: DiskCache | null;
  /** Path to `.cache/usage.json` for real-time daily call budget enforcement. Null disables disk usage tracking. */
  usageFilePath?: string | null;
  /** Daily CoinGecko call budget cap (defaults to DAILY_CALL_BUDGET env var; null = unlimited). */
  dailyCallBudget?: number | null;
}

export interface RequestOptions {
  bypassCache?: boolean;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Parses an HTTP Retry-After header (either delta-seconds or HTTP-date) into milliseconds.
 */
export function parseRetryAfterMs(
  headerValue: string | null,
  nowMs = Date.now()
): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;

  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, parsedDate - nowMs);
  }

  return undefined;
}

/**
 * Computes exponential backoff delay with jitter, respecting Retry-After when larger.
 */
export function computeBackoffMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  retryAfterMs?: number,
  randomFn: () => number = Math.random
): number {
  const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
  const jitter = expDelay * 0.25 * randomFn();
  const computed = Math.round(expDelay + jitter);
  if (retryAfterMs !== undefined) {
    return Math.min(maxDelayMs, Math.max(computed, retryAfterMs));
  }
  return Math.min(maxDelayMs, computed);
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export class CoinGeckoClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly cache: DiskCache | null;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly randomFn: () => number;
  private readonly usageFilePath: string | null;
  private readonly dailyCallBudget: number | null | undefined;
  private apiCallCount = 0;
  private cacheHitCount = 0;
  private persistedCallCount = 0;

  constructor(options: CoinGeckoClientOptions) {
    if (!options.apiKey || !options.apiKey.trim()) {
      throw new Error("COINGECKO_API_KEY is required");
    }
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = options.fetchFn ?? fetch;
    this.cache =
      options.cache !== undefined
        ? options.cache
        : options.fetchFn
          ? null
          : new DiskCache();
    this.usageFilePath =
      options.usageFilePath !== undefined
        ? options.usageFilePath
        : options.fetchFn
          ? null
          : DEFAULT_USAGE_FILE;
    this.dailyCallBudget = options.dailyCallBudget;
    this.maxRetries = options.maxRetries ?? 4;
    this.baseDelayMs = options.baseDelayMs ?? 1000;
    this.maxDelayMs = options.maxDelayMs ?? 30000;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.randomFn = options.randomFn ?? Math.random;
  }

  getUsageStats(): { apiCalls: number; cacheHits: number; persistedCalls: number } {
    return {
      apiCalls: this.apiCallCount,
      cacheHits: this.cacheHitCount,
      persistedCalls: this.persistedCallCount,
    };
  }

  async request<T>(
    path: string,
    query?: Record<string, string | number | undefined>,
    requestOptions?: RequestOptions
  ): Promise<T> {
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const fullUrl = url.toString();

    if (this.cache && !requestOptions?.bypassCache) {
      const cached = this.cache.get<T>("coingecko", fullUrl);
      if (cached !== undefined) {
        this.cacheHitCount++;
        return cached;
      }
    }

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (this.usageFilePath !== null) {
        consumeDailyCallBudget({
          filePath: this.usageFilePath,
          budgetLimit: this.dailyCallBudget,
          count: 1,
        });
        this.persistedCallCount++;
      }

      let response: Response;
      try {
        this.apiCallCount++;
        response = await this.fetchFn(fullUrl, {
          method: "GET",
          headers: {
            Accept: "application/json",
            "x-cg-pro-api-key": this.apiKey,
          },
        });
      } catch (err) {
        if (attempt < this.maxRetries) {
          const delayMs = computeBackoffMs(
            attempt,
            this.baseDelayMs,
            this.maxDelayMs,
            undefined,
            this.randomFn
          );
          await this.sleepFn(delayMs);
          continue;
        }
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(`Network request failed for ${fullUrl}: ${message}`);
      }

      if (response.ok) {
        const data = (await response.json()) as T;
        if (this.cache) {
          this.cache.set("coingecko", fullUrl, data);
        }
        return data;
      }

      const bodyText = await response.text().catch(() => "");

      if (response.status === 404) {
        throw new NotFoundError(
          fullUrl,
          `CoinGecko resource not found (404) at ${normalizedPath}`,
          bodyText
        );
      }

      const retryAfterMs =
        response.status === 429
          ? parseRetryAfterMs(response.headers.get("retry-after"))
          : undefined;

      if (isRetryableStatus(response.status) && attempt < this.maxRetries) {
        const delayMs = computeBackoffMs(
          attempt,
          this.baseDelayMs,
          this.maxDelayMs,
          retryAfterMs,
          this.randomFn
        );
        await this.sleepFn(delayMs);
        continue;
      }

      if (response.status === 429) {
        throw new RateLimitError(
          fullUrl,
          `CoinGecko rate limit exceeded (429) after ${attempt + 1} attempts`,
          retryAfterMs,
          bodyText
        );
      }

      throw new ApiError(
        response.status,
        fullUrl,
        `CoinGecko API error (${response.status}) at ${normalizedPath}: ${bodyText || response.statusText}`,
        bodyText
      );
    }

    throw new Error(`Exhausted retries for ${fullUrl}`);
  }

  async getSolanaToken(
    address: string,
    requestOptions?: RequestOptions
  ): Promise<TokenResponse> {
    const encoded = encodeURIComponent(address);
    return this.request<TokenResponse>(
      `/onchain/networks/solana/tokens/${encoded}`,
      undefined,
      requestOptions
    );
  }

  async getSolanaTokenPools(
    address: string,
    maxPages = 10,
    requestOptions?: RequestOptions
  ): Promise<PaginatedPoolsResult> {
    const encoded = encodeURIComponent(address);
    const seenIds = new Set<string>();
    const pools: PoolResource[] = [];
    let truncated = false;

    for (let page = 1; page <= maxPages; page++) {
      const response = await this.request<PoolsResponse>(
        `/onchain/networks/solana/tokens/${encoded}/pools`,
        { page },
        requestOptions
      );
      const batch = Array.isArray(response.data) ? response.data : [];
      if (batch.length === 0) {
        break;
      }

      let addedInPage = 0;
      for (const pool of batch) {
        if (!seenIds.has(pool.id)) {
          seenIds.add(pool.id);
          pools.push(pool);
          addedInPage++;
        }
      }

      if (batch.length < 20 || addedInPage === 0) {
        break;
      }

      if (page === maxPages) {
        truncated = true;
      }
    }

    return { pools, truncated };
  }

  async getSolanaPoolDailyOhlcv(
    poolAddress: string,
    tokenSelector: string,
    limit = 7,
    requestOptions?: RequestOptions
  ): Promise<OhlcvResponse> {
    const encodedPool = encodeURIComponent(poolAddress);
    return this.request<OhlcvResponse>(
      `/onchain/networks/solana/pools/${encodedPool}/ohlcv/day`,
      {
        currency: "usd",
        token: tokenSelector,
        limit,
      },
      requestOptions
    );
  }

  async getSolanaNewPools(
    page = 1,
    requestOptions?: RequestOptions
  ): Promise<PoolsResponse> {
    return this.request<PoolsResponse>(
      "/onchain/networks/solana/new_pools",
      { page },
      requestOptions
    );
  }

  async getSolanaTrendingPools(
    page = 1,
    requestOptions?: RequestOptions,
    duration?: "5m" | "1h" | "6h" | "24h"
  ): Promise<PoolsResponse> {
    return this.request<PoolsResponse>(
      "/onchain/networks/solana/trending_pools",
      { page, duration },
      requestOptions
    );
  }

  async getSolanaNewPoolsPages(
    maxPages = 8,
    requestOptions?: RequestOptions
  ): Promise<PoolResource[]> {
    return this.fetchPoolFeedPages("/onchain/networks/solana/new_pools", maxPages, undefined, requestOptions);
  }

  async getSolanaTrendingPoolsPages(
    maxPages = 3,
    requestOptions?: RequestOptions,
    duration?: "5m" | "1h" | "6h" | "24h"
  ): Promise<PoolResource[]> {
    return this.fetchPoolFeedPages(
      "/onchain/networks/solana/trending_pools",
      maxPages,
      duration ? { duration } : undefined,
      requestOptions
    );
  }

  async getSolanaNetworkPoolsPages(
    maxPages = 3,
    sort = "h24_volume_usd_desc",
    requestOptions?: RequestOptions
  ): Promise<PoolResource[]> {
    return this.fetchPoolFeedPages(
      "/onchain/networks/solana/pools",
      maxPages,
      { sort },
      requestOptions
    );
  }

  async getSolanaMegafilterPoolsPages(
    maxPages = 4,
    filters: {
      poolCreatedHourMin?: number;
      poolCreatedHourMax?: number;
      reserveInUsdMin?: number;
      reserveInUsdMax?: number;
      sort?: string;
    } = {},
    requestOptions?: RequestOptions
  ): Promise<PoolResource[]> {
    return this.fetchPoolFeedPages(
      "/onchain/pools/megafilter",
      maxPages,
      {
        networks: "solana",
        pool_created_hour_min: filters.poolCreatedHourMin,
        pool_created_hour_max: filters.poolCreatedHourMax,
        reserve_in_usd_min: filters.reserveInUsdMin,
        reserve_in_usd_max: filters.reserveInUsdMax,
        sort: filters.sort ?? "h24_volume_usd_desc",
      },
      requestOptions
    );
  }

  private async fetchPoolFeedPages(
    path: string,
    maxPages: number,
    extraQuery?: Record<string, string | number | undefined>,
    requestOptions?: RequestOptions
  ): Promise<PoolResource[]> {
    const pools: PoolResource[] = [];
    const seenIds = new Set<string>();
    for (let page = 1; page <= maxPages; page++) {
      const response = await this.request<PoolsResponse>(
        path,
        { ...extraQuery, page },
        requestOptions
      );
      const batch = Array.isArray(response.data) ? response.data : [];
      if (batch.length === 0) break;

      let added = 0;
      for (const pool of batch) {
        if (!seenIds.has(pool.id)) {
          seenIds.add(pool.id);
          pools.push(pool);
          added++;
        }
      }
      if (batch.length < 20 || added === 0) break;
    }
    return pools;
  }
}
