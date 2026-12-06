import fs from "node:fs";
import path from "node:path";
import { analyzeSolanaToken } from "./analyzer.js";
import { CoinGeckoClient, NotFoundError } from "./client.js";
import { scoreTokenAnalysis, type RiskLevel, type TokenRiskScoreOutput } from "./scorer.js";
import { SCORING_CONFIG, type ScoringConfig } from "./scoringConfig.js";
import {
  getSolanaMintAccounts,
  getSolanaTopHolders,
  type SolanaMintInfo,
  type TopHoldersInfo,
} from "./solanaRpc.js";
import type { PoolResource, ShortHorizonMetrics, TokenAnalysisOutput } from "./types.js";

export const DEFAULT_SNAPSHOTS_DIR = "snapshots";

const MAJOR_SOLANA_TOKENS = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So",
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1",
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo",
]);

export type PoolDiscoverySource =
  | "new_pools"
  | "trending_pools"
  | "megafilter"
  | "network_pools";

export type TokenOutcome = "collapsed" | "dead" | "migrated" | "stable";
export type OutcomeWindow = "0h" | "1h" | "6h" | "24h" | "72h" | "7d";

export interface SnapshotRawFeatures {
  priceUsd: number | null;
  fdvUsd: number | null;
  totalLiquidityUsd: number | null;
  volume24hUsd: number | null;
  volumeToLiquidity24h: number | null;
  liquidityToFdv: number | null;
  numberOfPools: number;
  poolsTruncated: boolean;
  topPoolLiquidityUsd: number | null;
  topPoolLiquidityShare: number | null;
  oldestPoolCreatedAt: string | null;
  tokenAgeDays: number | null;
  tokenAgeMinutes: number | null;
  dailyCandleCount7d: number | null;
  largestSingleDayPriceMove7dPct: number | null;
  largestIntradayRange7dPct: number | null;
  shortHorizon: ShortHorizonMetrics | null;
  txnsPerMinute: number | null;
  buyersPerMinute: number | null;
  volumePerMinuteUsd: number | null;
  mintAuthorityActive: boolean | null;
  freezeAuthorityActive: boolean | null;
  token2022Extensions: string[];
  top1HolderExclLpShare: number | null;
  top10HoldersExclLpShare: number | null;
  excludedLpOrCurveAccounts: number | null;
}

export interface SnapshotTokenEntry {
  source: PoolDiscoverySource;
  analysis: TokenAnalysisOutput;
  mint: SolanaMintInfo | null;
  topHolders: TopHoldersInfo | null;
  rawFeatures: SnapshotRawFeatures;
  score: TokenRiskScoreOutput;
}

export interface SnapshotFile {
  createdAt: string;
  count: number;
  filters?: {
    minAgeDays?: number;
    maxAgeDays?: number;
    ageMinutesMin?: number;
    ageMinutesMax?: number;
    minLiquidity?: number;
    maxLiquidity?: number;
  };
  tokens: SnapshotTokenEntry[];
}

export interface SnapshotComparisonEntry {
  tokenAddress: string;
  symbol: string | null;
  source: PoolDiscoverySource;
  status: "ok" | "not_found" | "error";
  error?: string;
  originalScore: number;
  originalRiskLevel: RiskLevel;
  currentScore: number | null;
  currentRiskLevel: RiskLevel | null;
  originalPriceUsd: number | null;
  currentPriceUsd: number | null;
  priceChangePercent: number | null;
  originalLiquidityUsd: number | null;
  currentLiquidityUsd: number | null;
  liquidityChangeUsd: number | null;
  liquidityChangePercent: number | null;
  originalPoolCount?: number;
  currentPoolCount?: number;
  originalTopPoolAddress?: string | null;
  currentTopPoolAddress?: string | null;
  hasReplacementPool?: boolean;
  originalPoolDrained?: boolean;
  currentShortHorizon?: ShortHorizonMetrics | null;
  currentVolume24hUsd?: number | null;
  tokenAgeDays?: number | null;
  outcome: TokenOutcome;
  collapsed: boolean;
  dead: boolean;
  failed: boolean;
  migrated: boolean;
  collapseReason: string | null;
}

export interface BucketCollapseSummary {
  bucket: RiskLevel;
  scanned: number;
  rescannedOk: number;
  failedOrNotFound: number;
  collapsed: number;
  dead: number;
  failed: number;
  migrated: number;
  stable: number;
  collapseShare: number | null;
  collapseSharePercent: number | null;
  deadSharePercent: number | null;
  failedSharePercent: number | null;
  migratedSharePercent: number | null;
  stableSharePercent: number | null;
  lowSampleWarning: boolean;
}

export interface SnapshotCompareReport {
  snapshotFile: string;
  snapshotCreatedAt: string;
  comparedAt: string;
  elapsedHours: number | null;
  outcomeWindow: OutcomeWindow;
  collapseRule: string;
  effectiveSampleSize: number;
  totalFailed: number;
  totalSurviving: number;
  lowSampleWarning: boolean;
  entries: SnapshotComparisonEntry[];
  bucketSummary: BucketCollapseSummary[];
}

export function computeTokenAgeMinutes(
  oldestPoolCreatedAt: string | null,
  tokenAgeDays: number | null,
  referenceMs?: number
): number | null {
  if (oldestPoolCreatedAt && referenceMs !== undefined && Number.isFinite(referenceMs)) {
    const oldestMs = Date.parse(oldestPoolCreatedAt);
    if (Number.isFinite(oldestMs)) {
      return Math.max(0, (referenceMs - oldestMs) / 60_000);
    }
  }
  if (tokenAgeDays !== null && Number.isFinite(tokenAgeDays)) {
    return Math.max(0, tokenAgeDays * 1440);
  }
  return null;
}

