import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { DiskCache } from "../src/cache.js";
import { CoinGeckoClient } from "../src/client.js";
import {
  compareSnapshot,
  createSnapshot,
  evaluateTokenOutcome,
  formatCompareTable,
  selectSnapshotCandidates,
} from "../src/snapshots.js";
import { SPL_TOKEN_PROGRAM_ID, getSolanaMintAccount } from "../src/solanaRpc.js";
import type { PoolResource } from "../src/types.js";
import { recordCoinGeckoUsage } from "../src/usage.js";

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("DiskCache", () => {
  it("caches CoinGecko and RPC responses until TTL expires and respects bypassCache", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-cache-"));
    try {
      let nowMs = 1_000_000;
      const cache = new DiskCache({
        dir: tmpDir,
        ttlMs: 5_000,
        nowFn: () => nowMs,
      });

      let cgCalls = 0;
      const cgClient = new CoinGeckoClient({
        apiKey: "test-key",
        cache,
        fetchFn: async () => {
          cgCalls++;
          return makeJsonResponse(200, {
            data: {
              id: "solana_TOK",
              type: "token",
              attributes: { address: "TOK", price_usd: String(cgCalls) },
            },
          });
        },
      });

      const first = await cgClient.getSolanaToken("TOK");
      const second = await cgClient.getSolanaToken("TOK");
      assert.equal(cgCalls, 1);
      assert.equal(first.data.attributes.price_usd, "1");
      assert.equal(second.data.attributes.price_usd, "1");

      const bypassed = await cgClient.getSolanaToken("TOK", { bypassCache: true });
      assert.equal(cgCalls, 2);
      assert.equal(bypassed.data.attributes.price_usd, "2");

      nowMs += 6_000;
      const expired = await cgClient.getSolanaToken("TOK");
      assert.equal(cgCalls, 3);
      assert.equal(expired.data.attributes.price_usd, "3");

      let rpcCalls = 0;
      const rpcFetch: typeof fetch = async () => {
        rpcCalls++;
        return makeJsonResponse(200, {
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: {
              owner: SPL_TOKEN_PROGRAM_ID,
              data: {
                program: "spl-token",
                parsed: {
                  type: "mint",
                  info: { decimals: 6, mintAuthority: null, freezeAuthority: null, isInitialized: true, supply: "100" },
                },
              },
            },
          },
        });
      };

      await getSolanaMintAccount("MINT1", { cache, fetchFn: rpcFetch });
      await getSolanaMintAccount("MINT1", { cache, fetchFn: rpcFetch });
      assert.equal(rpcCalls, 1);
      nowMs += 6_000;
      await getSolanaMintAccount("MINT1", { cache, fetchFn: rpcFetch });
      assert.equal(rpcCalls, 2);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("snapshot & compare", () => {
  it("defaults candidate selection to mostly new_pools (80%)", () => {
    const mkPools = (prefix: string, n: number): PoolResource[] =>
      Array.from({ length: n }, (_, i) => ({
        id: `solana_${prefix}_pool_${i}`,
        type: "pool",
        attributes: { address: `${prefix}_pool_${i}` },
        relationships: {
          base_token: { data: { id: `solana_${prefix}_TOK_${i}`, type: "token" } },
        },
      }));

    const selected = selectSnapshotCandidates(mkPools("new", 10), mkPools("trend", 10), 10);
    assert.equal(selected.length, 10);
    assert.equal(selected.filter((s) => s.source === "new_pools").length, 8);
    assert.equal(selected.filter((s) => s.source === "trending_pools").length, 2);
  });

  it("creates a timestamped snapshot, classifies collapses (>80% drop), and summarizes by bucket", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-snap-"));
    try {
      let phase: "snapshot" | "compare" = "snapshot";

      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url.includes("/onchain/networks/solana/new_pools")) {
          return makeJsonResponse(200, {
            data: [
              {
                id: "solana_p_new",
                type: "pool",
                attributes: { address: "p_new" },
                relationships: {
                  base_token: { data: { id: "solana_TOK1", type: "token" } },
                  quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
                },
              },
            ],
          });
        }
        if (url.includes("/onchain/networks/solana/trending_pools")) {
          return makeJsonResponse(200, {
            data: [
              {
                id: "solana_p_trend",
                type: "pool",
                attributes: { address: "p_trend" },
                relationships: {
                  base_token: { data: { id: "solana_TOK2", type: "token" } },
                  quote_token: { data: { id: "solana_So11111111111111111111111111111111111111112", type: "token" } },
                },
              },
            ],
          });
        }

        if (url.endsWith("/tokens/TOK1")) {
          return makeJsonResponse(200, {
            data: {
              id: "solana_TOK1",
              type: "token",
              attributes: {
                address: "TOK1",
                symbol: "RUG",
                name: "Rugged Token",
                price_usd: phase === "snapshot" ? "1.0" : "0.10", // -90% collapse
                fdv_usd: "100000",
                volume_usd: { h24: "20000" },
              },
            },
          });
        }
        if (url.includes("/tokens/TOK1/pools")) {
          return makeJsonResponse(200, {
            data: [
              {
                id: "solana_pool1",
                type: "pool",
                attributes: {
                  address: "pool1",
                  name: "RUG / SOL",
                  reserve_in_usd: phase === "snapshot" ? "10000" : "1000", // -90% collapse
                },
              },
            ],
          });
        }
        if (url.includes("/pools/pool1/ohlcv/day")) {
          return makeJsonResponse(200, {
            data: {
              id: "ohlcv",
              type: "ohlcv_request_response",
              attributes: {
                ohlcv_list: [[1796515200, 1.0, 1.6, 0.9, 1.0, 5000]],
              },
            },
          });
        }

        if (url.endsWith("/tokens/TOK2")) {
          return makeJsonResponse(200, {
            data: {
              id: "solana_TOK2",
              type: "token",
              attributes: {
                address: "TOK2",
                symbol: "SAFE",
                name: "Safe Token",
                price_usd: phase === "snapshot" ? "2.0" : "2.1",
                fdv_usd: "1000000",
                volume_usd: { h24: "250000" },
              },
            },
          });
        }
        if (url.includes("/tokens/TOK2/pools")) {
          return makeJsonResponse(200, {
            data: [
              { id: "solana_p2a", type: "pool", attributes: { address: "p2a", name: "SAFE / SOL", reserve_in_usd: "250000" } },
              { id: "solana_p2b", type: "pool", attributes: { address: "p2b", name: "SAFE / USDC", reserve_in_usd: "250000" } },
              { id: "solana_p2c", type: "pool", attributes: { address: "p2c", name: "SAFE / USDT", reserve_in_usd: "100000" } },
            ],
          });
        }
        if (url.includes("/pools/p2a/ohlcv/day")) {
          return makeJsonResponse(200, {
            data: {
              id: "ohlcv",
              type: "ohlcv_request_response",
              attributes: {
                ohlcv_list: Array.from({ length: 7 }, (_, d) => [1796515200 - d * 86400, 2.0, 2.1, 1.95, 2.0, 1000]),
              },
            },
          });
        }

        return makeJsonResponse(404, { error: "Not found" });
      };

      const client = new CoinGeckoClient({
        apiKey: "test-key",
        cache: new DiskCache({ dir: path.join(tmpDir, "cache"), ttlMs: 60_000 }),
        fetchFn: mockFetch,
      });

      const batchMintFetcher = async (addrs: string[]) =>
        new Map(
          addrs.map((addr) => [
            addr,
            {
              mintAddress: addr,
              program: "spl-token" as const,
              programId: SPL_TOKEN_PROGRAM_ID,
              mintAuthority: null,
              freezeAuthority: null,
              decimals: 6,
              supply: "1000000",
              isInitialized: true,
              extensions: [],
            },
          ])
        );

      const { filePath, snapshot } = await createSnapshot(client, {
        count: 2,
        newPoolsShare: 0.5,
        snapshotsDir: path.join(tmpDir, "snapshots"),
        batchMintFetcher,
        nowFn: () => new Date("2026-12-06T08:00:00.000Z"),
      });

      assert.equal(snapshot.count, 2);
      assert.ok(fs.existsSync(filePath));
      assert.ok(snapshot.tokens[0].rawFeatures);
      assert.equal(snapshot.tokens[0].rawFeatures.priceUsd, 1);

      phase = "compare";
      const report = await compareSnapshot(client, filePath, {
        batchMintFetcher,
        nowFn: () => new Date("2026-12-06T09:00:00.000Z"),
      });

      const tok1 = report.entries.find((e) => e.tokenAddress === "TOK1");
      assert.ok(tok1);
      assert.equal(tok1.collapsed, true);
      assert.ok(tok1.collapseReason?.includes("price -90.00%"));
      assert.ok(tok1.collapseReason?.includes("liquidity -90.00%"));

      const tok2 = report.entries.find((e) => e.tokenAddress === "TOK2");
      assert.ok(tok2);
      assert.equal(tok2.collapsed, false);

      const lowBucket = report.bucketSummary.find((b) => b.bucket === "LOW");
      assert.equal(lowBucket?.scanned, 1);
      assert.equal(lowBucket?.collapsed, 0);
      assert.equal(lowBucket?.collapseSharePercent, 0);

      const tok1Bucket = report.bucketSummary.find((b) => b.bucket === tok1.originalRiskLevel);
      assert.equal(tok1Bucket?.collapsed, 1);
      assert.equal(tok1Bucket?.collapseSharePercent, 100);

      const table = formatCompareTable(report);
      assert.ok(table.includes("Effective sample size: N = 2"));
      assert.ok(table.includes("Outcome Summary by Original Risk Bucket (Effective N = 2):"));
      assert.ok(table.includes("COLLAPSED (price -90.00%, liquidity -90.00%)"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("classifies collapsed, migrated, and stable outcomes accurately", () => {
    // 1. Price down >80% -> collapsed
    assert.equal(
      evaluateTokenOutcome({
        priceChangePercent: -85,
        liquidityChangePercent: -20,
        originalPoolDrained: false,
        hasReplacementPool: true,
      }).outcome,
      "collapsed"
    );

    // 2. Total liquidity down >80% with no replacement pool -> collapsed
    assert.equal(
      evaluateTokenOutcome({
        priceChangePercent: -50,
        liquidityChangePercent: -95,
        originalPoolDrained: true,
        hasReplacementPool: false,
      }).outcome,
      "collapsed"
    );

    // 3. Original pool drained with replacement pool carrying price -> migrated
    assert.equal(
      evaluateTokenOutcome({
        priceChangePercent: 12,
        liquidityChangePercent: -90,
        originalPoolDrained: true,
        hasReplacementPool: true,
      }).outcome,
      "migrated"
    );

    // 4. Original pool drained, replacement pool has even higher liquidity -> migrated
    assert.equal(
      evaluateTokenOutcome({
        priceChangePercent: 5,
        liquidityChangePercent: 120,
        originalPoolDrained: true,
        hasReplacementPool: true,
      }).outcome,
      "migrated"
    );

    // 5. Neither + under 1h -> stable (not dead yet)
    assert.equal(
      evaluateTokenOutcome({
        priceChangePercent: -15,
        liquidityChangePercent: -25,
        originalPoolDrained: false,
        hasReplacementPool: false,
        elapsedHours: 0.5,
        shortHorizon: {
          priceChangeM5Pct: 0,
          priceChangeH1Pct: 0,
          volumeH1Usd: 0,
          txnsM5: { buys: 0, sells: 0, buyers: 0, sellers: 0, uniqueTraders: 0 },
          txnsH1: { buys: 0, sells: 0, buyers: 0, sellers: 0, uniqueTraders: 0 },
        },
      }).outcome,
      "stable"
    );

    // 6. >= 1h elapsed and h1 txns/volume near zero -> dead (and failed=true)
    const deadEval = evaluateTokenOutcome({
      priceChangePercent: -10,
      liquidityChangePercent: -10,
      originalPoolDrained: false,
      hasReplacementPool: false,
      elapsedHours: 1.2,
      shortHorizon: {
        priceChangeM5Pct: 0,
        priceChangeH1Pct: 0,
        volumeH1Usd: 4.5,
        txnsM5: { buys: 0, sells: 0, buyers: 0, sellers: 0, uniqueTraders: 0 },
        txnsH1: { buys: 1, sells: 0, buyers: 1, sellers: 0, uniqueTraders: 1 },
      },
    });
      assert.equal(deadEval.outcome, "dead");
      assert.equal(deadEval.dead, true);
      assert.equal(deadEval.collapsed, false);
      assert.equal(deadEval.failed, true);

      // 7. Mid-age token under 24h/72h/7d thresholds: liq down 55% (>=50%), price down 72% (>=70%), dead 24h vol
      assert.equal(
        evaluateTokenOutcome({
          priceChangePercent: -72,
          liquidityChangePercent: -10,
          originalPoolDrained: false,
          hasReplacementPool: false,
          elapsedHours: 24,
          outcomeWindow: "24h",
          tokenAgeDays: 5,
          volume24hUsd: 5000,
        }).outcome,
        "collapsed"
      );
      assert.equal(
        evaluateTokenOutcome({
          priceChangePercent: -20,
          liquidityChangePercent: -55,
          originalPoolDrained: true,
          hasReplacementPool: false,
          elapsedHours: 72,
          outcomeWindow: "72h",
          tokenAgeDays: 5,
          volume24hUsd: 5000,
        }).outcome,
        "collapsed"
      );
      assert.equal(
        evaluateTokenOutcome({
          priceChangePercent: -5,
          liquidityChangePercent: -5,
          originalPoolDrained: false,
          hasReplacementPool: false,
          elapsedHours: 168,
          outcomeWindow: "7d",
          tokenAgeDays: 5,
          volume24hUsd: 25,
        }).outcome,
        "dead"
      );
  });

  it("discovers mid-age tokens across megafilter/trending/network/new_pools and filters by oldest pool age & liquidity", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-midage-"));
    try {
      const now = new Date("2026-12-06T12:00:00.000Z");
      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url.includes("/onchain/pools/megafilter")) {
          return makeJsonResponse(200, {
            data: [
              {
                id: "p_young",
                type: "pool",
                attributes: { address: "p_young", pool_created_at: "2026-12-06T10:00:00Z", reserve_in_usd: "20000" },
                relationships: { base_token: { data: { id: "solana_TOO_YOUNG", type: "token" } } },
              },
              {
                id: "p_mid",
                type: "pool",
                attributes: { address: "p_mid", pool_created_at: "2026-12-01T12:00:00Z", reserve_in_usd: "12000" },
                relationships: { base_token: { data: { id: "solana_MID_OK", type: "token" } } },
              },
            ],
          });
        }
        if (url.includes("/trending_pools") || url.includes("/networks/solana/pools") || url.includes("/new_pools")) {
          return makeJsonResponse(200, { data: [] });
        }
        if (url.endsWith("/tokens/TOO_YOUNG")) {
          return makeJsonResponse(200, {
            data: { id: "solana_TOO_YOUNG", type: "token", attributes: { address: "TOO_YOUNG", symbol: "YNG", price_usd: "1" } },
          });
        }
        if (url.includes("/tokens/TOO_YOUNG/pools")) {
          return makeJsonResponse(200, {
            data: [{ id: "p_young", type: "pool", attributes: { address: "p_young", pool_created_at: "2026-12-06T10:00:00Z", reserve_in_usd: "20000" } }],
          });
        }
        if (url.endsWith("/tokens/MID_OK")) {
          return makeJsonResponse(200, {
            data: { id: "solana_MID_OK", type: "token", attributes: { address: "MID_OK", symbol: "MID", price_usd: "1", fdv_usd: "100000" } },
          });
        }
        if (url.includes("/tokens/MID_OK/pools")) {
          return makeJsonResponse(200, {
            data: [{ id: "p_mid", type: "pool", attributes: { address: "p_mid", pool_created_at: "2026-12-01T12:00:00Z", reserve_in_usd: "12000" } }],
          });
        }
        if (url.includes("/ohlcv/day")) {
          return makeJsonResponse(200, { data: { attributes: { ohlcv_list: [] } } });
        }
        return makeJsonResponse(404, {});
      };

      const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
      const { snapshot } = await createSnapshot(client, {
        count: 5,
        minAgeDays: 1,
        maxAgeDays: 30,
        minLiquidity: 5000,
        snapshotsDir: path.join(tmpDir, "snapshots"),
        includeRpc: false,
        nowFn: () => now,
      });

      assert.equal(snapshot.count, 1);
      assert.equal(snapshot.tokens[0].analysis.tokenAddress, "MID_OK");
      assert.equal(snapshot.tokens[0].analysis.tokenAgeDays, 5);
      assert.deepEqual(snapshot.filters, { minAgeDays: 1, maxAgeDays: 30, minLiquidity: 5000 });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("filters by maxLiquidity and fixed-age under-1h ageMinutesMin/ageMinutesMax and computes age-normalised rawFeatures", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-agemin-"));
    try {
      const now = new Date("2026-12-06T12:30:00.000Z");
      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url.includes("/new_pools")) {
          return makeJsonResponse(200, {
            data: [
              {
                id: "p_too_new",
                type: "pool",
                attributes: { address: "p_too_new", pool_created_at: "2026-12-06T12:25:00Z", reserve_in_usd: "10000" },
                relationships: { base_token: { data: { id: "solana_TOK_5M", type: "token" } } },
              },
              {
                id: "p_too_liq",
                type: "pool",
                attributes: { address: "p_too_liq", pool_created_at: "2026-12-06T12:10:00Z", reserve_in_usd: "8000000" },
                relationships: { base_token: { data: { id: "solana_TOK_BIG", type: "token" } } },
              },
              {
                id: "p_ok",
                type: "pool",
                attributes: { address: "p_ok", pool_created_at: "2026-12-06T12:10:00Z", reserve_in_usd: "25000" },
                relationships: { base_token: { data: { id: "solana_TOK_20M", type: "token" } } },
              },
            ],
          });
        }
        if (url.includes("/onchain/pools/megafilter") || url.includes("/trending_pools") || url.includes("/networks/solana/pools")) {
          return makeJsonResponse(200, { data: [] });
        }
        if (url.endsWith("/tokens/TOK_5M")) {
          return makeJsonResponse(200, { data: { id: "solana_TOK_5M", type: "token", attributes: { address: "TOK_5M", price_usd: "1" } } });
        }
        if (url.includes("/tokens/TOK_5M/pools")) {
          return makeJsonResponse(200, {
            data: [{ id: "p_too_new", type: "pool", attributes: { address: "p_too_new", pool_created_at: "2026-12-06T12:25:00Z", reserve_in_usd: "10000" } }],
          });
        }
        if (url.endsWith("/tokens/TOK_20M")) {
          return makeJsonResponse(200, { data: { id: "solana_TOK_20M", type: "token", attributes: { address: "TOK_20M", symbol: "TWENTY", price_usd: "1" } } });
        }
        if (url.includes("/tokens/TOK_20M/pools")) {
          return makeJsonResponse(200, {
            data: [
              {
                id: "p_ok",
                type: "pool",
                attributes: {
                  address: "p_ok",
                  pool_created_at: "2026-12-06T12:10:00Z",
                  reserve_in_usd: "25000",
                  volume_usd: { h1: "12000" },
                  transactions: { h1: { buys: 60, sells: 40, buyers: 30, sellers: 20, unique_traders: 45 } },
                },
              },
            ],
          });
        }
        if (url.includes("/ohlcv/day")) {
          return makeJsonResponse(200, { data: { attributes: { ohlcv_list: [] } } });
        }
        return makeJsonResponse(404, {});
      };

      const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
      const { snapshot } = await createSnapshot(client, {
        count: 5,
        ageMinutesMin: 15,
        ageMinutesMax: 45,
        maxLiquidity: 5_000_000,
        snapshotsDir: path.join(tmpDir, "snapshots"),
        includeRpc: false,
        nowFn: () => now,
      });

      assert.equal(snapshot.count, 1);
      assert.equal(snapshot.tokens[0].analysis.tokenAddress, "TOK_20M");
      assert.equal(snapshot.tokens[0].rawFeatures.tokenAgeMinutes, 20);
      assert.equal(snapshot.tokens[0].rawFeatures.txnsPerMinute, 5);
      assert.equal(snapshot.tokens[0].rawFeatures.buyersPerMinute, 1.5);
      assert.equal(snapshot.tokens[0].rawFeatures.volumePerMinuteUsd, 600);
      assert.deepEqual(snapshot.filters, {
        ageMinutesMin: 15,
        ageMinutesMax: 45,
        maxLiquidity: 5_000_000,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("skips token addresses already present in earlier snapshot files", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-skip-"));
    try {
      const snapsDir = path.join(tmpDir, "snapshots");
      fs.mkdirSync(snapsDir, { recursive: true });
      fs.writeFileSync(
        path.join(snapsDir, "snapshot_earlier.json"),
        JSON.stringify({
          createdAt: "2026-12-06T08:00:00Z",
          count: 1,
          tokens: [{ analysis: { tokenAddress: "SEEN_TOK" } }],
        })
      );

      const mockFetch: typeof fetch = async (input) => {
        const url = String(input);
        if (url.includes("/new_pools")) {
          return makeJsonResponse(200, {
            data: [
              {
                id: "p_seen",
                type: "pool",
                attributes: { address: "p_seen" },
                relationships: { base_token: { data: { id: "solana_SEEN_TOK", type: "token" } } },
              },
              {
                id: "p_fresh",
                type: "pool",
                attributes: { address: "p_fresh" },
                relationships: { base_token: { data: { id: "solana_FRESH_TOK", type: "token" } } },
              },
            ],
          });
        }
        if (url.includes("/trending_pools")) {
          return makeJsonResponse(200, { data: [] });
        }
        if (url.endsWith("/tokens/FRESH_TOK")) {
          return makeJsonResponse(200, {
            data: {
              id: "solana_FRESH_TOK",
              type: "token",
              attributes: { address: "FRESH_TOK", symbol: "FRSH", price_usd: "1.0", fdv_usd: "10000" },
            },
          });
        }
        if (url.includes("/tokens/FRESH_TOK/pools")) {
          return makeJsonResponse(200, {
            data: [{ id: "p_fresh", type: "pool", attributes: { address: "p_fresh", reserve_in_usd: "5000" } }],
          });
        }
        if (url.includes("/pools/p_fresh/ohlcv/day")) {
          return makeJsonResponse(200, { data: { attributes: { ohlcv_list: [] } } });
        }
        return makeJsonResponse(404, { error: "Unexpected SEEN_TOK fetch" });
      };

      const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
      const { snapshot } = await createSnapshot(client, {
        count: 5,
        snapshotsDir: snapsDir,
        includeRpc: false,
      });

      assert.equal(snapshot.count, 1);
      assert.equal(snapshot.tokens[0].analysis.tokenAddress, "FRESH_TOK");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("tracks per-command CoinGecko API calls and running total in usage.json", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-usage-"));
    try {
      const usagePath = path.join(tmpDir, "usage.json");
      const first = recordCoinGeckoUsage(
        "score",
        { apiCalls: 12, cacheHits: 3 },
        { filePath: usagePath, nowFn: () => new Date("2026-12-06T10:00:00Z") }
      );
      assert.equal(first.totalCalls, 12);
      assert.equal(first.totalCacheHits, 3);

      const second = recordCoinGeckoUsage(
        "compare",
        { apiCalls: 300, cacheHits: 0 },
        { filePath: usagePath, nowFn: () => new Date("2026-12-06T11:00:00Z") }
      );
      assert.equal(second.totalCalls, 312);
      assert.equal(second.history.length, 2);

      const persisted = JSON.parse(fs.readFileSync(usagePath, "utf8"));
      assert.equal(persisted.totalCalls, 312);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
