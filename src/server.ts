import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { analyzeSolanaToken } from "./analyzer.js";
import {
  computeAndSaveBaselines,
  DEFAULT_BASELINES_FILE,
  loadBaselines,
  type BaselinesFile,
} from "./baselines.js";
import { DiskCache } from "./cache.js";
import { CoinGeckoClient, NotFoundError, RateLimitError } from "./client.js";
import {
  resolveDeepCloneTimeoutMs,
  resolveEnableDeep,
  runDeepScan,
  sanitizeDeepText,
  type DeepScanResult,
} from "./deepScan.js";
import { computeMetrics, type MetricsReport } from "./metrics.js";
import {
  scoreTokenAnalysis,
  type RiskLevel,
  type SignalSubscore,
  type TokenRiskScoreOutput,
} from "./scorer.js";
import {
  DEFAULT_SNAPSHOTS_DIR,
  selectSnapshotCandidates,
  type PoolDiscoverySource,
  type SnapshotCompareReport,
  type SnapshotFile,
} from "./snapshots.js";
import {
  getSolanaMintAccount,
  getSolanaTopHolders,
  type SolanaMintInfo,
  type TopHoldersInfo,
} from "./solanaRpc.js";
import type { TokenAnalysisOutput } from "./types.js";
import {
  BudgetExhaustedError,
  DEFAULT_USAGE_FILE,
  getDailyUsageStatus,
  recordCoinGeckoUsage,
  resolveDailyCallBudget,
} from "./usage.js";

export const SOLANA_BASE58_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const DEFAULT_SERVER_PORT = 3000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const MIN_SERVER_CACHE_TTL_SECONDS = 60;
export const MAX_SERVER_CACHE_TTL_SECONDS = 300;
export const DEFAULT_SERVER_CACHE_TTL_SECONDS = 120;
export const MIN_FEED_REFRESH_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
export const DEFAULT_FEED_REFRESH_INTERVAL_MS = MIN_FEED_REFRESH_INTERVAL_MS;
export const DEFAULT_FEED_COUNT = 30;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_RATE_LIMIT_MAX = 60;
export const DEFAULT_FEED_CACHE_FILE = path.join(".cache", "feed.json");

export interface ServerSubscoreWithReasons extends SignalSubscore {
  reasons: string[];
}

export interface ApiScoreResponse extends TokenRiskScoreOutput {
  level: RiskLevel;
  subscores: ServerSubscoreWithReasons[];
}

export interface FeedTokenItem {
  scoringVersion?: string;
  source: PoolDiscoverySource;
  tokenAddress: string;
  symbol: string | null;
  name: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  totalLiquidityUsd: number | null;
  liquidityDisplay?: string;
  liquidityNote?: string;
  volume24hUsd: number | null;
  tokenAgeDays: number | null;
  riskScore: number;
  level: RiskLevel;
  riskLevel: RiskLevel;
  controlFlags: string[];
  ageBaseline: TokenRiskScoreOutput["ageBaseline"];
  primaryDrivers: string[];
}

export interface ApiFeedResponse {
  updatedAt: string;
  nextRefreshAt: string;
  refreshIntervalSeconds: number;
  count: number;
  cached: boolean;
  stale: boolean;
  refreshStats?: {
    apiCalls: number;
    cacheHits: number;
  };
  tokens: FeedTokenItem[];
}

export interface ApiStudyResponse {
  generatedAt: string;
  baselines: BaselinesFile | null;
  latestMetrics: MetricsReport | null;
  latestComparisons: MetricsReport[];
}

export interface ApiErrorPayload {
  error: string;
  message: string;
}

export interface ScoreEndpointDeps {
  scoreToken: (
    address: string,
    options: { deep: boolean; baselines: BaselinesFile | null }
  ) => Promise<ApiScoreResponse>;
}

export interface FeedEndpointDeps {
  fetchFeed: () => Promise<ApiFeedResponse>;
}

export interface StudyEndpointDeps {
  loadStudy: () => Promise<ApiStudyResponse>;
}

export interface TailwatchServerOptions {
  port?: number;
  host?: string;
  corsOrigin?: string;
  requestTimeoutMs?: number;
  cacheTtlSeconds?: number;
  rateLimitWindowMs?: number;
  rateLimitMaxRequests?: number;
  trustProxy?: boolean;
  feedRefreshIntervalMs?: number;
  feedCacheFile?: string;
  feedCount?: number;
  enableDeep?: boolean;
  usageFile?: string;
  dailyCallBudget?: number | null;
  snapshotsDir?: string;
  comparisonsDir?: string;
  baselinesFile?: string;
  logger?: (line: string) => void;
  nowFn?: () => number;
  scoreTokenFn?: ScoreEndpointDeps["scoreToken"];
  fetchFeedFn?: FeedEndpointDeps["fetchFeed"];
  loadStudyFn?: StudyEndpointDeps["loadStudy"];
}

