import { CoinGeckoClient, NotFoundError, type RequestOptions } from "./client.js";
import type {
  LargestDayMove,
  LargestIntradayRange,
  OhlcvCandle,
  PoolResource,
  PoolTransactionWindow,
  ShortHorizonMetrics,
  ShortHorizonWindowStats,
  TokenAnalysisOutput,
} from "./types.js";

/**
 * Parses a numeric string or number into a finite number, returning null otherwise.
 */
export function parseFiniteNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : null;
}

/**
 * Determines whether the target token is the base or quote token in the given pool.
 * Falls back to the token address if relationships are missing or unmatched.
 */
export function resolvePoolTokenSelector(
  pool: PoolResource,
  tokenAddress: string
): string {
  const expectedId = `solana_${tokenAddress}`.toLowerCase();
  const baseId = pool.relationships?.base_token?.data?.id?.toLowerCase();
  const quoteId = pool.relationships?.quote_token?.data?.id?.toLowerCase();

  if (baseId === expectedId) return "base";
  if (quoteId === expectedId) return "quote";
  return tokenAddress;
}

/**
 * Sorts pools descending by reserve_in_usd, placing pools with null reserves after numeric ones.
 */
export function rankPoolsByLiquidity(
  pools: PoolResource[]
): Array<{ pool: PoolResource; liquidityUsd: number | null }> {
  return pools
    .map((pool) => ({
      pool,
      liquidityUsd: parseFiniteNumber(pool.attributes?.reserve_in_usd),
    }))
    .sort((a, b) => {
      if (a.liquidityUsd === null && b.liquidityUsd === null) return 0;
      if (a.liquidityUsd === null) return 1;
      if (b.liquidityUsd === null) return -1;
      return b.liquidityUsd - a.liquidityUsd;
    });
}

/**
 * Finds the earliest valid `pool_created_at` timestamp across all pools and computes token age in days.
 */
export function computeOldestPoolAge(
  pools: PoolResource[],
  nowMs = Date.now()
): { oldestPoolCreatedAt: string | null; tokenAgeDays: number | null } {
  let oldestMs: number | null = null;
  for (const pool of pools) {
    const raw = pool.attributes?.pool_created_at;
    if (!raw) continue;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) {
      if (oldestMs === null || parsed < oldestMs) {
        oldestMs = parsed;
      }
    }
  }

  if (oldestMs === null) {
    return { oldestPoolCreatedAt: null, tokenAgeDays: null };
  }

  const ageDays = Math.max(0, (nowMs - oldestMs) / 86_400_000);
  return {
    oldestPoolCreatedAt: new Date(oldestMs).toISOString(),
    tokenAgeDays: Number(ageDays.toFixed(2)),
  };
}

function invertPriceChangePct(pct: number | null, isQuote: boolean): number | null {
  if (pct === null || !isQuote) return pct;
  const factor = 1 + pct / 100;
  if (factor <= 0) return null;
  return Number((((1 / factor) - 1) * 100).toFixed(2));
}

function parseTxnWindow(
  win: PoolTransactionWindow | undefined,
  isQuote: boolean
): ShortHorizonWindowStats {
  const buys = parseFiniteNumber(win?.buys);
  const sells = parseFiniteNumber(win?.sells);
  const buyers = parseFiniteNumber(win?.buyers);
  const sellers = parseFiniteNumber(win?.sellers);
  const uniqueTraders = parseFiniteNumber(win?.unique_traders);

  return {
    buys: isQuote ? sells : buys,
    sells: isQuote ? buys : sells,
    buyers: isQuote ? sellers : buyers,
    sellers: isQuote ? buyers : sellers,
    uniqueTraders,
  };
}

/**
 * Extracts short-horizon (m5/h1) price change, buys/sells, unique traders, and h1 volume
 * from the top pool (or aggregated h1 volume across pools when available).
 */
