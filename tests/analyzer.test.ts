import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analyzeSolanaToken,
  computeLargestIntradayRange,
  computeLargestSingleDayMove,
  computeOldestPoolAge,
  extractShortHorizonMetrics,
  rankPoolsByLiquidity,
  resolvePoolTokenSelector,
} from "../src/analyzer.js";
import {
  CoinGeckoClient,
  NotFoundError,
  RateLimitError,
  computeBackoffMs,
  parseRetryAfterMs,
} from "../src/client.js";
import type { OhlcvCandle, PoolResource } from "../src/types.js";

function makeJsonResponse(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers,
    },
  });
}

describe("parseRetryAfterMs & computeBackoffMs", () => {
  it("parses numeric Retry-After header in seconds", () => {
    assert.equal(parseRetryAfterMs("3"), 3000);
    assert.equal(parseRetryAfterMs("0"), 0);
    assert.equal(parseRetryAfterMs(null), undefined);
  });

  it("respects Retry-After when larger than computed exponential backoff", () => {
    const delay = computeBackoffMs(0, 500, 30000, 5000, () => 0);
    assert.equal(delay, 5000);
  });
});

describe("CoinGeckoClient", () => {
  it("sends x-cg-pro-api-key header to pro-api base URL", async () => {
    let capturedUrl = "";
    let capturedHeader: string | null = null;

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeader = new Headers(init?.headers).get("x-cg-pro-api-key");
      return makeJsonResponse(200, {
        data: {
          id: "solana_abc",
          type: "token",
          attributes: { address: "abc", price_usd: "1.23" },
        },
      });
    };

    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: mockFetch,
    });

    const res = await client.getSolanaToken("abc");
    assert.equal(
      capturedUrl,
      "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/abc"
    );
    assert.equal(capturedHeader, "test-key");
    assert.equal(res.data.attributes.price_usd, "1.23");
  });

  it("throws NotFoundError immediately on 404 without retrying", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls++;
      return makeJsonResponse(404, { error: "Not found" });
    };

    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: mockFetch,
      maxRetries: 3,
      sleepFn: async () => {},
    });

    await assert.rejects(() => client.getSolanaToken("missing"), NotFoundError);
    assert.equal(calls, 1);
  });

  it("retries with backoff on 429 and succeeds when later attempt returns 200", async () => {
    let calls = 0;
    const sleeps: number[] = [];

    const mockFetch: typeof fetch = async () => {
      calls++;
      if (calls < 3) {
        return makeJsonResponse(429, { error: "Rate limited" }, { "Retry-After": "1" });
      }
      return makeJsonResponse(200, {
        data: {
          id: "solana_abc",
          type: "token",
          attributes: { address: "abc" },
        },
      });
    };

    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: mockFetch,
      maxRetries: 4,
      baseDelayMs: 200,
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      randomFn: () => 0,
    });

    const res = await client.getSolanaToken("abc");
    assert.equal(res.data.attributes.address, "abc");
    assert.equal(calls, 3);
    assert.deepEqual(sleeps, [1000, 1000]);
  });

  it("throws RateLimitError after exhausting retries on 429", async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls++;
      return makeJsonResponse(429, { error: "Too many requests" });
    };

    const client = new CoinGeckoClient({
      apiKey: "test-key",
      fetchFn: mockFetch,
      maxRetries: 2,
      baseDelayMs: 10,
      sleepFn: async () => {},
      randomFn: () => 0,
    });

    await assert.rejects(() => client.getSolanaToken("abc"), RateLimitError);
    assert.equal(calls, 3);
  });
});