export function buildRawFeatures(
  analysis: TokenAnalysisOutput,
  mint: SolanaMintInfo | null,
  topHolders: TopHoldersInfo | null,
  referenceMs?: number
): SnapshotRawFeatures {
  const volumeToLiquidity24h =
    analysis.volume24hUsd !== null &&
    analysis.totalLiquidityUsd !== null &&
    analysis.totalLiquidityUsd > 0
      ? Number((analysis.volume24hUsd / analysis.totalLiquidityUsd).toFixed(6))
      : null;

  const liquidityToFdv =
    analysis.totalLiquidityUsd !== null &&
    analysis.fdvUsd !== null &&
    analysis.fdvUsd > 0
      ? Number((analysis.totalLiquidityUsd / analysis.fdvUsd).toFixed(6))
      : null;

  const rawAgeMinutes = computeTokenAgeMinutes(
    analysis.oldestPoolCreatedAt,
    analysis.tokenAgeDays,
    referenceMs
  );
  const tokenAgeMinutes =
    rawAgeMinutes !== null ? Number(rawAgeMinutes.toFixed(2)) : null;
  const denomAgeMinutes =
    rawAgeMinutes !== null && rawAgeMinutes > 0 ? Math.max(rawAgeMinutes, 0.1) : rawAgeMinutes === 0 ? 0.1 : null;

  const buysH1 = analysis.shortHorizon?.txnsH1?.buys;
  const sellsH1 = analysis.shortHorizon?.txnsH1?.sells;
  const hasH1Txns =
    (buysH1 !== null && buysH1 !== undefined && Number.isFinite(buysH1)) ||
    (sellsH1 !== null && sellsH1 !== undefined && Number.isFinite(sellsH1));
  const totalTxnsH1 = hasH1Txns ? (buysH1 ?? 0) + (sellsH1 ?? 0) : null;

  const buyersH1 = analysis.shortHorizon?.txnsH1?.buyers;
  const volumeH1OrYoung24h =
    analysis.shortHorizon?.volumeH1Usd !== null &&
    analysis.shortHorizon?.volumeH1Usd !== undefined
      ? analysis.shortHorizon.volumeH1Usd
      : denomAgeMinutes !== null && denomAgeMinutes <= 60
        ? analysis.volume24hUsd
        : null;

  const txnsPerMinute =
    denomAgeMinutes !== null && totalTxnsH1 !== null
      ? Number((totalTxnsH1 / denomAgeMinutes).toFixed(6))
      : null;
  const buyersPerMinute =
    denomAgeMinutes !== null && buyersH1 !== null && buyersH1 !== undefined
      ? Number((buyersH1 / denomAgeMinutes).toFixed(6))
      : null;
  const volumePerMinuteUsd =
    denomAgeMinutes !== null && volumeH1OrYoung24h !== null
      ? Number((volumeH1OrYoung24h / denomAgeMinutes).toFixed(6))
      : null;

  return {
    priceUsd: analysis.priceUsd,
    fdvUsd: analysis.fdvUsd,
    totalLiquidityUsd: analysis.totalLiquidityUsd,
    volume24hUsd: analysis.volume24hUsd,
    volumeToLiquidity24h,
    liquidityToFdv,
    numberOfPools: analysis.numberOfPools,
    poolsTruncated: analysis.poolsTruncated,
    topPoolLiquidityUsd: analysis.topPool?.liquidityUsd ?? null,
    topPoolLiquidityShare: analysis.topPoolLiquidityShare,
    oldestPoolCreatedAt: analysis.oldestPoolCreatedAt,
    tokenAgeDays: analysis.tokenAgeDays,
    tokenAgeMinutes,
    dailyCandleCount7d: analysis.dailyCandleCount7d ?? null,
    largestSingleDayPriceMove7dPct:
      analysis.largestSingleDayPriceMove7d?.percentChange ?? null,
    largestIntradayRange7dPct:
      analysis.largestIntradayRange7d?.rangePercent ?? null,
    shortHorizon: analysis.shortHorizon ?? null,
    txnsPerMinute,
    buyersPerMinute,
    volumePerMinuteUsd,
    mintAuthorityActive: mint ? mint.mintAuthority !== null : null,
    freezeAuthorityActive: mint ? mint.freezeAuthority !== null : null,
    token2022Extensions: mint ? mint.extensions.map((e) => e.extension) : [],
    top1HolderExclLpShare: topHolders?.top1Share ?? null,
    top10HoldersExclLpShare: topHolders?.top10Share ?? null,
    excludedLpOrCurveAccounts: topHolders?.excludedLpOrCurveAccounts ?? null,
  };
}

function extractCandidateTokens(
  pools: PoolResource[],
  source: PoolDiscoverySource,
  filters?: {
    maxAgeDays?: number;
    ageMinutesMax?: number;
    maxLiquidity?: number;
    nowMs?: number;
  }
): Array<{ address: string; source: PoolDiscoverySource }> {
  const candidates: Array<{ address: string; source: PoolDiscoverySource }> = [];
  const nowMs = filters?.nowMs ?? Date.now();
  const effectiveMaxAgeMinutes =
    filters?.ageMinutesMax !== undefined
      ? filters.ageMinutesMax
      : filters?.maxAgeDays !== undefined
        ? filters.maxAgeDays * 1440
        : undefined;

  for (const pool of pools) {
    // Quick pre-filter: if pool itself is already older than maxAge, the token's
    // oldest pool is at least that old as well.
    if (effectiveMaxAgeMinutes !== undefined && pool.attributes?.pool_created_at) {
      const createdMs = Date.parse(pool.attributes.pool_created_at);
      if (Number.isFinite(createdMs)) {
        const poolAgeMinutes = (nowMs - createdMs) / 60_000;
        if (poolAgeMinutes > effectiveMaxAgeMinutes) {
          continue;
        }
      }
    }

    // Quick pre-filter: total liquidity across pools is >= single pool reserve.
    if (filters?.maxLiquidity !== undefined && pool.attributes?.reserve_in_usd != null) {
      const reserve = Number(pool.attributes.reserve_in_usd);
      if (Number.isFinite(reserve) && reserve > filters.maxLiquidity) {
        continue;
      }
    }

    const baseId = pool.relationships?.base_token?.data?.id ?? "";
    const quoteId = pool.relationships?.quote_token?.data?.id ?? "";
    for (const rawId of [baseId, quoteId]) {
      const address = rawId.replace(/^solana_/, "");
      if (address && !MAJOR_SOLANA_TOKENS.has(address)) {
        candidates.push({ address, source });
        break;
      }
    }
  }
  return candidates;
}

/**
 * Loads all token addresses present in existing JSON files inside `snapshotsDir`.
 */
export function loadExistingSnapshotAddresses(
  snapshotsDir = DEFAULT_SNAPSHOTS_DIR
): Set<string> {
  const existing = new Set<string>();
  if (!fs.existsSync(snapshotsDir)) {
    return existing;
  }

  const files = fs
    .readdirSync(snapshotsDir)
    .filter((f) => f.endsWith(".json"));

  for (const file of files) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(snapshotsDir, file), "utf8")
      ) as Partial<SnapshotFile>;
      if (Array.isArray(parsed.tokens)) {
        for (const token of parsed.tokens) {
          const addr = token?.analysis?.tokenAddress;
          if (typeof addr === "string" && addr.trim()) {
            existing.add(addr.trim());
          }
        }
      }
    } catch {
      // ignore malformed files
    }
  }

  return existing;
}

/**
 * Picks up to `count` distinct non-major Solana token addresses split across new_pools
 * and trending_pools (default 80% new_pools, 20% trending_pools), excluding `excludeAddresses`.
 */