export function extractShortHorizonMetrics(
  topPool: PoolResource | null,
  tokenAddress: string
): ShortHorizonMetrics | null {
  if (!topPool?.attributes) return null;
  const attrs = topPool.attributes;
  const selector = resolvePoolTokenSelector(topPool, tokenAddress);
  const isQuote = selector === "quote";

  const priceChangeM5Pct = invertPriceChangePct(
    parseFiniteNumber(attrs.price_change_percentage?.m5),
    isQuote
  );
  const priceChangeH1Pct = invertPriceChangePct(
    parseFiniteNumber(attrs.price_change_percentage?.h1),
    isQuote
  );
  const volumeH1Usd = parseFiniteNumber(attrs.volume_usd?.h1);

  return {
    priceChangeM5Pct,
    priceChangeH1Pct,
    volumeH1Usd,
    txnsM5: parseTxnWindow(attrs.transactions?.m5, isQuote),
    txnsH1: parseTxnWindow(attrs.transactions?.h1, isQuote),
  };
}

function getRecentCandles(ohlcvList: OhlcvCandle[], maxDays: number): OhlcvCandle[] {
  if (!Array.isArray(ohlcvList) || ohlcvList.length === 0) {
    return [];
  }
  return [...ohlcvList].sort((a, b) => b[0] - a[0]).slice(0, maxDays);
}

/**
 * Finds the largest single-day percentage price move (open -> close) within the last 7 daily candles.
 * Ties are broken in favor of the most recent candle.
 */
export function computeLargestSingleDayMove(
  ohlcvList: OhlcvCandle[],
  maxDays = 7
): LargestDayMove | null {
  const recentCandles = getRecentCandles(ohlcvList, maxDays);
  let best: LargestDayMove | null = null;

  for (const candle of recentCandles) {
    const [timestamp, open, , , close] = candle;
    if (
      !Number.isFinite(timestamp) ||
      !Number.isFinite(open) ||
      !Number.isFinite(close) ||
      open <= 0
    ) {
      continue;
    }

    const percentChange = ((close - open) / open) * 100;
    const absPercentChange = Math.abs(percentChange);

    if (best === null || absPercentChange > best.absPercentChange) {
      best = {
        date: new Date(timestamp * 1000).toISOString().slice(0, 10),
        timestamp,
        percentChange: Number(percentChange.toFixed(4)),
        absPercentChange: Number(absPercentChange.toFixed(4)),
        open,
        close,
      };
    }
  }

  return best;
}

/**
 * Finds the largest intraday range ((high - low) / low) within the last 7 daily candles.
 * Ties are broken in favor of the most recent candle.
 */
export function computeLargestIntradayRange(
  ohlcvList: OhlcvCandle[],
  maxDays = 7
): LargestIntradayRange | null {
  const recentCandles = getRecentCandles(ohlcvList, maxDays);
  let best: LargestIntradayRange | null = null;

  for (const candle of recentCandles) {
    const [timestamp, , high, low] = candle;
    if (
      !Number.isFinite(timestamp) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      low <= 0 ||
      high < low
    ) {
      continue;
    }

    const rangeRatio = (high - low) / low;
    const rangePercent = rangeRatio * 100;

    if (best === null || rangeRatio > best.rangeRatio) {
      best = {
        date: new Date(timestamp * 1000).toISOString().slice(0, 10),
        timestamp,
        rangeRatio: Number(rangeRatio.toFixed(6)),
        rangePercent: Number(rangePercent.toFixed(4)),
        high,
        low,
      };
    }
  }

  return best;
}

/**
 * Fetches token, pool, and top-pool OHLCV data for a Solana token address
 * and computes the summary metrics, oldest-pool age, and short-horizon pool fields.
 */
