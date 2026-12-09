import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { CoinGeckoClient, NotFoundError, RateLimitError } from "../src/client.js";
import { scoreTokenAnalysis } from "../src/scorer.js";
import {
  buildStudySummary,
  createTailwatchServer,
  formatApiScoreResponse,
  isValidSolanaAddress,
  MIN_FEED_REFRESH_INTERVAL_MS,
  resolveFeedRefreshIntervalMs,
  resolveServerCacheTtlSeconds,
  sanitizeServerText,
  type ApiFeedResponse,
  type ApiStudyResponse,
} from "../src/server.js";
import {
  BudgetExhaustedError,
  consumeDailyCallBudget,
  getDailyUsageStatus,
} from "../src/usage.js";
import type { TokenAnalysisOutput } from "../src/types.js";

const VALID_MINT = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const VALID_MINT_32 = "11111111111111111111111111111112";

function makeSampleAnalysis(addr = VALID_MINT): TokenAnalysisOutput {
  return {
    tokenAddress: addr,
    symbol: "JUP",
    name: "Jupiter",
    priceUsd: 1.1,
    fdvUsd: 1_000_000_000,
    totalLiquidityUsd: 15_000_000,
    volume24hUsd: 8_000_000,
    numberOfPools: 12,
    poolsTruncated: false,
    oldestPoolCreatedAt: "2024-01-31T00:00:00Z",
    tokenAgeDays: 300,
    topPool: { address: "pool1", name: "JUP / SOL", liquidityUsd: 7_000_000 },
    topPoolLiquidityShare: 0.46,
    topPoolLiquiditySharePercent: 46,
    largestSingleDayPriceMove7d: {
      date: "2026-12-05",
      timestamp: 1796428800,
      percentChange: 8.5,
      absPercentChange: 8.5,
      open: 1.0,
      close: 1.085,
    },
    largestIntradayRange7d: {
      date: "2026-12-05",
      timestamp: 1796428800,
      rangeRatio: 0.12,
      rangePercent: 12,
      high: 1.12,
      low: 1.0,
    },
    dailyCandleCount7d: 7,
    shortHorizon: {
      priceChangeM5Pct: 0.5,
      priceChangeH1Pct: 1.2,
      volumeH1Usd: 300_000,
      txnsM5: { buys: 20, sells: 15, buyers: 12, sellers: 10, uniqueTraders: 20 },
      txnsH1: { buys: 180, sells: 160, buyers: 95, sellers: 88, uniqueTraders: 150 },
    },
  };
}

describe("server helpers: address validation, cache TTL clamp, and secret redaction", () => {
  it("validates Solana base58 addresses (32 to 44 chars, base58 alphabet only)", () => {
    assert.equal(isValidSolanaAddress(VALID_MINT), true);
    assert.equal(isValidSolanaAddress(VALID_MINT_32), true);
    assert.equal(isValidSolanaAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), true);

    assert.equal(isValidSolanaAddress(""), false);
    assert.equal(isValidSolanaAddress("short123"), false);
    assert.equal(isValidSolanaAddress("1".repeat(31)), false);
    assert.equal(isValidSolanaAddress("1".repeat(45)), false);
    // Forbidden base58 chars: 0, O, I, l
    assert.equal(isValidSolanaAddress("0" + "1".repeat(31)), false);
    assert.equal(isValidSolanaAddress("O" + "1".repeat(31)), false);
    assert.equal(isValidSolanaAddress("I" + "1".repeat(31)), false);
    assert.equal(isValidSolanaAddress("l" + "1".repeat(31)), false);
    assert.equal(isValidSolanaAddress("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZN!DvCN"), false);
  });

  it("clamps server cache TTL strictly within 60 to 300 seconds", () => {
    assert.equal(resolveServerCacheTtlSeconds(10), 60);
    assert.equal(resolveServerCacheTtlSeconds(60), 60);
    assert.equal(resolveServerCacheTtlSeconds(180), 180);
    assert.equal(resolveServerCacheTtlSeconds(300), 300);
    assert.equal(resolveServerCacheTtlSeconds(999), 300);
  });

  it("redacts API keys and RPC credentials from error/log text", () => {
    const prevKey = process.env.COINGECKO_API_KEY;
    process.env.COINGECKO_API_KEY = "CG-live-secret-key-xyz123";
    try {
      const cleaned = sanitizeServerText(
        "Failed request with key CG-live-secret-key-xyz123 and ?api_key=heliusSecret999"
      );
      assert.ok(!cleaned.includes("CG-live-secret-key-xyz123"));
      assert.ok(!cleaned.includes("heliusSecret999"));
      assert.ok(cleaned.includes("[REDACTED]"));
    } finally {
      if (prevKey === undefined) delete process.env.COINGECKO_API_KEY;
      else process.env.COINGECKO_API_KEY = prevKey;
    }
  });
});