export function selectSnapshotCandidates(
  newPools: PoolResource[],
  trendingPools: PoolResource[],
  count: number,
  newPoolsShare = 0.8,
  excludeAddresses?: Set<string>
): Array<{ address: string; source: PoolDiscoverySource }> {
  if (count <= 0) return [];

  const clampedShare = Math.max(0, Math.min(1, newPoolsShare));
  const newCandidates = extractCandidateTokens(newPools, "new_pools");
  const trendingCandidates = extractCandidateTokens(trendingPools, "trending_pools");

  const targetNew = Math.round(count * clampedShare);
  const seen = new Set<string>(excludeAddresses);
  const selected: Array<{ address: string; source: PoolDiscoverySource }> = [];

  for (const item of newCandidates) {
    if (selected.length >= targetNew) break;
    if (!seen.has(item.address)) {
      seen.add(item.address);
      selected.push(item);
    }
  }

  for (const item of trendingCandidates) {
    if (selected.length >= count) break;
    if (!seen.has(item.address)) {
      seen.add(item.address);
      selected.push(item);
    }
  }

  for (const item of newCandidates) {
    if (selected.length >= count) break;
    if (!seen.has(item.address)) {
      seen.add(item.address);
      selected.push(item);
    }
  }

  return selected;
}

function computeElapsedHours(startIso: string, endIso: string): number | null {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return null;
  }
  return Number(Math.max(0, (endMs - startMs) / 3_600_000).toFixed(2));
}

export function resolveOutcomeWindow(
  elapsedHours: number | null,
  explicitWindow?: OutcomeWindow
): OutcomeWindow {
  if (explicitWindow) return explicitWindow;
  if (elapsedHours === null) return "0h";
  if (elapsedHours >= 144) return "7d";
  if (elapsedHours >= 60) return "72h";
  if (elapsedHours >= 20) return "24h";
  if (elapsedHours >= 4) return "6h";
  if (elapsedHours >= 0.75) return "1h";
  return "0h";
}

function calcPercentDelta(before: number | null, after: number | null): number | null {
  if (before === null || after === null || before === 0) return null;
  return Number((((after - before) / before) * 100).toFixed(2));
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  const runWorker = async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  };
  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

export interface SnapshotOptions {
  count: number;
  newPoolsShare?: number;
  minAgeDays?: number;
  maxAgeDays?: number;
  ageMinutesMin?: number;
  ageMinutesMax?: number;
  minLiquidity?: number;
  maxLiquidity?: number;
  snapshotsDir?: string;
  skipExisting?: boolean;
  excludeAddresses?: Set<string>;
  bypassCache?: boolean;
  includeRpc?: boolean;
  includeTopHolders?: boolean;
  concurrency?: number;
  batchMintFetcher?: (addresses: string[]) => Promise<Map<string, SolanaMintInfo | null>>;
  topHoldersFetcher?: (
    address: string,
    analysis: TokenAnalysisOutput,
    mint: SolanaMintInfo | null
  ) => Promise<TopHoldersInfo | null>;
  nowFn?: () => Date;
}