export async function analyzeSolanaToken(
  client: CoinGeckoClient,
  tokenAddress: string,
  requestOptions?: RequestOptions & { nowMs?: number; maxPoolPages?: number }
): Promise<TokenAnalysisOutput> {
  const maxPoolPages = requestOptions?.maxPoolPages ?? 10;
  const [tokenRes, poolsResult] = await Promise.all([
    client.getSolanaToken(tokenAddress, requestOptions),
    client.getSolanaTokenPools(tokenAddress, maxPoolPages, requestOptions).catch((err) => {
      if (err instanceof NotFoundError) {
        return { pools: [] as PoolResource[], truncated: false };
      }
      throw err;
    }),
  ]);

  const tokenAttrs = tokenRes.data?.attributes;
  if (!tokenAttrs) {
    throw new NotFoundError(
      `/onchain/networks/solana/tokens/${tokenAddress}`,
      `Token ${tokenAddress} returned an empty payload`
    );
  }

  const { pools, truncated: poolsTruncated } = poolsResult;
  const rankedPools = rankPoolsByLiquidity(pools);
  const topPoolEntry = rankedPools[0] ?? null;
  const { oldestPoolCreatedAt, tokenAgeDays } = computeOldestPoolAge(
    pools,
    requestOptions?.nowMs
  );
  const shortHorizon = extractShortHorizonMetrics(
    topPoolEntry?.pool ?? null,
    tokenAddress
  );

  const poolsWithReserves = rankedPools.filter(
    (entry): entry is { pool: PoolResource; liquidityUsd: number } =>
      entry.liquidityUsd !== null
  );

  const sumPoolLiquidity =
    poolsWithReserves.length > 0
      ? poolsWithReserves.reduce((sum, entry) => sum + entry.liquidityUsd, 0)
      : null;

  const tokenTotalReserve = parseFiniteNumber(tokenAttrs.total_reserve_in_usd);
  const totalLiquidityUsd =
    sumPoolLiquidity !== null ? sumPoolLiquidity : tokenTotalReserve;

  const topPoolLiquidityShare =
    topPoolEntry !== null &&
    topPoolEntry.liquidityUsd !== null &&
    sumPoolLiquidity !== null &&
    sumPoolLiquidity > 0
      ? Number((topPoolEntry.liquidityUsd / sumPoolLiquidity).toFixed(6))
      : null;

  const topPoolLiquiditySharePercent =
    topPoolLiquidityShare !== null
      ? Number((topPoolLiquidityShare * 100).toFixed(2))
      : null;

  let largestSingleDayPriceMove7d: LargestDayMove | null = null;
  let largestIntradayRange7d: LargestIntradayRange | null = null;
  let dailyCandleCount7d = 0;

  if (topPoolEntry?.pool.attributes?.address) {
    const tokenSelector = resolvePoolTokenSelector(
      topPoolEntry.pool,
      tokenAddress
    );
    try {
      const ohlcvRes = await client.getSolanaPoolDailyOhlcv(
        topPoolEntry.pool.attributes.address,
        tokenSelector,
        7,
        requestOptions
      );
      const ohlcvList = ohlcvRes.data?.attributes?.ohlcv_list ?? [];
      dailyCandleCount7d = getRecentCandles(ohlcvList, 7).length;
      largestSingleDayPriceMove7d = computeLargestSingleDayMove(ohlcvList, 7);
      largestIntradayRange7d = computeLargestIntradayRange(ohlcvList, 7);
    } catch (err) {
      if (!(err instanceof NotFoundError)) {
        throw err;
      }
    }
  }

  return {
    tokenAddress: tokenAttrs.address ?? tokenAddress,
    symbol: tokenAttrs.symbol ?? null,
    name: tokenAttrs.name ?? null,
    priceUsd: parseFiniteNumber(tokenAttrs.price_usd),
    fdvUsd: parseFiniteNumber(tokenAttrs.fdv_usd),
    totalLiquidityUsd:
      totalLiquidityUsd !== null ? Number(totalLiquidityUsd.toFixed(2)) : null,
    volume24hUsd: parseFiniteNumber(tokenAttrs.volume_usd?.h24),
    numberOfPools: pools.length,
    poolsTruncated,
    oldestPoolCreatedAt,
    tokenAgeDays,
    topPool: topPoolEntry
      ? {
          address: topPoolEntry.pool.attributes.address,
          name: topPoolEntry.pool.attributes.name ?? null,
          liquidityUsd:
            topPoolEntry.liquidityUsd !== null
              ? Number(topPoolEntry.liquidityUsd.toFixed(2))
              : null,
        }
      : null,
    topPoolLiquidityShare,
    topPoolLiquiditySharePercent,
    largestSingleDayPriceMove7d,
    largestIntradayRange7d,
    dailyCandleCount7d,
    shortHorizon,
    poolAddresses: pools
      .map((p) => p.attributes?.address)
      .filter((addr): addr is string => Boolean(addr)),
    poolReservesUsd: Object.fromEntries(
      rankedPools
        .filter((entry) => Boolean(entry.pool.attributes?.address))
        .map((entry) => [entry.pool.attributes.address, entry.liquidityUsd])
    ),
  };
}