function createTestDispatcher(server: http.Server) {
  return async function dispatch(
    reqPath: string,
    opts: { method?: string; headers?: Record<string, string>; remoteAddress?: string } = {}
  ): Promise<{
    status: number;
    headers: { get: (name: string) => string | null };
    text: () => Promise<string>;
    json: () => Promise<unknown>;
  }> {
    return await new Promise((resolve) => {
      const normalizedHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(opts.headers ?? {})) {
        normalizedHeaders[k.toLowerCase()] = v;
      }
      const req = {
        method: opts.method ?? "GET",
        url: reqPath,
        headers: normalizedHeaders,
        socket: { remoteAddress: opts.remoteAddress ?? "127.0.0.1" },
      } as unknown as http.IncomingMessage;

      const res = new EventEmitter() as http.ServerResponse & {
        statusCode: number;
        headersSent: boolean;
      };
      const outHeaders: Record<string, string> = {};
      const chunks: Buffer[] = [];
      res.statusCode = 200;
      res.headersSent = false;

      res.writeHead = ((
        statusCode: number,
        headers?: Record<string, string | number | string[]>
      ) => {
        res.statusCode = statusCode;
        res.headersSent = true;
        if (headers && typeof headers === "object") {
          for (const [k, v] of Object.entries(headers)) {
            outHeaders[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v);
          }
        }
        return res;
      }) as http.ServerResponse["writeHead"];

      res.end = ((chunk?: unknown) => {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        res.headersSent = true;
        res.emit("finish");
        const bodyText = Buffer.concat(chunks).toString("utf8");
        resolve({
          status: res.statusCode,
          headers: {
            get: (name: string) => outHeaders[name.toLowerCase()] ?? null,
          },
          text: async () => bodyText,
          json: async () => JSON.parse(bodyText),
        });
        return res;
      }) as http.ServerResponse["end"];

      server.emit("request", req, res);
    });
  };
}