function passesSnapshotFilters(
  analysis: TokenAnalysisOutput,
  filters: {
    minAgeDays?: number;
    maxAgeDays?: number;
    ageMinutesMin?: number;
    ageMinutesMax?: number;
    minLiquidity?: number;
    maxLiquidity?: number;
  },
  nowMs?: number
): boolean {
  const ageMinutes = computeTokenAgeMinutes(
    analysis.oldestPoolCreatedAt,
    analysis.tokenAgeDays,
    nowMs
  );
  const ageDays = ageMinutes !== null ? ageMinutes / 1440 : analysis.tokenAgeDays;

  if (filters.minAgeDays !== undefined) {
    if (ageDays === null || ageDays < filters.minAgeDays) {
      return false;
    }
  }
  if (filters.maxAgeDays !== undefined) {
    if (ageDays === null || ageDays > filters.maxAgeDays) {
      return false;
    }
  }
  if (filters.ageMinutesMin !== undefined) {
    if (ageMinutes === null || ageMinutes < filters.ageMinutesMin) {
      return false;
    }
  }
  if (filters.ageMinutesMax !== undefined) {
    if (ageMinutes === null || ageMinutes > filters.ageMinutesMax) {
      return false;
    }
  }
  if (filters.minLiquidity !== undefined) {
    if (
      analysis.totalLiquidityUsd === null ||
      analysis.totalLiquidityUsd < filters.minLiquidity
    ) {
      return false;
    }
  }
  if (filters.maxLiquidity !== undefined) {
    if (
      analysis.totalLiquidityUsd === null ||
      analysis.totalLiquidityUsd > filters.maxLiquidity
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Scans `count` tokens from CoinGecko Solana discovery feeds, optionally filtered by
 * oldest-pool age (`minAgeDays`, `maxAgeDays`, `ageMinutesMin`, `ageMinutesMax`) and
 * liquidity bounds (`minLiquidity`, `maxLiquidity`), deduping against earlier snapshots,
 * and saves raw features + analysis + mint/holder/score to `snapshotsDir`.
 */
export async function createSnapshot(
  client: CoinGeckoClient,
  options: SnapshotOptions
): Promise<{ filePath: string; snapshot: SnapshotFile }> {
  const {
    count,
    newPoolsShare = 0.8,
    minAgeDays,
    maxAgeDays,
    ageMinutesMin,
    ageMinutesMax,
    minLiquidity,
    maxLiquidity,
    snapshotsDir = DEFAULT_SNAPSHOTS_DIR,
    skipExisting = true,
    excludeAddresses,
    bypassCache = false,
    includeRpc = true,
    includeTopHolders = true,
    concurrency = 4,
    batchMintFetcher = (addrs) => getSolanaMintAccounts(addrs, { bypassCache }),
    topHoldersFetcher = async (addr, analysis, mint) => {
      try {
        return await getSolanaTopHolders(addr, {
          knownPoolAddresses: analysis.poolAddresses,
          totalSupplyRaw: mint?.supply ?? null,
          bypassCache,
          maxRetries: 0,
        });
      } catch {
        return null;
      }
    },
    nowFn = () => new Date(),
  } = options;

  const excluded = new Set<string>(excludeAddresses);
  if (skipExisting) {
    for (const addr of loadExistingSnapshotAddresses(snapshotsDir)) {
      excluded.add(addr);
    }
  }

  const hasFilters =
    minAgeDays !== undefined ||
    maxAgeDays !== undefined ||
    ageMinutesMin !== undefined ||
    ageMinutesMax !== undefined ||
    minLiquidity !== undefined ||
    maxLiquidity !== undefined;

  const now = nowFn();
  const nowMs = now.getTime();
  let candidateQueue: Array<{ address: string; source: PoolDiscoverySource }> = [];

  if (hasFilters) {
    const isShortAgeFocus = ageMinutesMax !== undefined && ageMinutesMax <= 180;
    const hourMin =
      minAgeDays !== undefined
        ? Math.floor(minAgeDays * 24)
        : ageMinutesMin !== undefined
          ? Math.floor(ageMinutesMin / 60)
          : undefined;
    const hourMax =
      maxAgeDays !== undefined
        ? Math.ceil(maxAgeDays * 24)
        : ageMinutesMax !== undefined
          ? Math.max(1, Math.ceil(ageMinutesMax / 60))
          : undefined;

    const [
      megaVol,
      megaTx,
      megaTrend6h,
      megaTrend24h,
      trend5m,
      trend1h,
      trend6h,
      trend24h,
      netVol,
      deeperNew,
    ] = await Promise.all([
      client
        .getSolanaMegafilterPoolsPages(
          isShortAgeFocus ? 2 : 10,
          {
            poolCreatedHourMin: hourMin,
            poolCreatedHourMax: hourMax,
            reserveInUsdMin: minLiquidity,
            reserveInUsdMax: maxLiquidity,
            sort: "h24_volume_usd_desc",
          },
          { bypassCache }
        )
        .catch(() => [] as PoolResource[]),
      client
        .getSolanaMegafilterPoolsPages(
          isShortAgeFocus ? 1 : 5,
          {
            poolCreatedHourMin: hourMin,
            poolCreatedHourMax: hourMax,
            reserveInUsdMin: minLiquidity,
            reserveInUsdMax: maxLiquidity,
            sort: "h24_tx_count_desc",
          },
          { bypassCache }
        )
        .catch(() => [] as PoolResource[]),
      client
        .getSolanaMegafilterPoolsPages(
          isShortAgeFocus ? 2 : 4,
          {
            poolCreatedHourMin: hourMin,
            poolCreatedHourMax: hourMax,
            reserveInUsdMin: minLiquidity,
            reserveInUsdMax: maxLiquidity,
            sort: "h6_trending",
          },
          { bypassCache }
        )
        .catch(() => [] as PoolResource[]),
      client
        .getSolanaMegafilterPoolsPages(
          isShortAgeFocus ? 1 : 4,
          {
            poolCreatedHourMin: hourMin,
            poolCreatedHourMax: hourMax,
            reserveInUsdMin: minLiquidity,
            reserveInUsdMax: maxLiquidity,
            sort: "h24_trending",
          },
          { bypassCache }
        )
        .catch(() => [] as PoolResource[]),
      client.getSolanaTrendingPoolsPages(2, { bypassCache }, "5m").catch(() => [] as PoolResource[]),
      client.getSolanaTrendingPoolsPages(2, { bypassCache }, "1h").catch(() => [] as PoolResource[]),
      client.getSolanaTrendingPoolsPages(2, { bypassCache }, "6h").catch(() => [] as PoolResource[]),
      client.getSolanaTrendingPoolsPages(3, { bypassCache }, "24h").catch(() => [] as PoolResource[]),
      client
        .getSolanaNetworkPoolsPages(3, "h24_volume_usd_desc", { bypassCache })
        .catch(() => [] as PoolResource[]),
      client
        .getSolanaNewPoolsPages(isShortAgeFocus ? 15 : 8, { bypassCache })
        .catch(() => [] as PoolResource[]),
    ]);

    const seenCandidate = new Set<string>(excluded);
    const allStreams: Array<{ pools: PoolResource[]; source: PoolDiscoverySource }> = isShortAgeFocus
      ? [
          { pools: deeperNew, source: "new_pools" },
          { pools: trend5m, source: "trending_pools" },
          { pools: trend1h, source: "trending_pools" },
          { pools: megaTrend6h, source: "megafilter" },
          { pools: megaVol, source: "megafilter" },
          { pools: megaTx, source: "megafilter" },
          { pools: megaTrend24h, source: "megafilter" },
          { pools: trend6h, source: "trending_pools" },
          { pools: trend24h, source: "trending_pools" },
          { pools: netVol, source: "network_pools" },
        ]
      : [
          { pools: megaVol, source: "megafilter" },
          { pools: megaTx, source: "megafilter" },
          { pools: megaTrend6h, source: "megafilter" },
          { pools: megaTrend24h, source: "megafilter" },
          { pools: trend24h, source: "trending_pools" },
          { pools: trend6h, source: "trending_pools" },
          { pools: trend1h, source: "trending_pools" },
          { pools: trend5m, source: "trending_pools" },
          { pools: netVol, source: "network_pools" },
          { pools: deeperNew, source: "new_pools" },
        ];

    for (const stream of allStreams) {
      for (const item of extractCandidateTokens(stream.pools, stream.source, {
        maxAgeDays,
        ageMinutesMax,
        maxLiquidity,
        nowMs,
      })) {
        if (!seenCandidate.has(item.address)) {
          seenCandidate.add(item.address);
          candidateQueue.push(item);
        }
      }
    }
  } else {
    const targetNew = Math.round(count * Math.max(0, Math.min(1, newPoolsShare)));
    const targetTrend = Math.max(0, count - targetNew);
    const extraPages = excluded.size > 0 ? 2 : 0;
    const newPages = Math.max(1, Math.min(20, Math.ceil((targetNew * 1.5) / 20) + extraPages));
    const trendPages = Math.max(1, Math.min(10, Math.ceil((targetTrend * 1.5) / 20) + extraPages));

    const [newPools, trendingPools] = await Promise.all([
      client.getSolanaNewPoolsPages(newPages, { bypassCache }),
      client.getSolanaTrendingPoolsPages(trendPages, { bypassCache }),
    ]);

    candidateQueue = selectSnapshotCandidates(
      newPools,
      trendingPools,
      count,
      newPoolsShare,
      excluded
    );
  }

  const matchedAnalyses: Array<{
    source: PoolDiscoverySource;
    analysis: TokenAnalysisOutput;
  }> = [];

  if (hasFilters) {
    // Process in chunks of `concurrency` until we collect `count` tokens passing age/liquidity filters
    for (let i = 0; i < candidateQueue.length && matchedAnalyses.length < count; i += concurrency) {
      const batch = candidateQueue.slice(i, i + concurrency);
      const batchResults = await Promise.all(
        batch.map(async ({ address, source }) => {
          try {
            const analysis = await analyzeSolanaToken(client, address, {
              bypassCache,
              nowMs,
            });
            if (
              passesSnapshotFilters(
                analysis,
                {
                  minAgeDays,
                  maxAgeDays,
                  ageMinutesMin,
                  ageMinutesMax,
                  minLiquidity,
                  maxLiquidity,
                },
                nowMs
              )
            ) {
              return { source, analysis };
            }
            return null;
          } catch (err) {
            if (err instanceof NotFoundError) return null;
            throw err;
          }
        })
      );
      for (const res of batchResults) {
        if (res && matchedAnalyses.length < count) {
          matchedAnalyses.push(res);
        }
      }
    }
  } else {
    const batchResults = await mapWithConcurrency(
      candidateQueue,
      concurrency,
      async ({ address, source }) => {
        try {
          const analysis = await analyzeSolanaToken(client, address, {
            bypassCache,
            nowMs,
          });
          return { source, analysis };
        } catch (err) {
          if (err instanceof NotFoundError) return null;
          throw err;
        }
      }
    );
    for (const res of batchResults) {
      if (res) matchedAnalyses.push(res);
    }
  }

  let mintMap = new Map<string, SolanaMintInfo | null>();
  if (includeRpc && matchedAnalyses.length > 0) {
    try {
      mintMap = await batchMintFetcher(
        matchedAnalyses.map((m) => m.analysis.tokenAddress)
      );
    } catch {
      mintMap = new Map();
    }
  }

  let holdersRateLimited = false;
  const tokens: SnapshotTokenEntry[] = [];
  for (const { source, analysis } of matchedAnalyses) {
    const address = analysis.tokenAddress;
    const mint = mintMap.get(address) ?? null;
    let topHolders: TopHoldersInfo | null = null;
    if (includeRpc && includeTopHolders && !holdersRateLimited) {
      topHolders = await topHoldersFetcher(address, analysis, mint);
      if (topHolders === null && !options.topHoldersFetcher) {
        holdersRateLimited = true;
      }
    }
    const rawFeatures = buildRawFeatures(analysis, mint, topHolders, nowMs);
    const score = scoreTokenAnalysis(analysis, { mint, topHolders });
    tokens.push({ source, analysis, mint, topHolders, rawFeatures, score });
  }

  const createdAt = now.toISOString();
  const safeTimestamp = createdAt.replace(/[:.]/g, "-");
  const snapshot: SnapshotFile = {
    createdAt,
    count: tokens.length,
    ...(hasFilters
      ? {
          filters: {
            ...(minAgeDays !== undefined ? { minAgeDays } : {}),
            ...(maxAgeDays !== undefined ? { maxAgeDays } : {}),
            ...(ageMinutesMin !== undefined ? { ageMinutesMin } : {}),
            ...(ageMinutesMax !== undefined ? { ageMinutesMax } : {}),
            ...(minLiquidity !== undefined ? { minLiquidity } : {}),
            ...(maxLiquidity !== undefined ? { maxLiquidity } : {}),
          },
        }
      : {}),
    tokens,
  };

  fs.mkdirSync(snapshotsDir, { recursive: true });
  const filePath = path.join(snapshotsDir, `snapshot_${safeTimestamp}.json`);
  fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2), "utf8");

  return { filePath, snapshot };
}

export function findLatestSnapshotFile(snapshotsDir = DEFAULT_SNAPSHOTS_DIR): string {
  if (!fs.existsSync(snapshotsDir)) {
    throw new Error(`Snapshots directory not found: ${snapshotsDir}`);
  }
  const files = fs
    .readdirSync(snapshotsDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  if (files.length === 0) {
    throw new Error(`No snapshot JSON files found in ${snapshotsDir}`);
  }
  return path.join(snapshotsDir, files[files.length - 1]);
}

export interface OutcomeEvaluationInput {
  priceChangePercent: number | null;
  liquidityChangePercent: number | null;
  originalPoolDrained: boolean;
  hasReplacementPool: boolean;
  elapsedHours?: number | null;
  outcomeWindow?: OutcomeWindow;
  tokenAgeDays?: number | null;
  shortHorizon?: ShortHorizonMetrics | null;
  volume24hUsd?: number | null;
  config?: ScoringConfig;
}

/**
 * Classifies a rescanned token into collapsed, migrated, dead, or stable using
 * configurable thresholds in SCORING_CONFIG.outcomeRules:
 * - For mid-age tokens (age >= 1d) or 24h/72h/7d windows: liquidity down 50%+ (no replacement),
 *   price down 70%+, or dead (near-zero 24h volume).
 * - For young tokens (<1d) on <24h windows: price down >80%, liquidity down >80% (no replacement),
 *   or dead (elapsed >= 1h and h1 txns <= 1 or h1 volume <= $10).
 */
export function evaluateTokenOutcome(input: OutcomeEvaluationInput): {
  outcome: TokenOutcome;
  collapsed: boolean;
  dead: boolean;
  failed: boolean;
  migrated: boolean;
  collapseReason: string | null;
} {
  const {
    priceChangePercent,
    liquidityChangePercent,
    originalPoolDrained,
    hasReplacementPool,
    elapsedHours = null,
    outcomeWindow,
    tokenAgeDays = null,
    shortHorizon = null,
    volume24hUsd = null,
    config = SCORING_CONFIG,
  } = input;

  const rules = config.outcomeRules;
  const isMultiDayWindow =
    outcomeWindow === "24h" || outcomeWindow === "72h" || outcomeWindow === "7d";
  const isMidAge =
    (tokenAgeDays !== null &&
      tokenAgeDays !== undefined &&
      tokenAgeDays >= rules.midAgeMinDays) ||
    isMultiDayWindow;

  const priceThreshold = isMidAge
    ? rules.midAge.priceDropCollapsePercent
    : rules.shortTerm.priceDropCollapsePercent;
  const liqThreshold = isMidAge
    ? rules.midAge.liquidityDropCollapsePercent
    : rules.shortTerm.liquidityDropCollapsePercent;

  const priceCollapsed =
    priceChangePercent !== null &&
    (isMidAge
      ? priceChangePercent <= priceThreshold
      : priceChangePercent < priceThreshold);
  const liqCollapsed =
    liquidityChangePercent !== null &&
    (isMidAge
      ? liquidityChangePercent <= liqThreshold
      : liquidityChangePercent < liqThreshold);

  if (priceCollapsed) {
    const parts = [`price ${priceChangePercent!.toFixed(2)}%`];
    if (liqCollapsed) {
      parts.push(`liquidity ${liquidityChangePercent!.toFixed(2)}%`);
    }
    return {
      outcome: "collapsed",
      collapsed: true,
      dead: false,
      failed: true,
      migrated: false,
      collapseReason: parts.join(", "),
    };
  }

  if ((originalPoolDrained || liqCollapsed) && hasReplacementPool) {
    const parts: string[] = [];
    if (liqCollapsed) {
      parts.push(`total liquidity ${liquidityChangePercent!.toFixed(2)}%`);
    } else {
      parts.push("original pool drained");
    }
    parts.push("replacement pool active");
    return {
      outcome: "migrated",
      collapsed: false,
      dead: false,
      failed: false,
      migrated: true,
      collapseReason: parts.join(", "),
    };
  }

  if (liqCollapsed) {
    return {
      outcome: "collapsed",
      collapsed: true,
      dead: false,
      failed: true,
      migrated: false,
      collapseReason: `liquidity ${liquidityChangePercent!.toFixed(2)}% (no replacement pool)`,
    };
  }

  if (isMidAge) {
    const minHours = rules.midAge.deadMinElapsedHours;
    if (elapsedHours !== null && elapsedHours >= minHours) {
      const vol24NearZero =
        volume24hUsd === null || volume24hUsd <= rules.midAge.deadMax24hVolumeUsd;
      if (vol24NearZero) {
        return {
          outcome: "dead",
          collapsed: false,
          dead: true,
          failed: true,
          migrated: false,
          collapseReason: `dead (24h vol ${volume24hUsd !== null ? `$${volume24hUsd.toFixed(2)}` : "null"})`,
        };
      }
    }
  } else if (
    elapsedHours !== null &&
    elapsedHours >= rules.shortTerm.deadMinElapsedHours &&
    shortHorizon
  ) {
    const buys = shortHorizon.txnsH1?.buys;
    const sells = shortHorizon.txnsH1?.sells;
    const hasTxns =
      buys !== null && buys !== undefined && sells !== null && sells !== undefined;
    const totalH1Txns = hasTxns ? buys + sells : null;
    const volH1 = shortHorizon.volumeH1Usd;

    const txnsNearZero =
      totalH1Txns !== null && totalH1Txns <= rules.shortTerm.deadMaxH1Txns;
    const volNearZero =
      volH1 !== null && volH1 <= rules.shortTerm.deadMaxH1VolumeUsd;

    if (txnsNearZero || volNearZero) {
      const deadParts: string[] = [];
      if (txnsNearZero) deadParts.push(`h1 txns ${totalH1Txns}`);
      if (volNearZero) deadParts.push(`h1 vol $${volH1!.toFixed(2)}`);
      return {
        outcome: "dead",
        collapsed: false,
        dead: true,
        failed: true,
        migrated: false,
        collapseReason: `dead (${deadParts.join(", ")})`,
      };
    }
  }

  return {
    outcome: "stable",
    collapsed: false,
    dead: false,
    failed: false,
    migrated: false,
    collapseReason: null,
  };
}

export function computeBucketSummary(
  entries: SnapshotComparisonEntry[]
): BucketCollapseSummary[] {
  const buckets: RiskLevel[] = ["LOW", "MODERATE", "HIGH", "CRITICAL"];
  return buckets.map((bucket) => {
    const inBucket = entries.filter((e) => e.originalRiskLevel === bucket);
    const rescannedOk = inBucket.filter((e) => e.status === "ok").length;
    const failedOrNotFound = inBucket.length - rescannedOk;
    const collapsed = inBucket.filter((e) => e.outcome === "collapsed").length;
    const dead = inBucket.filter((e) => e.outcome === "dead").length;
    const failed = collapsed + dead;
    const migrated = inBucket.filter((e) => e.outcome === "migrated").length;
    const stable = inBucket.filter((e) => e.outcome === "stable").length;
    const surviving = rescannedOk - failed;
    const collapseShare =
      rescannedOk > 0 ? Number((collapsed / rescannedOk).toFixed(4)) : null;
    const collapseSharePercent =
      collapseShare !== null ? Number((collapseShare * 100).toFixed(2)) : null;
    const deadSharePercent =
      rescannedOk > 0 ? Number(((dead / rescannedOk) * 100).toFixed(2)) : null;
    const failedSharePercent =
      rescannedOk > 0 ? Number(((failed / rescannedOk) * 100).toFixed(2)) : null;
    const migratedSharePercent =
      rescannedOk > 0 ? Number(((migrated / rescannedOk) * 100).toFixed(2)) : null;
    const stableSharePercent =
      rescannedOk > 0 ? Number(((stable / rescannedOk) * 100).toFixed(2)) : null;
    const lowSampleWarning =
      rescannedOk > 0 && (failed < 20 || surviving < 20);

    return {
      bucket,
      scanned: inBucket.length,
      rescannedOk,
      failedOrNotFound,
      collapsed,
      dead,
      failed,
      migrated,
      stable,
      collapseShare,
      collapseSharePercent,
      deadSharePercent,
      failedSharePercent,
      migratedSharePercent,
      stableSharePercent,
      lowSampleWarning,
    };
  });
}

function detectReplacementAndDrain(
  origAnalysis: TokenAnalysisOutput,
  freshAnalysis: TokenAnalysisOutput,
  liqDropThresholdPercent: number
): { originalPoolDrained: boolean; hasReplacementPool: boolean } {
  const origTopAddr = origAnalysis.topPool?.address ?? null;
  const origTopLiq = origAnalysis.topPool?.liquidityUsd ?? null;
  const freshPoolAddrs =
    freshAnalysis.poolAddresses ??
    (freshAnalysis.topPool?.address ? [freshAnalysis.topPool.address] : []);

  const hasReplacementPool =
    (origTopAddr !== null && freshPoolAddrs.some((a) => a !== origTopAddr)) ||
    freshAnalysis.numberOfPools > origAnalysis.numberOfPools ||
    (origTopAddr !== null &&
      freshAnalysis.topPool?.address !== undefined &&
      freshAnalysis.topPool.address !== null &&
      freshAnalysis.topPool.address !== origTopAddr);

  let originalPoolDrained = false;
  if (origTopAddr && origTopLiq !== null && origTopLiq > 0) {
    const origPoolNowLiq =
      freshAnalysis.poolReservesUsd?.[origTopAddr] ??
      (freshAnalysis.topPool?.address === origTopAddr
        ? freshAnalysis.topPool.liquidityUsd
        : null);
    if (origPoolNowLiq !== null) {
      const pct = ((origPoolNowLiq - origTopLiq) / origTopLiq) * 100;
      if (pct <= liqDropThresholdPercent) {
        originalPoolDrained = true;
      }
    } else if (freshPoolAddrs.length > 0 && !freshPoolAddrs.includes(origTopAddr)) {
      originalPoolDrained = true;
    }
  }

  return { originalPoolDrained, hasReplacementPool };
}

export interface CompareOptions {
  includeRpc?: boolean;
  concurrency?: number;
  outcomeWindow?: OutcomeWindow;
  config?: ScoringConfig;
  batchMintFetcher?: (addresses: string[]) => Promise<Map<string, SolanaMintInfo | null>>;
  nowFn?: () => Date;
}

export const COLLAPSE_RULE_DESCRIPTION =
  "short-term (<1d): price <-80% | liq <-80% (no replacement) | dead (h1 txns<=1 or vol<=$10); mid-age (>=1d or 24h/72h/7d): price <=-70% | liq <=-50% (no replacement) | dead (24h vol<=$100)";

/**
 * Loads a saved snapshot file, rescans every token live (bypassing cache),
 * classifies each token as collapsed, migrated, dead, or stable using total liquidity
 * across all pools and configurable outcome windows, and summarizes per risk bucket.
 */
export async function compareSnapshot(
  client: CoinGeckoClient,
  snapshotFilePath: string,
  options: CompareOptions = {}
): Promise<SnapshotCompareReport> {
  if (!fs.existsSync(snapshotFilePath)) {
    throw new Error(`Snapshot file not found: ${snapshotFilePath}`);
  }

  const {
    includeRpc = true,
    concurrency = 4,
    outcomeWindow: explicitWindow,
    config = SCORING_CONFIG,
    batchMintFetcher = (addrs) => getSolanaMintAccounts(addrs, { bypassCache: true }),
    nowFn = () => new Date(),
  } = options;

  const snapshot = JSON.parse(
    fs.readFileSync(snapshotFilePath, "utf8")
  ) as SnapshotFile;

  let freshMintMap = new Map<string, SolanaMintInfo | null>();
  if (includeRpc && snapshot.tokens.length > 0) {
    try {
      freshMintMap = await batchMintFetcher(
        snapshot.tokens.map((t) => t.analysis.tokenAddress)
      );
    } catch {
      freshMintMap = new Map();
    }
  }

  const comparedAt = nowFn().toISOString();
  const elapsedHours = computeElapsedHours(snapshot.createdAt, comparedAt);
  const outcomeWindow = resolveOutcomeWindow(elapsedHours, explicitWindow);

  const entries = await mapWithConcurrency(
    snapshot.tokens,
    concurrency,
    async (item): Promise<SnapshotComparisonEntry> => {
      const addr = item.analysis.tokenAddress;
      try {
        const freshAnalysis = await analyzeSolanaToken(client, addr, {
          bypassCache: true,
        });
        const freshMint = freshMintMap.get(addr) ?? item.mint ?? null;
        const freshScore = scoreTokenAnalysis(freshAnalysis, {
          mint: freshMint,
          topHolders: item.topHolders ?? null,
          config,
        });

        const tokenAgeDays =
          item.analysis.tokenAgeDays ?? freshAnalysis.tokenAgeDays ?? null;
        const isMidAge =
          (tokenAgeDays !== null &&
            tokenAgeDays >= config.outcomeRules.midAgeMinDays) ||
          outcomeWindow === "24h" ||
          outcomeWindow === "72h" ||
          outcomeWindow === "7d";
        const drainThreshold = isMidAge
          ? config.outcomeRules.midAge.liquidityDropCollapsePercent
          : config.outcomeRules.shortTerm.liquidityDropCollapsePercent;

        const origLiq = item.analysis.totalLiquidityUsd;
        const currLiq = freshAnalysis.totalLiquidityUsd;
        const liquidityChangeUsd =
          origLiq !== null && currLiq !== null
            ? Number((currLiq - origLiq).toFixed(2))
            : null;
        const priceChangePercent = calcPercentDelta(
          item.analysis.priceUsd,
          freshAnalysis.priceUsd
        );
        const liquidityChangePercent = calcPercentDelta(origLiq, currLiq);
        const { originalPoolDrained, hasReplacementPool } =
          detectReplacementAndDrain(item.analysis, freshAnalysis, drainThreshold);
        const { outcome, collapsed, dead, failed, migrated, collapseReason } =
          evaluateTokenOutcome({
            priceChangePercent,
            liquidityChangePercent,
            originalPoolDrained,
            hasReplacementPool,
            elapsedHours,
            outcomeWindow,
            tokenAgeDays,
            shortHorizon: freshAnalysis.shortHorizon ?? null,
            volume24hUsd: freshAnalysis.volume24hUsd,
            config,
          });

        return {
          tokenAddress: addr,
          symbol: freshAnalysis.symbol ?? item.analysis.symbol,
          source: item.source,
          status: "ok",
          originalScore: item.score.riskScore,
          originalRiskLevel: item.score.riskLevel,
          currentScore: freshScore.riskScore,
          currentRiskLevel: freshScore.riskLevel,
          originalPriceUsd: item.analysis.priceUsd,
          currentPriceUsd: freshAnalysis.priceUsd,
          priceChangePercent,
          originalLiquidityUsd: origLiq,
          currentLiquidityUsd: currLiq,
          liquidityChangeUsd,
          liquidityChangePercent,
          originalPoolCount: item.analysis.numberOfPools,
          currentPoolCount: freshAnalysis.numberOfPools,
          originalTopPoolAddress: item.analysis.topPool?.address ?? null,
          currentTopPoolAddress: freshAnalysis.topPool?.address ?? null,
          hasReplacementPool,
          originalPoolDrained,
          currentShortHorizon: freshAnalysis.shortHorizon ?? null,
          currentVolume24hUsd: freshAnalysis.volume24hUsd,
          tokenAgeDays,
          outcome,
          collapsed,
          dead,
          failed,
          migrated,
          collapseReason,
        };
      } catch (err) {
        const isNotFound = err instanceof NotFoundError;
        return {
          tokenAddress: addr,
          symbol: item.analysis.symbol,
          source: item.source,
          status: isNotFound ? "not_found" : "error",
          error: err instanceof Error ? err.message : String(err),
          originalScore: item.score.riskScore,
          originalRiskLevel: item.score.riskLevel,
          currentScore: null,
          currentRiskLevel: null,
          originalPriceUsd: item.analysis.priceUsd,
          currentPriceUsd: null,
          priceChangePercent: null,
          originalLiquidityUsd: item.analysis.totalLiquidityUsd,
          currentLiquidityUsd: null,
          liquidityChangeUsd: null,
          liquidityChangePercent: null,
          outcome: "stable",
          collapsed: false,
          dead: false,
          failed: false,
          migrated: false,
          collapseReason: null,
        };
      }
    }
  );

  const bucketSummary = computeBucketSummary(entries);
  const effectiveSampleSize = entries.filter((e) => e.status === "ok").length;
  const totalFailed = entries.filter((e) => e.status === "ok" && e.failed).length;
  const totalSurviving = effectiveSampleSize - totalFailed;

  return {
    snapshotFile: snapshotFilePath,
    snapshotCreatedAt: snapshot.createdAt,
    comparedAt,
    elapsedHours,
    outcomeWindow,
    collapseRule: COLLAPSE_RULE_DESCRIPTION,
    effectiveSampleSize,
    totalFailed,
    totalSurviving,
    lowSampleWarning:
      effectiveSampleSize > 0 && (totalFailed < 20 || totalSurviving < 20),
    entries,
    bucketSummary,
  };
}

/**
 * Re-applies the collapsed/migrated/dead/stable classification onto an existing compare JSON report.
 */
export async function reclassifyCompareFile(
  compareFilePath: string,
  options: {
    snapshotFilePath?: string;
    outcomeWindow?: OutcomeWindow;
    client?: CoinGeckoClient | null;
    config?: ScoringConfig;
  } = {}
): Promise<SnapshotCompareReport> {
  const raw = JSON.parse(
    fs.readFileSync(compareFilePath, "utf8")
  ) as SnapshotCompareReport;

  const snapPath = options.snapshotFilePath ?? raw.snapshotFile;
  const snapshotMap = new Map<string, SnapshotTokenEntry>();
  if (snapPath && fs.existsSync(snapPath)) {
    const snap = JSON.parse(fs.readFileSync(snapPath, "utf8")) as SnapshotFile;
    for (const t of snap.tokens) {
      snapshotMap.set(t.analysis.tokenAddress, t);
    }
  }

  const elapsedHours = computeElapsedHours(raw.snapshotCreatedAt, raw.comparedAt);
  const outcomeWindow = resolveOutcomeWindow(
    elapsedHours,
    options.outcomeWindow ?? raw.outcomeWindow
  );
  const config = options.config ?? SCORING_CONFIG;

  const updatedEntries: SnapshotComparisonEntry[] = [];
  for (const entry of raw.entries) {
    const origSnap = snapshotMap.get(entry.tokenAddress);
    const origTopPoolAddr =
      entry.originalTopPoolAddress ?? origSnap?.analysis.topPool?.address ?? null;
    const origPoolCount =
      entry.originalPoolCount ?? origSnap?.analysis.numberOfPools;
    const tokenAgeDays =
      entry.tokenAgeDays ?? origSnap?.analysis.tokenAgeDays ?? null;

    let hasReplacementPool = entry.hasReplacementPool ?? false;
    let originalPoolDrained = entry.originalPoolDrained ?? false;

    const liqDown80 =
      entry.liquidityChangePercent !== null &&
      entry.liquidityChangePercent < config.outcomeRules.shortTerm.liquidityDropCollapsePercent;
    const priceDown80 =
      entry.priceChangePercent !== null &&
      entry.priceChangePercent < config.outcomeRules.shortTerm.priceDropCollapsePercent;

    if (
      !entry.hasReplacementPool &&
      liqDown80 &&
      !priceDown80 &&
      options.client &&
      entry.status === "ok"
    ) {
      try {
        const poolsRes = await options.client.getSolanaTokenPools(
          entry.tokenAddress,
          2
        );
        const poolAddrs = poolsRes.pools
          .map((p) => p.attributes?.address)
          .filter((a): a is string => Boolean(a));
        if (origTopPoolAddr && poolAddrs.some((a) => a !== origTopPoolAddr)) {
          hasReplacementPool = true;
        }
        if (origPoolCount !== undefined && poolsRes.pools.length > origPoolCount) {
          hasReplacementPool = true;
        }
        originalPoolDrained = true;
      } catch {
        // leave false if lookup fails
      }
    }

    const { outcome, collapsed, dead, failed, migrated, collapseReason } =
      entry.status === "ok"
        ? evaluateTokenOutcome({
            priceChangePercent: entry.priceChangePercent,
            liquidityChangePercent: entry.liquidityChangePercent,
            originalPoolDrained,
            hasReplacementPool,
            elapsedHours,
            outcomeWindow,
            tokenAgeDays,
            shortHorizon: entry.currentShortHorizon ?? null,
            volume24hUsd: entry.currentVolume24hUsd ?? null,
            config,
          })
        : {
            outcome: "stable" as TokenOutcome,
            collapsed: false,
            dead: false,
            failed: false,
            migrated: false,
            collapseReason: null,
          };

    updatedEntries.push({
      ...entry,
      originalPoolCount: origPoolCount,
      originalTopPoolAddress: origTopPoolAddr,
      hasReplacementPool,
      originalPoolDrained,
      tokenAgeDays,
      outcome,
      collapsed,
      dead,
      failed,
      migrated,
      collapseReason,
    });
  }

  const bucketSummary = computeBucketSummary(updatedEntries);
  const effectiveSampleSize = updatedEntries.filter((e) => e.status === "ok").length;
  const totalFailed = updatedEntries.filter((e) => e.status === "ok" && e.failed).length;
  const totalSurviving = effectiveSampleSize - totalFailed;

  return {
    snapshotFile: snapPath ?? raw.snapshotFile,
    snapshotCreatedAt: raw.snapshotCreatedAt,
    comparedAt: raw.comparedAt,
    elapsedHours,
    outcomeWindow,
    collapseRule: COLLAPSE_RULE_DESCRIPTION,
    effectiveSampleSize,
    totalFailed,
    totalSurviving,
    lowSampleWarning:
      effectiveSampleSize > 0 && (totalFailed < 20 || totalSurviving < 20),
    entries: updatedEntries,
    bucketSummary,
  };
}

function fmtPrice(p: number | null): string {
  if (p === null) return "N/A";
  if (p >= 1) return `$${p.toFixed(4)}`;
  if (p >= 0.0001) return `$${p.toFixed(6)}`;
  return `$${p.toExponential(2)}`;
}

function fmtUsd(v: number | null): string {
  if (v === null) return "N/A";
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(1)}k`;
  return `$${v.toFixed(2)}`;
}

function fmtDeltaPct(pct: number | null): string {
  if (pct === null) return "N/A";
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(2)}%`;
}

function formatGrid(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, idx) =>
    Math.max(h.length, ...rows.map((r) => r[idx].length))
  );
  const fmtRow = (cols: string[]) =>
    cols.map((c, idx) => c.padEnd(widths[idx])).join(" | ");
  const sep = widths.map((w) => "-".repeat(w)).join("-+-");
  return [fmtRow(headers), sep, ...rows.map(fmtRow)].join("\n");
}