interface TtlEntry<T> {
  value: T;
  expiresAt: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function isValidSolanaAddress(address: string): boolean {
  return SOLANA_BASE58_ADDRESS_RE.test(address);
}

/**
 * Clamps server cache TTL into the required 60s to 300s window.
 */
export function resolveServerCacheTtlSeconds(override?: number): number {
  const candidate =
    override ??
    Number(
      process.env.TAILWATCH_SERVER_CACHE_TTL_SECONDS ??
        process.env.SERVER_CACHE_TTL_SECONDS ??
        DEFAULT_SERVER_CACHE_TTL_SECONDS
    );
  if (!Number.isFinite(candidate)) {
    return DEFAULT_SERVER_CACHE_TTL_SECONDS;
  }
  return Math.min(
    MAX_SERVER_CACHE_TTL_SECONDS,
    Math.max(MIN_SERVER_CACHE_TTL_SECONDS, Math.round(candidate))
  );
}

/**
 * Enforces a minimum 30-minute refresh interval for the lazy feed cache.
 */
export function resolveFeedRefreshIntervalMs(override?: number): number {
  if (override !== undefined && Number.isFinite(override)) {
    return Math.max(MIN_FEED_REFRESH_INTERVAL_MS, Math.round(override));
  }
  const minsRaw =
    process.env.TAILWATCH_FEED_REFRESH_MINUTES ?? process.env.FEED_REFRESH_MINUTES;
  if (minsRaw !== undefined && minsRaw.trim() !== "") {
    const mins = Number(minsRaw);
    if (Number.isFinite(mins)) {
      return Math.max(MIN_FEED_REFRESH_INTERVAL_MS, Math.round(mins * 60 * 1000));
    }
  }
  return DEFAULT_FEED_REFRESH_INTERVAL_MS;
}

/**
 * Strips API keys, RPC credentials, query keys, and temp directories from errors/logs.
 */
export function sanitizeServerText(raw: string): string {
  let cleaned = sanitizeDeepText(raw);

  const sensitiveEnvVars = [
    "COINGECKO_API_KEY",
    "SOLANA_RPC_URL",
    "RPC_API_KEY",
    "HELIUS_API_KEY",
  ];
  for (const keyName of sensitiveEnvVars) {
    const val = process.env[keyName];
    if (val && val.trim().length > 4) {
      cleaned = cleaned.split(val).join("[REDACTED]");
    }
  }

  cleaned = cleaned.replace(
    /((?:api[-_]?key|apikey|auth[-_]?token|x-cg-pro-api-key)\s*[:=]\s*["']?)[^\s"'&]+/gi,
    "$1[REDACTED]"
  );
  cleaned = cleaned.replace(/([?&](?:api[-_]?key|key|token)=)[^&\s"']+/gi, "$1[REDACTED]");
  cleaned = cleaned.replace(/\bCG-[A-Za-z0-9_-]{10,}\b/g, "[REDACTED]");
  return cleaned;
}

export function resolveCorsHeaders(
  requestOrigin: string | undefined,
  configuredOrigin: string
): Record<string, string> {
  const trimmed = configuredOrigin.trim();
  const baseHeaders: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
  };

  if (!trimmed) {
    return baseHeaders;
  }

  if (trimmed === "*") {
    return {
      ...baseHeaders,
      "Access-Control-Allow-Origin": "*",
    };
  }

  const allowed = trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (requestOrigin && allowed.includes(requestOrigin)) {
    return {
      ...baseHeaders,
      "Access-Control-Allow-Origin": requestOrigin,
      Vary: "Origin",
    };
  }

  if (allowed.length === 1 && !requestOrigin) {
    return {
      ...baseHeaders,
      "Access-Control-Allow-Origin": allowed[0],
      Vary: "Origin",
    };
  }

  return {
    ...baseHeaders,
    Vary: "Origin",
  };
}

export function formatApiScoreResponse(
  scored: TokenRiskScoreOutput,
  includeDeepScan: boolean
): ApiScoreResponse {
  const base: ApiScoreResponse = {
    scoringVersion: scored.scoringVersion,
    ...(scored.liquidityNote ? { liquidityNote: scored.liquidityNote } : {}),
    ...(scored.liquidityDisplay ? { liquidityDisplay: scored.liquidityDisplay } : {}),
    ...(scored.liquidityToFdvDisplay ? { liquidityToFdvDisplay: scored.liquidityToFdvDisplay } : {}),
    tokenAddress: scored.tokenAddress,
    symbol: scored.symbol,
    name: scored.name,
    isStablecoin: scored.isStablecoin,
    isEstablished: scored.isEstablished,
    riskScore: scored.riskScore,
    level: scored.riskLevel,
    riskLevel: scored.riskLevel,
    rawMarketScore: scored.rawMarketScore,
    establishedMarketDiscountApplied: scored.establishedMarketDiscountApplied,
    marketScore: scored.marketScore,
    controlsRawBump: scored.controlsRawBump,
    trustDiscountApplied: scored.trustDiscountApplied,
    controlsBump: scored.controlsBump,
    controlFlags: scored.controlFlags,
    ageBaseline: scored.ageBaseline ?? null,
    signals: scored.signals,
    subscores: scored.signals.map((sig) => ({
      ...sig,
      reasons: [sig.reason],
    })),
    reasons: scored.reasons,
  };

  if (includeDeepScan && scored.deepScan !== undefined) {
    base.deepScan = scored.deepScan;
  }

  return base;
}

function getCoinGeckoApiKeyFromEnv(): string {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error("Server COINGECKO_API_KEY configuration missing.");
  }
  return apiKey.trim();
}

async function defaultScoreToken(
  address: string,
  options: {
    deep: boolean;
    baselines: BaselinesFile | null;
    cache: DiskCache;
    usageFile: string;
    dailyCallBudget: number | null;
  }
): Promise<ApiScoreResponse> {
  const client = new CoinGeckoClient({
    apiKey: getCoinGeckoApiKeyFromEnv(),
    cache: options.cache,
    usageFilePath: options.usageFile,
    dailyCallBudget: options.dailyCallBudget,
  });

  try {
    const analysis: TokenAnalysisOutput = await analyzeSolanaToken(client, address);

    let mint: SolanaMintInfo | null = null;
    try {
      mint = await getSolanaMintAccount(analysis.tokenAddress, { cache: options.cache });
    } catch {
      mint = null;
    }

    let topHolders: TopHoldersInfo | null = null;
    try {
      topHolders = await getSolanaTopHolders(analysis.tokenAddress, {
        knownPoolAddresses: analysis.poolAddresses,
        totalSupplyRaw: mint?.supply ?? null,
        cache: options.cache,
        maxRetries: 0,
      });
    } catch {
      topHolders = null;
    }

    let deepScan: DeepScanResult | null | undefined;
    if (options.deep) {
      if (mint) {
        deepScan = await runDeepScan(analysis.tokenAddress, {
          mint,
          cache: options.cache,
        });
      } else {
        deepScan = {
          mintAddress: analysis.tokenAddress,
          status: "no_custom_program",
          message: "no custom program to scan",
          programId: null,
          verification: null,
          anchorPrograms: [],
          findings: [],
          findingsBySeverity: {},
          controlFlags: [],
        };
      }
    }

    const scored = scoreTokenAnalysis(analysis, {
      mint,
      topHolders,
      deepScan: options.deep ? deepScan : undefined,
      baselines: options.baselines,
    });

    return formatApiScoreResponse(scored, options.deep);
  } finally {
    const stats = client.getUsageStats();
    if (stats.apiCalls > 0 || stats.cacheHits > 0) {
      recordCoinGeckoUsage("server:score", stats, { filePath: options.usageFile });
    }
  }
}

async function defaultFetchFeed(options: {
  count: number;
  cache: DiskCache;
  refreshIntervalMs: number;
  baselinesFile: string;
  usageFile: string;
  dailyCallBudget: number | null;
}): Promise<ApiFeedResponse> {
  const client = new CoinGeckoClient({
    apiKey: getCoinGeckoApiKeyFromEnv(),
    cache: options.cache,
    usageFilePath: options.usageFile,
    dailyCallBudget: options.dailyCallBudget,
  });

  try {
    const [newPools, trendingPools] = await Promise.all([
      client.getSolanaNewPoolsPages(2),
      client.getSolanaTrendingPoolsPages(2),
    ]);

    const candidates = selectSnapshotCandidates(newPools, trendingPools, options.count, 0.5);
    const baselines = loadBaselines(options.baselinesFile);

    const tokens: FeedTokenItem[] = [];
    const batchSize = 10;
    for (let i = 0; i < candidates.length; i += batchSize) {
      const batch = candidates.slice(i, i + batchSize);
      const analyses = await Promise.all(
        batch.map(async ({ address, source }) => {
          try {
            const analysis = await analyzeSolanaToken(client, address, { maxPoolPages: 2 });
            return { source, analysis };
          } catch (err) {
            if (err instanceof BudgetExhaustedError) throw err;
            return null;
          }
        })
      );
      for (const item of analyses) {
        if (!item) continue;
        const scored = scoreTokenAnalysis(item.analysis, { baselines });
        const topDrivers = [...scored.signals]
          .filter((s) => !s.skipped && s.subscore !== null)
          .sort((a, b) => b.weightedContribution - a.weightedContribution)
          .slice(0, 2)
          .map((s) => `${s.label} (${s.subscore})`);
        tokens.push({
          scoringVersion: scored.scoringVersion,
          source: item.source,
          tokenAddress: item.analysis.tokenAddress,
          symbol: item.analysis.symbol,
          name: item.analysis.name,
          priceUsd: item.analysis.priceUsd,
          fdvUsd: item.analysis.fdvUsd,
          totalLiquidityUsd: item.analysis.totalLiquidityUsd,
          ...(scored.liquidityNote
            ? {
                liquidityNote: scored.liquidityNote,
                liquidityDisplay: scored.liquidityDisplay,
              }
            : {}),
          volume24hUsd: item.analysis.volume24hUsd,
          tokenAgeDays: item.analysis.tokenAgeDays,
          riskScore: scored.riskScore,
          level: scored.riskLevel,
          riskLevel: scored.riskLevel,
          controlFlags: scored.controlFlags,
          ageBaseline: scored.ageBaseline ?? null,
          primaryDrivers: topDrivers,
        });
      }
    }

    tokens.sort((a, b) => b.riskScore - a.riskScore);
    const stats = client.getUsageStats();
    const nowMs = Date.now();
    return {
      updatedAt: new Date(nowMs).toISOString(),
      nextRefreshAt: new Date(nowMs + options.refreshIntervalMs).toISOString(),
      refreshIntervalSeconds: Math.round(options.refreshIntervalMs / 1000),
      count: tokens.length,
      cached: true,
      stale: false,
      refreshStats: {
        apiCalls: stats.apiCalls,
        cacheHits: stats.cacheHits,
      },
      tokens,
    };
  } finally {
    const stats = client.getUsageStats();
    if (stats.apiCalls > 0 || stats.cacheHits > 0) {
      recordCoinGeckoUsage("server:feed", stats, { filePath: options.usageFile });
    }
  }
}

export function buildStudySummary(options: {
  snapshotsDir?: string;
  comparisonsDir?: string;
  baselinesFile?: string;
} = {}): ApiStudyResponse {
  const snapshotsDir = options.snapshotsDir ?? DEFAULT_SNAPSHOTS_DIR;
  const comparisonsDir = options.comparisonsDir ?? "comparisons";
  const baselinesFile = options.baselinesFile ?? DEFAULT_BASELINES_FILE;

  let baselines = loadBaselines(baselinesFile);
  if (!baselines && fs.existsSync(snapshotsDir) && fs.existsSync(comparisonsDir)) {
    baselines = computeAndSaveBaselines({
      snapshotsDir,
      comparisonsDir,
      outputFile: baselinesFile,
    });
  }

  const snapshotMap = new Map<string, SnapshotFile>();
  if (fs.existsSync(snapshotsDir)) {
    for (const file of fs.readdirSync(snapshotsDir).filter((f) => f.endsWith(".json")).sort()) {
      const fullPath = path.join(snapshotsDir, file);
      try {
        const snap = JSON.parse(fs.readFileSync(fullPath, "utf8")) as SnapshotFile;
        snapshotMap.set(fullPath, snap);
        snapshotMap.set(path.resolve(fullPath), snap);
      } catch {
        // ignore invalid snapshot json
      }
    }
  }

  const compareReports: Array<{ file: string; report: SnapshotCompareReport }> = [];
  if (fs.existsSync(comparisonsDir)) {
    for (const file of fs.readdirSync(comparisonsDir).filter((f) => f.endsWith(".json")).sort()) {
      const fullPath = path.join(comparisonsDir, file);
      try {
        const cmp = JSON.parse(fs.readFileSync(fullPath, "utf8")) as SnapshotCompareReport;
        if (Array.isArray(cmp.entries) && typeof cmp.snapshotFile === "string") {
          compareReports.push({ file: fullPath, report: cmp });
        }
      } catch {
        // ignore non-compare json (such as compare_schedule.json)
      }
    }
  }

  // Latest comparison per snapshot file, sorted newest first
  const latestBySnapshot = new Map<string, { file: string; report: SnapshotCompareReport }>();
  compareReports.sort((a, b) =>
    (a.report.comparedAt ?? "").localeCompare(b.report.comparedAt ?? "")
  );
  for (const item of compareReports) {
    latestBySnapshot.set(item.report.snapshotFile, item);
  }

  const latestComparisons: MetricsReport[] = [];
  for (const { file, report } of [...latestBySnapshot.values()].reverse()) {
    const snap =
      snapshotMap.get(report.snapshotFile) ??
      snapshotMap.get(path.resolve(report.snapshotFile)) ??
      null;
    latestComparisons.push(
      computeMetrics(snap, report, {
        snapshotFile: report.snapshotFile,
        compareFile: file,
        target: "failed",
      })
    );
  }

  // Pick largest evaluated sample among the latest comparisons as primary Evidence table
  const primary =
    [...latestComparisons].sort((a, b) => b.evaluatedCount - a.evaluatedCount)[0] ?? null;

  return {
    generatedAt: new Date().toISOString(),
    baselines,
    latestMetrics: primary,
    latestComparisons,
  };
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  if (res.headersSent) return;
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": statusCode === 200 ? "public, max-age=60" : "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

function sendError(
  res: http.ServerResponse,
  statusCode: number,
  error: string,
  message: string,
  extraHeaders: Record<string, string> = {}
): void {
  sendJson(
    res,
    statusCode,
    { error, message: sanitizeServerText(message) } satisfies ApiErrorPayload,
    extraHeaders
  );
}

function resolveClientIp(req: http.IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = req.headers["x-forwarded-for"];
    const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    if (first && first.trim()) {
      return first.split(",")[0].trim();
    }
  }
  return req.socket.remoteAddress ?? "unknown";
}

async function runWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new RequestTimeoutError(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

class RequestTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RequestTimeoutError";
  }
}

export interface TailwatchHttpServer {
  server: http.Server;
  start: () => Promise<{ port: number; host: string }>;
  stop: () => Promise<void>;
  refreshFeedNow: () => Promise<ApiFeedResponse>;
  getFeedSnapshot: () => ApiFeedResponse | null;
}

/**
 * Creates the Tailwatch HTTP API server with rate limiting, timeouts, CORS, TTL cache,
 * and background feed refreshing.
 */
export function createTailwatchServer(
  options: TailwatchServerOptions = {}
): TailwatchHttpServer {
  const defaultHost = process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";
  const host = options.host ?? process.env.HOST ?? defaultHost;
  const port = options.port ?? Number(process.env.PORT ?? DEFAULT_SERVER_PORT);
  const corsOrigin =
    options.corsOrigin ?? process.env.CORS_ORIGIN ?? process.env.TAILWATCH_CORS_ORIGIN ?? "*";
  const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const cacheTtlSeconds = resolveServerCacheTtlSeconds(options.cacheTtlSeconds);
  const cacheTtlMs = cacheTtlSeconds * 1000;
  const rateLimitWindowMs =
    options.rateLimitWindowMs ??
    (Number(process.env.TAILWATCH_RATE_LIMIT_WINDOW_MS) || DEFAULT_RATE_LIMIT_WINDOW_MS);
  const rateLimitMax =
    options.rateLimitMaxRequests ??
    (Number(process.env.TAILWATCH_RATE_LIMIT_MAX) || DEFAULT_RATE_LIMIT_MAX);
  const trustProxy = options.trustProxy ?? process.env.TAILWATCH_TRUST_PROXY === "1";
  const feedRefreshIntervalMs = resolveFeedRefreshIntervalMs(options.feedRefreshIntervalMs);
  const feedCacheFile = options.feedCacheFile ?? DEFAULT_FEED_CACHE_FILE;
  const feedCount = options.feedCount ?? DEFAULT_FEED_COUNT;
  const enableDeep = resolveEnableDeep(options.enableDeep);
  const deepTimeoutMs =
    options.requestTimeoutMs !== undefined
      ? requestTimeoutMs
      : Math.max(requestTimeoutMs, resolveDeepCloneTimeoutMs() + 15_000);
  const usageFile = options.usageFile ?? DEFAULT_USAGE_FILE;
  const dailyCallBudget = resolveDailyCallBudget(options.dailyCallBudget);
  const snapshotsDir = options.snapshotsDir ?? DEFAULT_SNAPSHOTS_DIR;
  const comparisonsDir = options.comparisonsDir ?? "comparisons";
  const baselinesFile = options.baselinesFile ?? DEFAULT_BASELINES_FILE;
  const logger = options.logger ?? ((line: string) => console.log(line));
  const nowFn = options.nowFn ?? Date.now;

  const diskCache = new DiskCache({ ttlMs: cacheTtlMs, nowFn });
  const scoreCache = new Map<string, TtlEntry<ApiScoreResponse>>();
  let studyCache: TtlEntry<ApiStudyResponse> | null = null;
  const rateLimits = new Map<string, RateLimitBucket>();

  let cachedFeed: ApiFeedResponse | null = null;
  if (fs.existsSync(feedCacheFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(feedCacheFile, "utf8")) as ApiFeedResponse;
      if (Array.isArray(parsed.tokens)) {
        cachedFeed = parsed;
      }
    } catch {
      cachedFeed = null;
    }
  }

  const scoreToken =
    options.scoreTokenFn ??
    ((addr: string, opts: { deep: boolean; baselines: BaselinesFile | null }) =>
      defaultScoreToken(addr, {
        ...opts,
        cache: diskCache,
        usageFile,
        dailyCallBudget,
      }));

  const fetchFeed =
    options.fetchFeedFn ??
    (() =>
      defaultFetchFeed({
        count: feedCount,
        cache: diskCache,
        refreshIntervalMs: feedRefreshIntervalMs,
        baselinesFile,
        usageFile,
        dailyCallBudget,
      }));

  const loadStudy =
    options.loadStudyFn ??
    (async () =>
      buildStudySummary({
        snapshotsDir,
        comparisonsDir,
        baselinesFile,
      }));

  let inFlightFeedRefresh: Promise<ApiFeedResponse> | null = null;
  let lastFeedAttemptMs = cachedFeed ? Date.parse(cachedFeed.updatedAt) || 0 : 0;

  async function refreshFeedNow(): Promise<ApiFeedResponse> {
    if (inFlightFeedRefresh) {
      return inFlightFeedRefresh;
    }
    lastFeedAttemptMs = nowFn();
    inFlightFeedRefresh = fetchFeed()
      .then((fresh) => {
        cachedFeed = fresh;
        try {
          fs.mkdirSync(path.dirname(feedCacheFile), { recursive: true });
          fs.writeFileSync(feedCacheFile, JSON.stringify(fresh, null, 2), "utf8");
        } catch {
          // ignore disk persistence failures for feed cache
        }
        return fresh;
      })
      .finally(() => {
        inFlightFeedRefresh = null;
      });
    return inFlightFeedRefresh;
  }

  function checkRateLimit(ip: string): {
    allowed: boolean;
    remaining: number;
    resetSeconds: number;
    retryAfterSeconds: number;
  } {
    const now = nowFn();
    let bucket = rateLimits.get(ip);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + rateLimitWindowMs };
      rateLimits.set(ip, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, rateLimitMax - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    const allowed = bucket.count <= rateLimitMax;
    return {
      allowed,
      remaining,
      resetSeconds,
      retryAfterSeconds: resetSeconds,
    };
  }

  const server = http.createServer(async (req, res) => {
    const startedAt = nowFn();
    const method = (req.method ?? "GET").toUpperCase();
    const rawUrl = req.url ?? "/";
    let urlObj: URL;
    try {
      urlObj = new URL(rawUrl, "http://localhost");
    } catch {
      const corsHeaders = resolveCorsHeaders(req.headers.origin, corsOrigin);
      sendError(res, 400, "BAD_REQUEST", "Malformed request URL.", corsHeaders);
      return;
    }

    const pathname = urlObj.pathname;
    const corsHeaders = resolveCorsHeaders(req.headers.origin, corsOrigin);

    const finishLog = (statusCode: number) => {
      const durationMs = Math.max(0, nowFn() - startedAt);
      const clientIp = resolveClientIp(req, trustProxy);
      logger(
        sanitizeServerText(
          `[http] ${new Date(startedAt).toISOString()} ${method} ${pathname} ${statusCode} ${durationMs}ms ip=${clientIp}`
        )
      );
    };

    res.on("finish", () => {
      finishLog(res.statusCode);
    });

    if (method === "OPTIONS") {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    const clientIp = resolveClientIp(req, trustProxy);
    const rl = checkRateLimit(clientIp);
    const rlHeaders: Record<string, string> = {
      ...corsHeaders,
      "X-RateLimit-Limit": String(rateLimitMax),
      "X-RateLimit-Remaining": String(rl.remaining),
      "X-RateLimit-Reset": String(rl.resetSeconds),
    };

    if (!rl.allowed) {
      sendError(
        res,
        429,
        "RATE_LIMIT_EXCEEDED",
        `Rate limit exceeded. Try again in ${rl.retryAfterSeconds}s.`,
        { ...rlHeaders, "Retry-After": String(rl.retryAfterSeconds) }
      );
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      sendError(
        res,
        405,
        "METHOD_NOT_ALLOWED",
        `Method ${method} is not allowed. Only GET is supported.`,
        { ...rlHeaders, Allow: "GET, OPTIONS" }
      );
      return;
    }

    const effectiveTimeoutMs =
      pathname.startsWith("/api/score/") &&
      urlObj.searchParams.get("deep") === "1" &&
      enableDeep
        ? deepTimeoutMs
        : requestTimeoutMs;

    try {
      await runWithTimeout(
        (async () => {
          if (pathname === "/api/health") {
            const budgetStatus = getDailyUsageStatus({
              filePath: usageFile,
              budgetLimit: dailyCallBudget,
              nowFn: () => new Date(nowFn()),
            });
            sendJson(
              res,
              200,
              {
                status: "ok",
                service: "tailwatch",
                timestamp: new Date(nowFn()).toISOString(),
                cacheTtlSeconds,
                requestTimeoutSeconds: Math.round(requestTimeoutMs / 1000),
                deepScanEnabled: enableDeep,
                dailyBudget: budgetStatus,
                feed: {
                  ready: cachedFeed !== null,
                  count: cachedFeed?.count ?? 0,
                  updatedAt: cachedFeed?.updatedAt ?? null,
                  refreshMode: "lazy",
                  refreshIntervalSeconds: Math.round(feedRefreshIntervalMs / 1000),
                },
              },
              rlHeaders
            );
            return;
          }

          if (pathname === "/api/score" || pathname === "/api/score/") {
            sendError(
              res,
              400,
              "INVALID_ADDRESS",
              "Missing Solana token address in /api/score/:address.",
              rlHeaders
            );
            return;
          }

          if (pathname.startsWith("/api/score/")) {
            const rawAddress = pathname.slice("/api/score/".length);
            let address: string;
            try {
              address = decodeURIComponent(rawAddress).trim();
            } catch {
              sendError(
                res,
                400,
                "INVALID_ADDRESS",
                "Invalid percent-encoding in token address.",
                rlHeaders
              );
              return;
            }

            if (address.includes("/") || !isValidSolanaAddress(address)) {
              sendError(
                res,
                400,
                "INVALID_ADDRESS",
                "Invalid Solana address: expected base58 string between 32 and 44 characters.",
                rlHeaders
              );
              return;
            }

            const includeDeep = urlObj.searchParams.get("deep") === "1";
            if (includeDeep && !enableDeep) {
              sendError(
                res,
                403,
                "DEEP_SCAN_DISABLED",
                "Deep repository scanning is disabled on this server (ENABLE_DEEP=false).",
                rlHeaders
              );
              return;
            }
            const cacheKey = `${address}:deep=${includeDeep ? "1" : "0"}`;
            const now = nowFn();
            const hit = scoreCache.get(cacheKey);
            if (hit && now < hit.expiresAt) {
              sendJson(res, 200, hit.value, { ...rlHeaders, "X-Cache": "HIT" });
              return;
            }

            const budgetStatus = getDailyUsageStatus({
              filePath: usageFile,
              budgetLimit: dailyCallBudget,
              nowFn: () => new Date(now),
            });
            if (budgetStatus.exhausted) {
              if (hit) {
                sendJson(res, 200, hit.value, { ...rlHeaders, "X-Cache": "STALE-BUDGET" });
                return;
              }
              throw new BudgetExhaustedError(
                budgetStatus.date,
                budgetStatus.used,
                budgetStatus.limit ?? 0
              );
            }

            const baselines = loadBaselines(baselinesFile);
            try {
              const rawResult = await scoreToken(address, {
                deep: includeDeep,
                baselines,
              });
              const formatted = formatApiScoreResponse(rawResult, includeDeep);
              scoreCache.set(cacheKey, {
                value: formatted,
                expiresAt: now + cacheTtlMs,
              });
              sendJson(res, 200, formatted, { ...rlHeaders, "X-Cache": "MISS" });
              return;
            } catch (err) {
              if (err instanceof BudgetExhaustedError && hit) {
                sendJson(res, 200, hit.value, { ...rlHeaders, "X-Cache": "STALE-BUDGET" });
                return;
              }
              throw err;
            }
          }

          if (pathname === "/api/feed") {
            const now = nowFn();
            const budgetStatus = getDailyUsageStatus({
              filePath: usageFile,
              budgetLimit: dailyCallBudget,
              nowFn: () => new Date(now),
            });

            if (cachedFeed) {
              const updatedMs = Date.parse(cachedFeed.updatedAt);
              const isStale =
                !Number.isFinite(updatedMs) || now - updatedMs >= feedRefreshIntervalMs;
              const cooldownElapsed = now - lastFeedAttemptMs >= feedRefreshIntervalMs;
              if (isStale && cooldownElapsed && !inFlightFeedRefresh && !budgetStatus.exhausted) {
                void refreshFeedNow().catch((err) => {
                  const msg = err instanceof Error ? err.message : String(err);
                  logger(sanitizeServerText(`[feed] lazy refresh failed: ${msg}`));
                });
              }
              sendJson(
                res,
                200,
                {
                  ...cachedFeed,
                  cached: true,
                  stale: isStale,
                } satisfies ApiFeedResponse,
                {
                  ...rlHeaders,
                  "X-Cache": budgetStatus.exhausted && isStale ? "STALE-BUDGET" : "HIT",
                }
              );
              return;
            }

            if (budgetStatus.exhausted) {
              throw new BudgetExhaustedError(
                budgetStatus.date,
                budgetStatus.used,
                budgetStatus.limit ?? 0
              );
            }

            const populated = await refreshFeedNow();
            sendJson(
              res,
              200,
              {
                ...populated,
                cached: false,
                stale: false,
              } satisfies ApiFeedResponse,
              { ...rlHeaders, "X-Cache": "MISS" }
            );
            return;
          }

          if (pathname === "/api/study") {
            const now = nowFn();
            if (studyCache && now < studyCache.expiresAt) {
              sendJson(res, 200, studyCache.value, { ...rlHeaders, "X-Cache": "HIT" });
              return;
            }
            const summary = await loadStudy();
            studyCache = {
              value: summary,
              expiresAt: now + cacheTtlMs,
            };
            sendJson(res, 200, summary, { ...rlHeaders, "X-Cache": "MISS" });
            return;
          }

          sendError(
            res,
            404,
            "NOT_FOUND",
            `Route ${pathname} was not found.`,
            rlHeaders
          );
        })(),
        effectiveTimeoutMs
      );
    } catch (err) {
      if (err instanceof RequestTimeoutError) {
        sendError(res, 504, "REQUEST_TIMEOUT", err.message, rlHeaders);
        return;
      }
      if (err instanceof NotFoundError) {
        sendError(res, 404, "TOKEN_NOT_FOUND", err.message, rlHeaders);
        return;
      }
      if (err instanceof BudgetExhaustedError) {
        sendError(res, 503, "BUDGET_EXHAUSTED", err.message, rlHeaders);
        return;
      }
      if (err instanceof RateLimitError) {
        sendError(
          res,
          503,
          "UPSTREAM_RATE_LIMITED",
          "Upstream market data provider rate limit reached; please retry shortly.",
          rlHeaders
        );
        return;
      }
      const message = err instanceof Error ? err.message : "Unexpected server error.";
      sendError(res, 500, "INTERNAL_ERROR", message, rlHeaders);
    }
  });

  server.requestTimeout = requestTimeoutMs;

  return {
    server,
    async start(): Promise<{ port: number; host: string }> {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          server.removeListener("error", reject);
          resolve();
        });
      });

      const addr = server.address();
      const boundPort = typeof addr === "object" && addr ? addr.port : port;
      return { port: boundPort, host };
    },
    async stop(): Promise<void> {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
    refreshFeedNow,
    getFeedSnapshot(): ApiFeedResponse | null {
      return cachedFeed;
    },
  };
}
