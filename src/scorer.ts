import {
  classifyAgeBucket,
  lookupAgeBaseline,
  type AgeCohortBaseline,
  type BaselinesFile,
} from "./baselines.js";
import type { DeepScanResult } from "./deepScan.js";
import { SCORING_CONFIG, type Breakpoint, type ScoringConfig } from "./scoringConfig.js";
import type { SolanaMintInfo, TopHoldersInfo } from "./solanaRpc.js";
import type { TokenAnalysisOutput } from "./types.js";

export type RiskLevel = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export type MarketSignalKey = keyof ScoringConfig["weights"];

export interface SignalSubscore {
  key: MarketSignalKey;
  label: string;
  weight: number;
  effectiveWeight: number;
  subscore: number | null;
  weightedContribution: number;
  skipped: boolean;
  reason: string;
}

export interface TokenRiskScoreOutput {
  tokenAddress: string;
  symbol: string | null;
  name: string | null;
  isStablecoin: boolean;
  isEstablished: boolean;
  riskScore: number;
  riskLevel: RiskLevel;
  rawMarketScore: number;
  establishedMarketDiscountApplied: boolean;
  marketScore: number;
  controlsRawBump: number;
  trustDiscountApplied: boolean;
  controlsBump: number;
  controlFlags: string[];
  ageBaseline?: {
    ageBucket: string;
    failureRatePercent: number | null;
    failed: number;
    surviving: number;
    effectiveSampleSize: number;
    lowSampleWarning: boolean;
  } | null;
  deepScan?: DeepScanResult | null;
  signals: SignalSubscore[];
  reasons: string[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function formatUsd(amount: number): string {
  if (amount >= 1_000_000) return `$${(amount / 1_000_000).toFixed(2)}M`;
  if (amount >= 1_000) return `$${(amount / 1_000).toFixed(1)}k`;
  return `$${amount.toFixed(0)}`;
}

/**
 * Identifies verified stablecoins by known mint address or exact symbol paired with ~$1 peg price.
 */
export function isStablecoinToken(
  token: TokenAnalysisOutput,
  config: ScoringConfig = SCORING_CONFIG
): boolean {
  if (config.stablecoins.addresses.includes(token.tokenAddress)) {
    return true;
  }
  const symbol = token.symbol?.trim().toUpperCase();
  if (!symbol || !config.stablecoins.symbols.includes(symbol)) {
    return false;
  }
  if (token.priceUsd === null) {
    return false;
  }
  return (
    token.priceUsd >= config.stablecoins.minPriceUsd &&
    token.priceUsd <= config.stablecoins.maxPriceUsd
  );
}

/**
 * Established tokens have age >= 7 days (from oldest pool creation date, falling back
 * to >= 7 daily candles when creation date is absent) and total liquidity > $5M.
 */
export function isEstablishedToken(
  token: TokenAnalysisOutput,
  config: ScoringConfig = SCORING_CONFIG
): boolean {
  if (
    token.totalLiquidityUsd === null ||
    token.totalLiquidityUsd <= config.established.minLiquidityUsd
  ) {
    return false;
  }

  if (token.tokenAgeDays !== null && token.tokenAgeDays !== undefined) {
    return token.tokenAgeDays >= config.established.minAgeDays;
  }

  return (
    token.dailyCandleCount7d !== null &&
    token.dailyCandleCount7d !== undefined &&
    token.dailyCandleCount7d >= config.established.minAgeDays
  );
}

/**
 * Piecewise linear interpolation across sorted breakpoints.
 */
export function interpolateBreakpoints(value: number, breakpoints: Breakpoint[]): number {
  if (breakpoints.length === 0) return 0;
  const sorted = [...breakpoints].sort((a, b) => a.value - b.value);

  if (value <= sorted[0].value) return sorted[0].score;
  if (value >= sorted[sorted.length - 1].value) return sorted[sorted.length - 1].score;

  for (let i = 0; i < sorted.length - 1; i++) {
    const left = sorted[i];
    const right = sorted[i + 1];
    if (value >= left.value && value <= right.value) {
      if (right.value === left.value) return right.score;
      const t = (value - left.value) / (right.value - left.value);
      return left.score + t * (right.score - left.score);
    }
  }

  return sorted[sorted.length - 1].score;
}

function classifyRiskLevel(score: number, config: ScoringConfig): RiskLevel {
  if (score >= config.riskLevels.criticalMin) return "CRITICAL";
  if (score >= config.riskLevels.highMin) return "HIGH";
  if (score >= config.riskLevels.moderateMin) return "MODERATE";
  return "LOW";
}

function scoreLiquidityDepth(
  token: TokenAnalysisOutput,
  config: ScoringConfig
): { subscore: number; reason: string } {
  const liq = token.totalLiquidityUsd;
  if (liq === null) {
    return {
      subscore: config.liquidityDepth.missingScore,
      reason: "Total liquidity is unavailable.",
    };
  }
  const subscore = round(clamp(interpolateBreakpoints(liq, config.liquidityDepth.breakpoints), 0, 100), 1);
  if (liq < 10_000) {
    return { subscore, reason: `Very thin total liquidity (${formatUsd(liq)}).` };
  }
  if (liq < 50_000) {
    return { subscore, reason: `Shallow total liquidity (${formatUsd(liq)}, under $50k).` };
  }
  if (liq < 150_000) {
    return { subscore, reason: `Moderate total liquidity (${formatUsd(liq)}).` };
  }
  return { subscore, reason: `Healthy total liquidity (${formatUsd(liq)}).` };
}

function scoreLiquidityToFdv(
  token: TokenAnalysisOutput,
  config: ScoringConfig
): { subscore: number; reason: string } {
  const liq = token.totalLiquidityUsd;
  const fdv = token.fdvUsd;
  if (liq === null || fdv === null || fdv <= 0) {
    return {
      subscore: config.liquidityToFdv.missingScore,
      reason: "Liquidity-to-FDV ratio cannot be computed (missing liquidity or FDV).",
    };
  }

  const ratio = liq / fdv;
  const pct = (ratio * 100).toFixed(2);
  const subscore = round(clamp(interpolateBreakpoints(ratio, config.liquidityToFdv.breakpoints), 0, 100), 1);

  if (ratio < 0.01) {
    return {
      subscore,
      reason: `Liquidity is a tiny fraction of FDV (${pct}% of ${formatUsd(fdv)} FDV).`,
    };
  }
  if (ratio < 0.05) {
    return {
      subscore,
      reason: `Low liquidity relative to FDV (${pct}% of ${formatUsd(fdv)} FDV).`,
    };
  }
  return {
    subscore,
    reason: `Adequate liquidity relative to FDV (${pct}%).`,
  };
}

function scoreVolumeToLiquidity(
  token: TokenAnalysisOutput,
  config: ScoringConfig
): { subscore: number; reason: string } {
  const vol = token.volume24hUsd;
  const liq = token.totalLiquidityUsd;
  if (vol === null || liq === null || liq <= 0) {
    return {
      subscore: config.volumeToLiquidity24h.missingScore,
      reason: "24h volume-to-liquidity ratio is unavailable (missing 24h volume or zero liquidity).",
    };
  }

  const ratio = vol / liq;
  const baseScore = interpolateBreakpoints(ratio, config.volumeToLiquidity24h.breakpoints);
  const liqMultiplier = interpolateBreakpoints(
    liq,
    config.volumeToLiquidity24h.liquidityMultiplierBreakpoints
  );
  const subscore = round(clamp(baseScore * liqMultiplier, 0, 100), 1);
  const liqText = formatUsd(liq);

  if (ratio < config.volumeToLiquidity24h.lowActivityThreshold) {
    return {
      subscore,
      reason: `Low 24h volume vs liquidity (${ratio.toFixed(2)}x turnover on ${liqText} liquidity; ${liqMultiplier.toFixed(2)}x thinness factor).`,
    };
  }
  if (ratio > config.volumeToLiquidity24h.highActivityThreshold) {
    return {
      subscore,
      reason: `Extreme 24h volume vs liquidity (${ratio.toFixed(2)}x turnover on ${liqText} liquidity; ${liqMultiplier.toFixed(2)}x thinness factor).`,
    };
  }
  return {
    subscore,
    reason: `Balanced 24h volume vs liquidity (${ratio.toFixed(2)}x turnover on ${liqText} liquidity).`,
  };
}

function scorePoolConcentration(
  token: TokenAnalysisOutput,
  config: ScoringConfig
): { subscore: number; reason: string } {
  const share = token.topPoolLiquidityShare;
  if (token.numberOfPools === 0 || share === null) {
    return {
      subscore: config.poolConcentration.missingScore,
      reason: "No active liquidity pools or unknown pool distribution.",
    };
  }

  const subscore = round(clamp(interpolateBreakpoints(share, config.poolConcentration.breakpoints), 0, 100), 1);
  const pct = (share * 100).toFixed(1);
  const poolSuffix = token.poolsTruncated ? `${token.numberOfPools}+ pools` : `${token.numberOfPools} pool(s)`;

  if (share >= 0.95) {
    return {
      subscore,
      reason: `Top pool holds ${pct}% of liquidity across ${poolSuffix} (single-pool concentration).`,
    };
  }
  if (share >= 0.7) {
    return {
      subscore,
      reason: `Top pool holds ${pct}% of liquidity across ${poolSuffix} (concentrated).`,
    };
  }
  return {
    subscore,
    reason: `Liquidity is distributed (${pct}% in top pool across ${poolSuffix}).`,
  };
}

function scoreVolatility(
  token: TokenAnalysisOutput,
  config: ScoringConfig
): { subscore: number; reason: string } {
  const range = token.largestIntradayRange7d;
  if (range === null) {
    return {
      subscore: config.volatility.missingScore,
      reason: "7-day intraday price range is unavailable.",
    };
  }

  const baseRangeScore = interpolateBreakpoints(
    range.rangePercent,
    config.volatility.rangeBreakpoints
  );
  const liqMultiplier =
    token.totalLiquidityUsd !== null
      ? interpolateBreakpoints(
          token.totalLiquidityUsd,
          config.volatility.liquidityMultiplierBreakpoints
        )
      : config.volatility.fallbackLiquidityMultiplier;

  const subscore = round(clamp(baseRangeScore * liqMultiplier, 0, 100), 1);
  const liqText =
    token.totalLiquidityUsd !== null
      ? formatUsd(token.totalLiquidityUsd)
      : "unknown";

  if (subscore >= 70) {
    return {
      subscore,
      reason: `High 7d intraday range (${range.rangePercent.toFixed(1)}% on ${range.date}) on ${liqText} liquidity.`,
    };
  }
  if (subscore >= 35) {
    return {
      subscore,
      reason: `Elevated 7d intraday range (${range.rangePercent.toFixed(1)}% on ${range.date}) with ${liqText} liquidity.`,
    };
  }
  return {
    subscore,
    reason: `Contained 7d intraday range (${range.rangePercent.toFixed(1)}% on ${range.date}).`,
  };
}

function scoreTokenAge(
  token: TokenAnalysisOutput,
  config: ScoringConfig
): { subscore: number; reason: string } {
  if (token.tokenAgeDays !== null && token.tokenAgeDays !== undefined) {
    const days = token.tokenAgeDays;
    const subscore = round(
      clamp(interpolateBreakpoints(days, config.tokenAge.ageDaysBreakpoints), 0, 100),
      1
    );
    if (days < config.established.minAgeDays) {
      return {
        subscore,
        reason: `Oldest pool is ${days.toFixed(1)} days old (under 7 days; created ${token.oldestPoolCreatedAt?.slice(0, 10) ?? "recently"}).`,
      };
    }
    return {
      subscore,
      reason: `Oldest pool is ${days.toFixed(1)} days old (created ${token.oldestPoolCreatedAt?.slice(0, 10) ?? "N/A"}).`,
    };
  }

  const candles = token.dailyCandleCount7d;
  if (candles !== undefined && candles !== null) {
    const subscore = round(
      clamp(interpolateBreakpoints(candles, config.tokenAge.candleFallbackBreakpoints), 0, 100),
      1
    );
    return {
      subscore,
      reason: `Pool creation date unavailable; ${candles} daily candle(s) in last 7 days.`,
    };
  }

  return {
    subscore: config.tokenAge.missingScore,
    reason: "Token age unavailable (missing pool creation timestamp and OHLCV history).",
  };
}

function scoreShortHorizonActivity(
  token: TokenAnalysisOutput,
  config: ScoringConfig
): { subscore: number; reason: string } {
  const sh = token.shortHorizon;
  if (!sh) {
    return {
      subscore: config.shortHorizonActivity.missingScore,
      reason: "Short-horizon (m5/h1) pool activity data is unavailable.",
    };
  }

  const cfg = config.shortHorizonActivity;
  const h1Move = sh.priceChangeH1Pct !== null ? Math.abs(sh.priceChangeH1Pct) : 0;
  const m5Move = sh.priceChangeM5Pct !== null ? Math.abs(sh.priceChangeM5Pct) : 0;

  const h1MoveScore = interpolateBreakpoints(h1Move, cfg.h1PriceMoveBreakpoints);
  const m5MoveScore = interpolateBreakpoints(m5Move, cfg.m5PriceMoveBreakpoints);
  let score = Math.max(h1MoveScore, m5MoveScore);
  const notes: string[] = [];

  if (h1Move >= 15 || m5Move >= 10) {
    notes.push(`sharp m5/h1 move (${sh.priceChangeM5Pct ?? 0}% / ${sh.priceChangeH1Pct ?? 0}%)`);
  }

  const h1Traders = sh.txnsH1.uniqueTraders;
  if (
    sh.volumeH1Usd !== null &&
    sh.volumeH1Usd >= cfg.highVolumeH1UsdThreshold &&
    h1Traders !== null &&
    h1Traders <= cfg.lowUniqueTradersThreshold
  ) {
    score += cfg.lowTraderChurnPenalty;
    notes.push(`${formatUsd(sh.volumeH1Usd)} h1 vol across only ${h1Traders} unique trader(s)`);
  }

  const buysH1 = sh.txnsH1.buys ?? 0;
  const sellsH1 = sh.txnsH1.sells ?? 0;
  const totalTxnsH1 = buysH1 + sellsH1;
  if (totalTxnsH1 >= cfg.imbalanceMinTxns) {
    const dominantShare = Math.max(buysH1, sellsH1) / totalTxnsH1;
    if (dominantShare >= cfg.oneSidedImbalanceRatio) {
      score += cfg.imbalancePenalty;
      const side = sellsH1 > buysH1 ? "sell" : "buy";
      notes.push(`one-sided h1 ${side} flow (${buysH1}B/${sellsH1}S, ${sh.txnsH1.buyers ?? 0}B/${sh.txnsH1.sellers ?? 0}S traders)`);
    }
  }

  const subscore = round(clamp(score, 0, 100), 1);
  if (notes.length === 0) {
    return {
      subscore,
      reason: `Normal m5/h1 flow (m5: ${sh.priceChangeM5Pct ?? "N/A"}%, h1: ${sh.priceChangeH1Pct ?? "N/A"}%, ${h1Traders ?? "N/A"} h1 traders, ${sh.volumeH1Usd !== null ? formatUsd(sh.volumeH1Usd) : "N/A"} h1 vol).`,
    };
  }

  return {
    subscore,
    reason: `Short-horizon risk signals: ${notes.join("; ")}.`,
  };
}

function scoreTopHolderConcentration(
  topHolders: TopHoldersInfo | null | undefined,
  config: ScoringConfig
): { skipped: boolean; subscore: number | null; reason: string } {
  const cfg = config.topHolderConcentration;
  if (!topHolders || topHolders.top10Share === null || topHolders.top1Share === null) {
    if (cfg.skipWhenMissing) {
      return {
        skipped: true,
        subscore: null,
        reason: "Top-holder concentration unavailable (RPC rate-limited or not fetched; signal skipped).",
      };
    }
    return {
      skipped: false,
      subscore: cfg.missingScore,
      reason: "Top-holder concentration unavailable.",
    };
  }

  const top10Score = interpolateBreakpoints(topHolders.top10Share, cfg.top10ShareBreakpoints);
  const top1Score = interpolateBreakpoints(topHolders.top1Share, cfg.top1ShareBreakpoints);
  const subscore = round(
    clamp(
      top10Score * cfg.top10WeightInSignal + top1Score * cfg.top1WeightInSignal,
      0,
      100
    ),
    1
  );

  return {
    skipped: false,
    subscore,
    reason: `Non-LP top 1 holds ${topHolders.top1SharePercent}% & top 10 hold ${topHolders.top10SharePercent}% (excluded ${topHolders.excludedLpOrCurveAccounts} LP/curve account(s)).`,
  };
}

function getTransferFeeBps(state?: Record<string, unknown>): number {
  if (!state || typeof state !== "object") return 0;
  const newer = state.newerTransferFee as { transferFeeBasisPoints?: unknown } | undefined;
  const older = state.olderTransferFee as { transferFeeBasisPoints?: unknown } | undefined;
  const newerBps = typeof newer?.transferFeeBasisPoints === "number" ? newer.transferFeeBasisPoints : 0;
  const olderBps = typeof older?.transferFeeBasisPoints === "number" ? older.transferFeeBasisPoints : 0;
  return Math.max(newerBps, olderBps);
}

function evaluateOnChainControls(
  mint: SolanaMintInfo | null | undefined,
  deepScan: DeepScanResult | null | undefined,
  established: boolean,
  config: ScoringConfig
): {
  rawBump: number;
  trustDiscountApplied: boolean;
  bump: number;
  flags: string[];
  reason: string;
} {
  const cfg = config.onChainControls;
  if (!mint && !deepScan) {
    return {
      rawBump: cfg.missingBump,
      trustDiscountApplied: false,
      bump: cfg.missingBump,
      flags: [],
      reason: "On-chain mint controls unavailable (RPC data not provided; +0 bump).",
    };
  }

  let penalty = 0;
  const flags: string[] = [];

  if (mint) {
    if (mint.mintAuthority !== null) {
      penalty += cfg.mintAuthorityPenalty;
      flags.push("active mint authority");
    }

    if (mint.freezeAuthority !== null) {
      penalty += cfg.freezeAuthorityPenalty;
      flags.push("active freeze authority");
    }

    for (const ext of mint.extensions) {
      if (ext.extension === "transferFeeConfig") {
        const bps = getTransferFeeBps(ext.state);
        if (bps > 0) {
          penalty += cfg.transferFeeNonZeroPenalty;
          flags.push(`Token-2022 transferFeeConfig (${bps} bps)`);
        } else {
          penalty += cfg.transferFeeZeroPenalty;
          flags.push("Token-2022 transferFeeConfig (0 bps)");
        }
        continue;
      }

      const extPenalty = cfg.extensionPenalties[ext.extension];
      if (extPenalty && extPenalty > 0) {
        penalty += extPenalty;
        flags.push(`Token-2022 ${ext.extension}`);
      }
    }
  }

  if (deepScan) {
    if (deepScan.status === "unverified") {
      penalty += cfg.unverifiedTransferHookPenalty;
    }
    for (const finding of deepScan.findings) {
      penalty += cfg.epicSeverityPenalties[finding.severity] ?? 0;
    }
    for (const deepFlag of deepScan.controlFlags) {
      if (!flags.includes(deepFlag)) {
        flags.push(deepFlag);
      }
    }
  }

  const rawBump = round(clamp(penalty, 0, cfg.maxBump), 2);
  const qualifiesForDiscount = rawBump > 0 && established;

  const bump = qualifiesForDiscount
    ? round(rawBump * (1 - config.established.controlsDiscountRate), 2)
    : rawBump;

  const programLabel = mint?.program ?? "deep-scan";
  if (flags.length === 0) {
    return {
      rawBump: 0,
      trustDiscountApplied: false,
      bump: 0,
      flags: [],
      reason: `No active mint/freeze authorities or risky Token-2022 extensions (${programLabel}; +0 bump).`,
    };
  }

  const discountNote = qualifiesForDiscount
    ? ` — 75% trust discount applied (established: >$5M liq & age >= 7d): +${rawBump} -> +${bump}`
    : "";

  return {
    rawBump,
    trustDiscountApplied: qualifiesForDiscount,
    bump,
    flags,
    reason: `Controls (${programLabel}): ${flags.join(", ")} (+${bump} bump${discountNote}).`,
  };
}

export interface ScoreAdditionalInputs {
  mint?: SolanaMintInfo | null;
  topHolders?: TopHoldersInfo | null;
  deepScan?: DeepScanResult | null;
  baselines?: BaselinesFile | null;
  config?: ScoringConfig;
}

/**
 * Scores a Solana token analysis output on a 0-100 risk scale.
 * Market signals sum to 100% (skipping volume/liquidity for stablecoins and missing
 * top-holder data when configured), established tokens (age >= 7d & >$5M liquidity)
 * receive both a market discount and a 75% trust discount on the additive +30 controls bump.
 */
export function scoreTokenAnalysis(
  token: TokenAnalysisOutput,
  mintOrInputs?: SolanaMintInfo | null | ScoreAdditionalInputs,
  maybeConfig?: ScoringConfig
): TokenRiskScoreOutput {
  let mint: SolanaMintInfo | null | undefined;
  let topHolders: TopHoldersInfo | null | undefined;
  let deepScan: DeepScanResult | null | undefined;
  let baselines: BaselinesFile | null | undefined;
  let config: ScoringConfig = maybeConfig ?? SCORING_CONFIG;

  if (
    mintOrInputs &&
    typeof mintOrInputs === "object" &&
    ("mint" in mintOrInputs ||
      "topHolders" in mintOrInputs ||
      "deepScan" in mintOrInputs ||
      "baselines" in mintOrInputs ||
      "config" in mintOrInputs)
  ) {
    mint = mintOrInputs.mint;
    topHolders = mintOrInputs.topHolders;
    deepScan = mintOrInputs.deepScan;
    baselines = mintOrInputs.baselines;
    config = mintOrInputs.config ?? config;
  } else {
    mint = mintOrInputs as SolanaMintInfo | null | undefined;
  }

  const weightSum = Object.values(config.weights).reduce((acc, w) => acc + w, 0);
  if (Math.abs(weightSum - 1) > 1e-6) {
    throw new Error(`Market scoring weights must sum to 1.0 (got ${weightSum})`);
  }

  const stablecoin = isStablecoinToken(token, config);
  const established = isEstablishedToken(token, config);

  const holderEval = scoreTopHolderConcentration(topHolders, config);

  const definitions: Array<{
    key: MarketSignalKey;
    label: string;
    skip: boolean;
    evaluate: () => { subscore: number | null; reason: string };
  }> = [
    { key: "liquidityDepth", label: "Liquidity depth", skip: false, evaluate: () => scoreLiquidityDepth(token, config) },
    { key: "liquidityToFdv", label: "Liquidity vs FDV", skip: false, evaluate: () => scoreLiquidityToFdv(token, config) },
    {
      key: "volumeToLiquidity24h",
      label: "Volume/liquidity (24h)",
      skip: stablecoin,
      evaluate: () => scoreVolumeToLiquidity(token, config),
    },
    { key: "poolConcentration", label: "Pool concentration", skip: false, evaluate: () => scorePoolConcentration(token, config) },
    { key: "volatility", label: "Volatility", skip: false, evaluate: () => scoreVolatility(token, config) },
    { key: "tokenAge", label: "Token age", skip: false, evaluate: () => scoreTokenAge(token, config) },
    { key: "shortHorizonActivity", label: "Short-horizon (m5/h1)", skip: false, evaluate: () => scoreShortHorizonActivity(token, config) },
    {
      key: "topHolderConcentration",
      label: "Top-holder concentration",
      skip: holderEval.skipped,
      evaluate: () => ({ subscore: holderEval.subscore, reason: holderEval.reason }),
    },
  ];

  const activeWeightSum = definitions
    .filter((d) => !d.skip)
    .reduce((sum, d) => sum + config.weights[d.key], 0);

  const signals: SignalSubscore[] = definitions.map(({ key, label, skip, evaluate }) => {
    const baseWeight = config.weights[key];
    if (skip) {
      const { reason } = evaluate();
      return {
        key,
        label,
        weight: baseWeight,
        effectiveWeight: 0,
        subscore: null,
        weightedContribution: 0,
        skipped: true,
        reason: key === "volumeToLiquidity24h" ? "Skipped for stablecoin." : reason,
      };
    }

    const effectiveWeight = activeWeightSum > 0 ? baseWeight / activeWeightSum : 0;
    const { subscore, reason } = evaluate();
    return {
      key,
      label,
      weight: baseWeight,
      effectiveWeight: round(effectiveWeight, 4),
      subscore,
      weightedContribution: round((subscore ?? 0) * effectiveWeight, 2),
      skipped: false,
      reason,
    };
  });

  const rawMarketScore = round(
    clamp(
      signals.reduce((sum, s) => sum + (s.subscore ?? 0) * s.effectiveWeight, 0),
      0,
      100
    ),
    1
  );

  const establishedMarketDiscountApplied = established && rawMarketScore > 0;
  const marketScore = established
    ? round(rawMarketScore * (1 - config.established.marketDiscountRate), 1)
    : rawMarketScore;

  const controls = evaluateOnChainControls(mint, deepScan, established, config);
  const riskScore = round(clamp(marketScore + controls.bump, 0, 100), 1);

  const matchedBaseline: AgeCohortBaseline | null = lookupAgeBaseline(baselines, {
    tokenAgeDays: token.tokenAgeDays,
    dailyCandleCount7d: token.dailyCandleCount7d,
  });
  const ageBucket = classifyAgeBucket({
    tokenAgeDays: token.tokenAgeDays,
    dailyCandleCount7d: token.dailyCandleCount7d,
  });
  const ageBaseline = matchedBaseline
    ? {
        ageBucket: matchedBaseline.ageBucket,
        failureRatePercent: matchedBaseline.failureRatePercent,
        failed: matchedBaseline.failed,
        surviving: matchedBaseline.surviving,
        effectiveSampleSize: matchedBaseline.effectiveSampleSize,
        lowSampleWarning: matchedBaseline.lowSampleWarning,
      }
    : ageBucket
      ? {
          ageBucket,
          failureRatePercent: null,
          failed: 0,
          surviving: 0,
          effectiveSampleSize: 0,
          lowSampleWarning: false,
        }
      : null;

  const reasons = [
    ...signals.map((s) => `${s.label}: ${s.reason}`),
    ...(established
      ? [
          `Established token discount: age >= ${config.established.minAgeDays}d and liquidity > ${formatUsd(config.established.minLiquidityUsd)} (market ${rawMarketScore} -> ${marketScore}).`,
        ]
      : []),
    ...(ageBaseline && ageBaseline.failureRatePercent !== null
      ? [
          `Age cohort baseline (${ageBaseline.ageBucket}): ${ageBaseline.failureRatePercent}% failure rate (n=${ageBaseline.effectiveSampleSize}${ageBaseline.lowSampleWarning ? "; low sample <20" : ""}).`,
        ]
      : []),
    `On-chain controls: ${controls.reason}`,
  ];

  return {
    tokenAddress: token.tokenAddress,
    symbol: token.symbol,
    name: token.name,
    isStablecoin: stablecoin,
    isEstablished: established,
    riskScore,
    riskLevel: classifyRiskLevel(riskScore, config),
    rawMarketScore,
    establishedMarketDiscountApplied,
    marketScore,
    controlsRawBump: controls.rawBump,
    trustDiscountApplied: controls.trustDiscountApplied,
    controlsBump: controls.bump,
    controlFlags: controls.flags,
    ...(ageBaseline !== null ? { ageBaseline } : {}),
    ...(deepScan !== undefined ? { deepScan } : {}),
    signals,
    reasons,
  };
}

/**
 * Formats multiple scored tokens into a descending-risk ranked ASCII table.
 */
export function formatRankedScoreTable(scores: TokenRiskScoreOutput[]): string {
  const sorted = [...scores].sort((a, b) => b.riskScore - a.riskScore);

  const headers = [
    "Rank",
    "Symbol",
    "Address",
    "Market",
    "CtrlBump",
    "Score",
    "Level",
    "BaseRate",
    "Control Flags",
    "Primary Risk Drivers",
  ];
  const rows = sorted.map((item, idx) => {
    const topDrivers = [...item.signals]
      .filter((s) => !s.skipped && s.subscore !== null)
      .sort((a, b) => b.weightedContribution - a.weightedContribution)
      .slice(0, 2)
      .map((s) => `${s.label} (${s.subscore})`)
      .join(", ");
    const shortAddr =
      item.tokenAddress.length > 14
        ? `${item.tokenAddress.slice(0, 6)}...${item.tokenAddress.slice(-4)}`
        : item.tokenAddress;

    const flagsText = item.controlFlags.length > 0 ? item.controlFlags.join(", ") : "none";
    const baseRateText =
      item.ageBaseline && item.ageBaseline.failureRatePercent !== null
        ? `${item.ageBaseline.failureRatePercent.toFixed(1)}% (${item.ageBaseline.ageBucket}, n=${item.ageBaseline.effectiveSampleSize})`
        : item.ageBaseline
          ? `N/A (${item.ageBaseline.ageBucket})`
          : "N/A";

    return [
      String(idx + 1),
      item.symbol ?? "N/A",
      shortAddr,
      item.marketScore.toFixed(1),
      `+${item.controlsBump.toFixed(1)}`,
      item.riskScore.toFixed(1),
      item.riskLevel,
      baseRateText,
      flagsText,
      topDrivers,
    ];
  });

  const widths = headers.map((header, colIdx) =>
    Math.max(header.length, ...rows.map((row) => row[colIdx].length))
  );

  const formatRow = (cols: string[]) =>
    cols.map((col, idx) => col.padEnd(widths[idx])).join(" | ");
  const separator = widths.map((w) => "-".repeat(w)).join("-+-");

  return [
    `Effective sample size: N = ${scores.length}`,
    formatRow(headers),
    separator,
    ...rows.map(formatRow),
  ].join("\n");
}