export function formatCompareTable(report: SnapshotCompareReport): string {
  const detailHeaders = [
    "Symbol",
    "Source",
    "OrigScore",
    "NowScore",
    "OrigPrice",
    "NowPrice",
    "PriceΔ",
    "OrigLiq",
    "NowLiq",
    "LiqΔ",
    "Outcome",
  ];

  const detailRows = report.entries.map((e) => [
    e.symbol ?? e.tokenAddress.slice(0, 8),
    e.source,
    `${e.originalScore.toFixed(1)} (${e.originalRiskLevel})`,
    e.currentScore !== null ? `${e.currentScore.toFixed(1)} (${e.currentRiskLevel})` : e.status.toUpperCase(),
    fmtPrice(e.originalPriceUsd),
    fmtPrice(e.currentPriceUsd),
    fmtDeltaPct(e.priceChangePercent),
    fmtUsd(e.originalLiquidityUsd),
    fmtUsd(e.currentLiquidityUsd),
    fmtDeltaPct(e.liquidityChangePercent),
    e.collapseReason ? `${e.outcome.toUpperCase()} (${e.collapseReason})` : e.outcome,
  ]);

  const summaryHeaders = [
    "Bucket",
    "EffN",
    "Collapsed",
    "Dead",
    "Failed",
    "Migrated",
    "Stable",
    "Failed%",
  ];
  const summaryRows = report.bucketSummary.map((b) => [
    b.bucket,
    String(b.rescannedOk),
    String(b.collapsed),
    String(b.dead),
    String(b.failed),
    String(b.migrated),
    String(b.stable),
    b.failedSharePercent !== null ? `${b.failedSharePercent.toFixed(1)}%` : "N/A",
  ]);

  const elapsedText =
    report.elapsedHours !== null ? ` (elapsed ${report.elapsedHours.toFixed(2)}h, window=${report.outcomeWindow})` : "";
  const lines = [
    `Snapshot: ${report.snapshotFile} (taken ${report.snapshotCreatedAt})`,
    `Compared: ${report.comparedAt}${elapsedText}`,
    `Effective sample size: N = ${report.effectiveSampleSize} (failed=${report.totalFailed}, surviving=${report.totalSurviving})`,
    ...(report.lowSampleWarning
      ? [
          `WARNING: Low sample size (<20 failed or <20 surviving: failed=${report.totalFailed}, surviving=${report.totalSurviving}).`,
        ]
      : []),
    `Rule: ${report.collapseRule}`,
    "",
    formatGrid(detailHeaders, detailRows),
    "",
    `Outcome Summary by Original Risk Bucket (Effective N = ${report.effectiveSampleSize}):`,
    formatGrid(summaryHeaders, summaryRows),
  ];

  return lines.join("\n");
}