describe("analyzer calculations", () => {
  it("ranks pools by liquidity descending with nulls last and resolves token selector", () => {
    const pools: PoolResource[] = [
      {
        id: "solana_pool0",
        type: "pool",
        attributes: { address: "pool0", name: "NULL / SOL", reserve_in_usd: null },
      },
      {
        id: "solana_pool1",
        type: "pool",
        attributes: { address: "pool1", name: "TOK / SOL", reserve_in_usd: "100000" },
        relationships: {
          base_token: { data: { id: "solana_TOKEN", type: "token" } },
          quote_token: { data: { id: "solana_SOL", type: "token" } },
        },
      },
      {
        id: "solana_pool2",
        type: "pool",
        attributes: { address: "pool2", name: "USDC / TOK", reserve_in_usd: "300000" },
        relationships: {
          base_token: { data: { id: "solana_USDC", type: "token" } },
          quote_token: { data: { id: "solana_TOKEN", type: "token" } },
        },
      },
    ];

    const ranked = rankPoolsByLiquidity(pools);
    assert.equal(ranked[0].pool.attributes.address, "pool2");
    assert.equal(ranked[0].liquidityUsd, 300000);
    assert.equal(ranked[2].pool.attributes.address, "pool0");
    assert.equal(ranked[2].liquidityUsd, null);
    assert.equal(resolvePoolTokenSelector(ranked[0].pool, "TOKEN"), "quote");
    assert.equal(resolvePoolTokenSelector(ranked[1].pool, "TOKEN"), "base");
  });

  it("computes largest single-day price move across last 7 days", () => {
    const candles: OhlcvCandle[] = [
      [1700611200, 100, 105, 98, 102, 1000], // +2%
      [1700524800, 125, 126, 99, 100, 2000], // -20%
      [1700438400, 100, 115, 99, 112, 1500], // +12%
      [1700352000, 90, 101, 88, 100, 1200],  // +11.1111%
      [1700265600, 90, 92, 89, 90, 800],     // 0%
      [1700179200, 85, 91, 84, 90, 900],     // +5.8824%
      [1700092800, 80, 86, 79, 85, 700],     // +6.25%
      [1700006400, 40, 85, 40, 80, 500],     // +100% (8th day - outside 7 days)
    ];

    const move = computeLargestSingleDayMove(candles, 7);
    assert.ok(move);
    assert.equal(move.timestamp, 1700524800);
    assert.equal(move.percentChange, -20);
    assert.equal(move.absPercentChange, 20);
  });

  it("computes largest intraday range ((high-low)/low) across last 7 days", () => {
    const candles: OhlcvCandle[] = [
      [1700611200, 100, 120, 100, 102, 1000], // (120-100)/100 = 0.20 (20%)
      [1700524800, 100, 150, 75, 100, 2000],  // (150-75)/75 = 1.00 (100%)
      [1700438400, 100, 110, 0, 105, 500],    // invalid low=0 -> skipped
      [1700006400, 10, 50, 10, 40, 500],      // 4th candle here, test maxDays=3 excludes it
    ];

    const range = computeLargestIntradayRange(candles, 3);
    assert.ok(range);
    assert.equal(range.timestamp, 1700524800);
    assert.equal(range.rangeRatio, 1);
    assert.equal(range.rangePercent, 100);
    assert.equal(range.high, 150);
    assert.equal(range.low, 75);
  });

  it("produces full JSON output including poolsTruncated and largestIntradayRange7d", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/onchain/networks/solana/tokens/TOKEN_ADDR")) {
        return makeJsonResponse(200, {
          data: {
            id: "solana_TOKEN_ADDR",
            type: "token",
            attributes: {
              address: "TOKEN_ADDR",
              name: "Sample Token",
              symbol: "SMPL",
              price_usd: "2.5",
              fdv_usd: "2500000",
              total_reserve_in_usd: "400000",
              volume_usd: { h24: "123456.78" },
            },
          },
        });
      }
      if (url.includes("/onchain/networks/solana/tokens/TOKEN_ADDR/pools")) {
        return makeJsonResponse(200, {
          data: [
            {
              id: "solana_poolA",
              type: "pool",
              attributes: {
                address: "poolA",
                name: "SMPL / SOL",
                reserve_in_usd: "100000",
              },
              relationships: {
                base_token: { data: { id: "solana_TOKEN_ADDR", type: "token" } },
                quote_token: { data: { id: "solana_SOL", type: "token" } },
              },
            },
            {
              id: "solana_poolB",
              type: "pool",
              attributes: {
                address: "poolB",
                name: "SMPL / USDC",
                reserve_in_usd: "300000",
              },
              relationships: {
                base_token: { data: { id: "solana_TOKEN_ADDR", type: "token" } },
                quote_token: { data: { id: "solana_USDC", type: "token" } },
              },
            },
          ],
        });
      }
      if (url.includes("/onchain/networks/solana/pools/poolB/ohlcv/day")) {
        return makeJsonResponse(200, {
          data: {
            id: "ohlcv-1",
            type: "ohlcv_request_response",
            attributes: {
              ohlcv_list: [
                [1700524800, 2.0, 2.6, 1.9, 2.5, 50000], // move +25%, range (2.6-1.9)/1.9 = 36.8421%
                [1700438400, 2.1, 2.2, 1.95, 2.0, 40000],
              ],
            },
          },
        });
      }
      return makeJsonResponse(404, { error: "Unexpected URL" });
    };

    const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
    const output = await analyzeSolanaToken(client, "TOKEN_ADDR");

    assert.equal(output.tokenAddress, "TOKEN_ADDR");
    assert.equal(output.symbol, "SMPL");
    assert.equal(output.priceUsd, 2.5);
    assert.equal(output.fdvUsd, 2500000);
    assert.equal(output.totalLiquidityUsd, 400000);
    assert.equal(output.volume24hUsd, 123456.78);
    assert.equal(output.numberOfPools, 2);
    assert.equal(output.poolsTruncated, false);
    assert.equal(output.topPool?.address, "poolB");
    assert.equal(output.topPool?.liquidityUsd, 300000);
    assert.equal(output.topPoolLiquidityShare, 0.75);
    assert.equal(output.topPoolLiquiditySharePercent, 75);
    assert.equal(output.largestSingleDayPriceMove7d?.percentChange, 25);
    assert.equal(output.largestIntradayRange7d?.rangePercent, 36.8421);
  });

  it("handles tokens with 0 pools gracefully without erroring", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/onchain/networks/solana/tokens/ZERO_POOLS")) {
        return makeJsonResponse(200, {
          data: {
            id: "solana_ZERO_POOLS",
            type: "token",
            attributes: {
              address: "ZERO_POOLS",
              name: "Empty Token",
              symbol: "EMPT",
              price_usd: null,
              fdv_usd: null,
              total_reserve_in_usd: null,
              volume_usd: { h24: null },
            },
          },
        });
      }
      if (url.includes("/onchain/networks/solana/tokens/ZERO_POOLS/pools")) {
        return makeJsonResponse(200, { data: [] });
      }
      return makeJsonResponse(404, { error: "Unexpected URL" });
    };

    const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
    const output = await analyzeSolanaToken(client, "ZERO_POOLS");

    assert.equal(output.numberOfPools, 0);
    assert.equal(output.poolsTruncated, false);
    assert.equal(output.totalLiquidityUsd, null);
    assert.equal(output.topPool, null);
    assert.equal(output.topPoolLiquidityShare, null);
    assert.equal(output.topPoolLiquiditySharePercent, null);
    assert.equal(output.largestSingleDayPriceMove7d, null);
    assert.equal(output.largestIntradayRange7d, null);
  });

  it("handles missing OHLCV (404) and null reserve_in_usd gracefully", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/onchain/networks/solana/tokens/NEW_TOK")) {
        return makeJsonResponse(200, {
          data: {
            id: "solana_NEW_TOK",
            type: "token",
            attributes: {
              address: "NEW_TOK",
              name: "New Token",
              symbol: "NEW",
              price_usd: "0.001",
              fdv_usd: "1000",
              total_reserve_in_usd: null,
              volume_usd: { h24: "50" },
            },
          },
        });
      }
      if (url.includes("/onchain/networks/solana/tokens/NEW_TOK/pools")) {
        return makeJsonResponse(200, {
          data: [
            {
              id: "solana_nullPool",
              type: "pool",
              attributes: {
                address: "nullPool",
                name: "NEW / SOL",
                reserve_in_usd: null,
              },
            },
          ],
        });
      }
      if (url.includes("/onchain/networks/solana/pools/nullPool/ohlcv/day")) {
        return makeJsonResponse(404, { error: "OHLCV not indexed yet" });
      }
      return makeJsonResponse(404, { error: "Unexpected URL" });
    };

    const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
    const output = await analyzeSolanaToken(client, "NEW_TOK");

    assert.equal(output.numberOfPools, 1);
    assert.equal(output.poolsTruncated, false);
    assert.equal(output.totalLiquidityUsd, null);
    assert.equal(output.topPool?.address, "nullPool");
    assert.equal(output.topPool?.liquidityUsd, null);
    assert.equal(output.topPoolLiquidityShare, null);
    assert.equal(output.topPoolLiquiditySharePercent, null);
    assert.equal(output.largestSingleDayPriceMove7d, null);
    assert.equal(output.largestIntradayRange7d, null);
  });

  it("marks poolsTruncated=true when maxPages is reached with full pages", async () => {
    const requestedPages: number[] = [];
    const makePool = (i: number): PoolResource => ({
      id: `solana_p${i}`,
      type: "pool",
      attributes: { address: `p${i}`, reserve_in_usd: "10" },
    });

    const mockFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      const page = Number(url.searchParams.get("page") ?? "1");
      requestedPages.push(page);
      if (page <= 2) {
        return makeJsonResponse(200, {
          data: Array.from({ length: 20 }, (_, i) => makePool((page - 1) * 20 + i + 1)),
        });
      }
      return makeJsonResponse(200, { data: [] });
    };

    const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
    const truncatedRes = await client.getSolanaTokenPools("TOKEN_ADDR", 2);
    assert.deepEqual(requestedPages, [1, 2]);
    assert.equal(truncatedRes.pools.length, 40);
    assert.equal(truncatedRes.truncated, true);
  });

  it("marks poolsTruncated=false when a partial page ends pagination", async () => {
    const requestedPages: number[] = [];
    const makePool = (i: number): PoolResource => ({
      id: `solana_p${i}`,
      type: "pool",
      attributes: { address: `p${i}`, reserve_in_usd: "10" },
    });

    const mockFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      const page = Number(url.searchParams.get("page") ?? "1");
      requestedPages.push(page);
      if (page === 1) {
        return makeJsonResponse(200, {
          data: Array.from({ length: 20 }, (_, i) => makePool(i + 1)),
        });
      }
      return makeJsonResponse(200, {
        data: [makePool(21), makePool(22), makePool(23)],
      });
    };

    const client = new CoinGeckoClient({ apiKey: "test-key", fetchFn: mockFetch });
    const res = await client.getSolanaTokenPools("TOKEN_ADDR", 10);
    assert.deepEqual(requestedPages, [1, 2]);
    assert.equal(res.pools.length, 23);
    assert.equal(res.truncated, false);
  });

  it("computes oldest pool creation age across all pools and extracts short-horizon fields", () => {
    const pools: PoolResource[] = [
      {
        id: "solana_new",
        type: "pool",
        attributes: {
          address: "newPool",
          pool_created_at: "2026-12-05T00:00:00Z",
          reserve_in_usd: "500000",
          price_change_percentage: { m5: "1.5", h1: "-10.0" },
          volume_usd: { h1: "25000" },
          transactions: {
            m5: { buys: 3, sells: 1, buyers: 3, sellers: 1, unique_traders: 4 },
            h1: { buys: 12, sells: 8, buyers: 9, sellers: 6, unique_traders: 14 },
          },
        },
        relationships: {
          base_token: { data: { id: "solana_TOK", type: "token" } },
          quote_token: { data: { id: "solana_SOL", type: "token" } },
        },
      },
      {
        id: "solana_old",
        type: "pool",
        attributes: {
          address: "oldPool",
          pool_created_at: "2026-11-26T00:00:00Z",
          reserve_in_usd: "100000",
        },
      },
    ];

    const nowMs = Date.parse("2026-12-06T00:00:00Z");
    const age = computeOldestPoolAge(pools, nowMs);
    assert.equal(age.oldestPoolCreatedAt, "2026-11-26T00:00:00.000Z");
    assert.equal(age.tokenAgeDays, 10);

    const sh = extractShortHorizonMetrics(pools[0], "TOK");
    assert.ok(sh);
    assert.equal(sh.priceChangeM5Pct, 1.5);
    assert.equal(sh.priceChangeH1Pct, -10);
    assert.equal(sh.volumeH1Usd, 25000);
    assert.equal(sh.txnsH1.uniqueTraders, 14);
    assert.equal(sh.txnsH1.buys, 12);
    assert.equal(sh.txnsH1.sells, 8);

    // Quote perspective inverts buys/sells and price change
    const shQuote = extractShortHorizonMetrics(pools[0], "SOL");
    assert.ok(shQuote);
    assert.equal(shQuote.txnsH1.buys, 8);
    assert.equal(shQuote.txnsH1.sells, 12);
    assert.equal(shQuote.priceChangeH1Pct, 11.11);
  });
});