describe("Tailwatch HTTP API server", () => {
  it("serves health, validates addresses, respects ?deep=1 and TTL cache, and handles errors/rate-limit/timeouts/CORS", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-srv-"));
    const logs: string[] = [];
    let scoreCalls = 0;
    let fakeNow = 1_700_000_000_000;
    const prevKey = process.env.COINGECKO_API_KEY;
    process.env.COINGECKO_API_KEY = "CG-server-secret-token-777";

    const mockFeed: ApiFeedResponse = {
      updatedAt: "2026-12-07T10:00:00.000Z",
      nextRefreshAt: "2026-12-07T10:10:00.000Z",
      refreshIntervalSeconds: 600,
      count: 1,
      cached: true,
      stale: false,
      tokens: [
        {
          source: "trending_pools",
          tokenAddress: VALID_MINT,
          symbol: "JUP",
          name: "Jupiter",
          priceUsd: 1.1,
          fdvUsd: 1_000_000_000,
          totalLiquidityUsd: 15_000_000,
          volume24hUsd: 8_000_000,
          tokenAgeDays: 300,
          riskScore: 4.5,
          level: "LOW",
          riskLevel: "LOW",
          controlFlags: [],
          ageBaseline: null,
          primaryDrivers: ["Liquidity vs FDV (20)"],
        },
      ],
    };

    const mockStudy: ApiStudyResponse = {
      generatedAt: "2026-12-07T10:00:00.000Z",
      baselines: null,
      latestMetrics: null,
      latestComparisons: [],
    };

    const srv = createTailwatchServer({
      host: "127.0.0.1",
      port: 0,
      corsOrigin: "https://evidence.example.com",
      requestTimeoutMs: 120,
      cacheTtlSeconds: 120,
      rateLimitWindowMs: 60_000,
      rateLimitMaxRequests: 25,
      feedCacheFile: path.join(tmpDir, "feed.json"),
      enableDeep: true,
      usageFile: path.join(tmpDir, "usage.json"),
      dailyCallBudget: 100,
      logger: (line) => logs.push(line),
      nowFn: () => fakeNow,
      scoreTokenFn: async (address, { deep, baselines }) => {
        scoreCalls++;
        if (address === "NotFound111111111111111111111111111111111111") {
          throw new NotFoundError(`/tokens/${address}`, "Token not found");
        }
        if (address === "RateLimit11111111111111111111111111111111111") {
          throw new RateLimitError("/tokens/rate", "Too many requests");
        }
        if (address === "SecretLeak1111111111111111111111111111111111") {
          throw new Error("Upstream failed with CG-server-secret-token-777");
        }
        if (address === "S1owToken11111111111111111111111111111111111") {
          await new Promise((r) => setTimeout(r, 250));
        }

        const scored = scoreTokenAnalysis(makeSampleAnalysis(address), {
          baselines,
          deepScan: deep
            ? {
                mintAddress: address,
                status: "no_custom_program",
                message: "no custom program to scan",
                programId: null,
                verification: null,
                anchorPrograms: [],
                findings: [],
                findingsBySeverity: {},
                controlFlags: [],
              }
            : undefined,
        });
        return formatApiScoreResponse(scored, deep);
      },
      fetchFeedFn: async () => mockFeed,
      loadStudyFn: async () => mockStudy,
    });

    try {
      const dispatch = createTestDispatcher(srv.server);

      // 1. CORS OPTIONS preflight
      const optRes = await dispatch("/api/health", {
        method: "OPTIONS",
        headers: { Origin: "https://evidence.example.com" },
      });
      assert.equal(optRes.status, 204);
      assert.equal(
        optRes.headers.get("access-control-allow-origin"),
        "https://evidence.example.com"
      );

      // Disallowed origin gets no ACAO header
      const badCors = await dispatch("/api/health", {
        headers: { Origin: "https://evil.example.com" },
      });
      assert.equal(badCors.status, 200);
      assert.equal(badCors.headers.get("access-control-allow-origin"), null);

      // 2. /api/score/:address validation error cases -> 400 {error, message}
      for (const bad of ["bad", "0" + "1".repeat(31), "1".repeat(45), ""]) {
        const res = await dispatch(`/api/score/${bad}`);
        assert.equal(res.status, 400);
        const body = (await res.json()) as { error: string; message: string };
        assert.equal(body.error, "INVALID_ADDRESS");
        assert.equal(typeof body.message, "string");
      }

      // 3. Valid /api/score/:address without ?deep=1 omits deepScan and caches hits
      const scoreRes1 = await dispatch(`/api/score/${VALID_MINT}`);
      assert.equal(scoreRes1.status, 200);
      assert.equal(scoreRes1.headers.get("x-cache"), "MISS");
      const scoreBody1 = (await scoreRes1.json()) as Record<string, unknown>;
      assert.equal(scoreBody1.scoringVersion, "frozen-2026-12-06");
      assert.equal(typeof scoreBody1.riskScore, "number");
      assert.ok(["LOW", "MODERATE", "HIGH", "CRITICAL"].includes(String(scoreBody1.level)));
      assert.ok(Array.isArray(scoreBody1.subscores));
      assert.ok(Array.isArray(scoreBody1.controlFlags));
      assert.ok("ageBaseline" in scoreBody1);
      assert.equal("deepScan" in scoreBody1, false);

      const scoreRes2 = await dispatch(`/api/score/${VALID_MINT}`);
      assert.equal(scoreRes2.status, 200);
      assert.equal(scoreRes2.headers.get("x-cache"), "HIT");
      assert.equal(scoreCalls, 1);

      // 4. ?deep=1 includes deepScan
      const deepRes = await dispatch(`/api/score/${VALID_MINT}?deep=1`);
      assert.equal(deepRes.status, 200);
      assert.equal(deepRes.headers.get("x-cache"), "MISS");
      const deepBody = (await deepRes.json()) as Record<string, unknown>;
      assert.ok("deepScan" in deepBody);
      assert.equal((deepBody.deepScan as { status: string }).status, "no_custom_program");
      assert.equal(scoreCalls, 2);

      // 5. Upstream 404, 503 rate-limit, 500 redacted secret, 504 timeout
      const notFoundRes = await dispatch(
        "/api/score/NotFound111111111111111111111111111111111111"
      );
      assert.equal(notFoundRes.status, 404);
      assert.equal(((await notFoundRes.json()) as { error: string }).error, "TOKEN_NOT_FOUND");

      const upstreamRlRes = await dispatch(
        "/api/score/RateLimit11111111111111111111111111111111111"
      );
      assert.equal(upstreamRlRes.status, 503);
      assert.equal(
        ((await upstreamRlRes.json()) as { error: string }).error,
        "UPSTREAM_RATE_LIMITED"
      );

      const leakRes = await dispatch(
        "/api/score/SecretLeak1111111111111111111111111111111111"
      );
      assert.equal(leakRes.status, 500);
      const leakText = await leakRes.text();
      assert.ok(!leakText.includes("CG-server-secret-token-777"));
      assert.ok(leakText.includes("[REDACTED]"));

      const timeoutRes = await dispatch(
        "/api/score/S1owToken11111111111111111111111111111111111"
      );
      assert.equal(timeoutRes.status, 504);
      assert.equal(((await timeoutRes.json()) as { error: string }).error, "REQUEST_TIMEOUT");

      // 6. /api/feed and /api/study
      const feedRes = await dispatch("/api/feed");
      assert.equal(feedRes.status, 200);
      const feedBody = (await feedRes.json()) as ApiFeedResponse;
      assert.equal(feedBody.count, 1);

      const studyRes = await dispatch("/api/study");
      assert.equal(studyRes.status, 200);
      const studyBody = (await studyRes.json()) as ApiStudyResponse;
      assert.ok(Array.isArray(studyBody.latestComparisons));

      // 7. Unknown route -> 404, POST -> 405
      const unknownRes = await dispatch("/api/nope");
      assert.equal(unknownRes.status, 404);
      assert.equal(((await unknownRes.json()) as { error: string }).error, "NOT_FOUND");

      const postRes = await dispatch("/api/health", { method: "POST" });
      assert.equal(postRes.status, 405);
      assert.equal(((await postRes.json()) as { error: string }).error, "METHOD_NOT_ALLOWED");

      // 8. Per-IP rate limit -> 429 (isolated by IP)
      let hit429 = false;
      for (let i = 0; i < 20; i++) {
        const r = await dispatch("/api/health");
        if (r.status === 429) {
          hit429 = true;
          const rlBody = (await r.json()) as { error: string; message: string };
          assert.equal(rlBody.error, "RATE_LIMIT_EXCEEDED");
          break;
        }
      }
      assert.equal(hit429, true);

      // Different IP is unaffected by first IP's rate limit
      const otherIpRes = await dispatch("/api/health", { remoteAddress: "10.0.0.2" });
      assert.equal(otherIpRes.status, 200);

      // Ensure no secret leaked into logs
      assert.ok(logs.every((l) => !l.includes("CG-server-secret-token-777")));
    } finally {
      await srv.stop();
      if (prevKey === undefined) delete process.env.COINGECKO_API_KEY;
      else process.env.COINGECKO_API_KEY = prevKey;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces >=30m lazy feed refresh and serves cache or 503 BUDGET_EXHAUSTED when daily budget runs out", async () => {
    assert.equal(resolveFeedRefreshIntervalMs(60_000), MIN_FEED_REFRESH_INTERVAL_MS);
    assert.equal(resolveFeedRefreshIntervalMs(45 * 60_000), 45 * 60_000);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-budget-"));
    const usageFile = path.join(tmpDir, "usage.json");
    const feedCacheFile = path.join(tmpDir, "feed.json");
    let fakeNow = Date.parse("2026-12-07T10:00:00.000Z");
    let feedFetchCalls = 0;

    try {
      // 1. CoinGeckoClient enforces dailyCallBudget in usage.json
      let httpHits = 0;
      const budgetClient = new CoinGeckoClient({
        apiKey: "test-key",
        cache: null,
        usageFilePath: usageFile,
        dailyCallBudget: 2,
        fetchFn: async () => {
          httpHits++;
          return new Response(
            JSON.stringify({ data: { id: "t", type: "token", attributes: { address: "A" } } }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        },
      });
      await budgetClient.getSolanaToken("A");
      await budgetClient.getSolanaToken("B");
      await assert.rejects(() => budgetClient.getSolanaToken("C"), BudgetExhaustedError);
      assert.equal(httpHits, 2);
      const status = getDailyUsageStatus({
        filePath: usageFile,
        budgetLimit: 2,
        nowFn: () => new Date(),
      });
      assert.equal(status.used, 2);
      assert.equal(status.exhausted, true);

      // 2. Server with fresh usage file & dailyCallBudget = 1
      const usageServerFile = path.join(tmpDir, "usage_server.json");
      const srv = createTailwatchServer({
        feedCacheFile,
        usageFile: usageServerFile,
        dailyCallBudget: 1,
        cacheTtlSeconds: 60,
        feedRefreshIntervalMs: MIN_FEED_REFRESH_INTERVAL_MS,
        nowFn: () => fakeNow,
        fetchFeedFn: async () => {
          feedFetchCalls++;
          consumeDailyCallBudget({
            filePath: usageServerFile,
            budgetLimit: 1,
            nowFn: () => new Date(fakeNow),
          });
          return {
            updatedAt: new Date(fakeNow).toISOString(),
            nextRefreshAt: new Date(fakeNow + MIN_FEED_REFRESH_INTERVAL_MS).toISOString(),
            refreshIntervalSeconds: 1800,
            count: 1,
            cached: true,
            stale: false,
            tokens: [],
          };
        },
        scoreTokenFn: async (address, { baselines }) => {
          const scored = scoreTokenAnalysis(makeSampleAnalysis(address), { baselines });
          return formatApiScoreResponse(scored, false);
        },
      });

      const dispatch = createTestDispatcher(srv.server);

      // Feed is strictly lazy: 0 calls before /api/feed is hit
      assert.equal(feedFetchCalls, 0);

      // First /api/feed triggers cold lazy fetch (consuming 1/1 daily budget)
      const f1 = await dispatch("/api/feed");
      assert.equal(f1.status, 200);
      assert.equal(feedFetchCalls, 1);

      // Advancing 10m stays inside 30m minimum -> serves cache, no refresh
      fakeNow += 10 * 60_000;
      const f2 = await dispatch("/api/feed");
      assert.equal(f2.status, 200);
      assert.equal((await f2.json() as ApiFeedResponse).stale, false);
      assert.equal(feedFetchCalls, 1);

      // Advancing past 30m while budget exhausted -> serves stale cache without throwing 503
      fakeNow += 25 * 60_000;
      const f3 = await dispatch("/api/feed");
      assert.equal(f3.status, 200);
      assert.equal(f3.headers.get("x-cache"), "STALE-BUDGET");
      assert.equal(((await f3.json()) as ApiFeedResponse).stale, true);
      assert.equal(feedFetchCalls, 1);

      // Uncached /api/score/:address when daily budget is exhausted -> 503 BUDGET_EXHAUSTED
      const sExhausted = await dispatch(`/api/score/${VALID_MINT}`);
      assert.equal(sExhausted.status, 503);
      assert.equal(
        ((await sExhausted.json()) as { error: string }).error,
        "BUDGET_EXHAUSTED"
      );

      // If /api/score/:address WAS previously cached before exhaustion, expired entry is served stale!
      consumeDailyCallBudget({
        filePath: usageServerFile,
        budgetLimit: 10,
        nowFn: () => new Date(fakeNow),
      });
      const srv2 = createTailwatchServer({
        feedCacheFile: path.join(tmpDir, "feed2.json"),
        usageFile: usageServerFile,
        dailyCallBudget: 3, // 2 used above, room for 1 more call
        cacheTtlSeconds: 60,
        nowFn: () => fakeNow,
        scoreTokenFn: async (address, { baselines }) => {
          consumeDailyCallBudget({
            filePath: usageServerFile,
            budgetLimit: 3,
            nowFn: () => new Date(fakeNow),
          });
          const scored = scoreTokenAnalysis(makeSampleAnalysis(address), { baselines });
          return formatApiScoreResponse(scored, false);
        },
      });
      const dispatch2 = createTestDispatcher(srv2.server);
      const warm = await dispatch2(`/api/score/${VALID_MINT}`);
      assert.equal(warm.status, 200);
      // Advance past 60s cache TTL; budget (3/3) is now exhausted -> stale cached response served!
      fakeNow += 120_000;
      const staleCached = await dispatch2(`/api/score/${VALID_MINT}`);
      assert.equal(staleCached.status, 200);
      assert.equal(staleCached.headers.get("x-cache"), "STALE-BUDGET");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("buildStudySummary works cleanly when gitignored snapshots directory is absent", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-study-nosnap-"));
    try {
      const comparisonsDir = path.join(tmpDir, "comparisons");
      const baselinesFile = path.join(tmpDir, "baselines.json");
      fs.mkdirSync(comparisonsDir, { recursive: true });
      fs.writeFileSync(
        baselinesFile,
        JSON.stringify({
          generatedAt: "2026-12-07T00:00:00Z",
          snapshotsUsed: ["snapshots/s1.json"],
          comparisonsUsed: ["comparisons/c1.json"],
          effectiveSampleSize: 2,
          totalFailed: 1,
          totalSurviving: 1,
          lowSampleWarning: true,
          buckets: [],
        })
      );
      fs.writeFileSync(
        path.join(comparisonsDir, "compare_c1.json"),
        JSON.stringify({
          snapshotFile: "snapshots/s1.json",
          snapshotCreatedAt: "2026-12-06T08:00:00Z",
          comparedAt: "2026-12-07T10:00:00Z",
          elapsedHours: 26,
          outcomeWindow: "24h",
          entries: [
            {
              tokenAddress: "A",
              status: "ok",
              originalScore: 75,
              outcome: "collapsed",
              collapsed: true,
              dead: false,
              failed: true,
            },
            {
              tokenAddress: "B",
              status: "ok",
              originalScore: 15,
              outcome: "stable",
              collapsed: false,
              dead: false,
              failed: false,
            },
          ],
        })
      );

      const summary = buildStudySummary({
        snapshotsDir: path.join(tmpDir, "missing-snapshots"),
        comparisonsDir,
        baselinesFile,
      });

      assert.equal(summary.baselines?.effectiveSampleSize, 2);
      assert.equal(summary.latestComparisons.length, 1);
      assert.equal(summary.latestMetrics?.evaluatedCount, 2);
      assert.equal(summary.latestMetrics?.failedCount, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("defaults ENABLE_DEEP to false in production and returns {error:'DEEP_SCAN_DISABLED'} for ?deep=1", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-nodeep-"));
    const prevNodeEnv = process.env.NODE_ENV;
    const prevEnableDeep = process.env.ENABLE_DEEP;
    try {
      delete process.env.ENABLE_DEEP;
      process.env.NODE_ENV = "production";

      const srv = createTailwatchServer({
        feedCacheFile: path.join(tmpDir, "feed.json"),
        usageFile: path.join(tmpDir, "usage.json"),
        scoreTokenFn: async (address, { deep, baselines }) => {
          const scored = scoreTokenAnalysis(makeSampleAnalysis(address), { baselines });
          return formatApiScoreResponse(scored, deep);
        },
      });
      const dispatch = createTestDispatcher(srv.server);

      const healthRes = await dispatch("/api/health");
      assert.equal(healthRes.status, 200);
      assert.equal(((await healthRes.json()) as { deepScanEnabled: boolean }).deepScanEnabled, false);

      // Normal scan still succeeds
      const okRes = await dispatch(`/api/score/${VALID_MINT}`);
      assert.equal(okRes.status, 200);

      // ?deep=1 returns 403 {error:"DEEP_SCAN_DISABLED", message}
      const deepRes = await dispatch(`/api/score/${VALID_MINT}?deep=1`);
      assert.equal(deepRes.status, 403);
      const body = (await deepRes.json()) as { error: string; message: string };
      assert.equal(body.error, "DEEP_SCAN_DISABLED");
      assert.ok(body.message.includes("ENABLE_DEEP"));
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevEnableDeep === undefined) delete process.env.ENABLE_DEEP;
      else process.env.ENABLE_DEEP = prevEnableDeep;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
