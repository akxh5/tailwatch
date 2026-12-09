import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatRankedScoreTable,
  interpolateBreakpoints,
  isEstablishedToken,
  isStablecoinToken,
  scoreTokenAnalysis,
} from "../src/scorer.js";
import { SCORING_CONFIG } from "../src/scoringConfig.js";
import {
  SPL_TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  type SolanaMintInfo,
  type TopHoldersInfo,
} from "../src/solanaRpc.js";
import type { TokenAnalysisOutput } from "../src/types.js";

function makeBaseToken(overrides: Partial<TokenAnalysisOutput> = {}): TokenAnalysisOutput {
  return {
    tokenAddress: "TestToken11111111111111111111111111111111111",
    symbol: "TEST",
    name: "Test Token",
    priceUsd: 1.0,
    fdvUsd: 2_000_000,
    totalLiquidityUsd: 600_000,
    volume24hUsd: 300_000,
    numberOfPools: 10,
    poolsTruncated: false,
    oldestPoolCreatedAt: "2026-10-01T00:00:00.000Z",
    tokenAgeDays: 66,
    topPool: {
      address: "TopPool11111111111111111111111111111111111",
      name: "TEST / USDC",
      liquidityUsd: 200_000,
    },
    topPoolLiquidityShare: 0.333333,
    topPoolLiquiditySharePercent: 33.33,
    largestSingleDayPriceMove7d: {
      date: "2026-12-05",
      timestamp: 1796428800,
      percentChange: 4.5,
      absPercentChange: 4.5,
      open: 1.0,
      close: 1.045,
    },
    largestIntradayRange7d: {
      date: "2026-12-05",
      timestamp: 1796428800,
      rangeRatio: 0.08,
      rangePercent: 8.0,
      high: 1.08,
      low: 1.0,
    },
    dailyCandleCount7d: 7,
    shortHorizon: {
      priceChangeM5Pct: 0.2,
      priceChangeH1Pct: 1.1,
      volumeH1Usd: 25_000,
      txnsM5: { buys: 5, sells: 4, buyers: 4, sellers: 4, uniqueTraders: 7 },
      txnsH1: { buys: 40, sells: 38, buyers: 25, sellers: 22, uniqueTraders: 41 },
    },
    ...overrides,
  };
}

function makeCleanMint(overrides: Partial<SolanaMintInfo> = {}): SolanaMintInfo {
  return {
    mintAddress: "TestToken11111111111111111111111111111111111",
    program: "spl-token",
    programId: SPL_TOKEN_PROGRAM_ID,
    mintAuthority: null,
    freezeAuthority: null,
    decimals: 6,
    supply: "1000000000",
    isInitialized: true,
    extensions: [],
    ...overrides,
  };
}

function makeHolders(overrides: Partial<TopHoldersInfo> = {}): TopHoldersInfo {
  return {
    mintAddress: "TestToken11111111111111111111111111111111111",
    totalSupplyRaw: "1000000000",
    top1Share: 0.02,
    top1SharePercent: 2,
    top10Share: 0.08,
    top10SharePercent: 8,
    analyzedNonLpAccounts: 15,
    excludedLpOrCurveAccounts: 5,
    holders: [],
    ...overrides,
  };
}

describe("interpolateBreakpoints", () => {
  it("interpolates linearly and clamps outside endpoints", () => {
    const bps = [
      { value: 0, score: 100 },
      { value: 100, score: 0 },
    ];
    assert.equal(interpolateBreakpoints(-10, bps), 100);
    assert.equal(interpolateBreakpoints(25, bps), 75);
    assert.equal(interpolateBreakpoints(150, bps), 0);
  });
});

describe("scoreTokenAnalysis (established discount, thinness scaling, shortHorizon, topHolders)", () => {
  it("gives 0 marketScore and +0 controlsBump when clean", () => {
    const result = scoreTokenAnalysis(makeBaseToken(), {
      mint: makeCleanMint(),
      topHolders: makeHolders(),
    });

    assert.equal(result.marketScore, 0);
    assert.equal(result.controlsBump, 0);
    assert.equal(result.riskScore, 0);
    assert.equal(result.riskLevel, "LOW");
    assert.deepEqual(result.controlFlags, []);
    assert.equal(result.isEstablished, false);
    assert.equal(result.signals.length, 8);
  });

  it("adds up to +30 controls bump onto marketScore capped at 100 and emits controlFlags", () => {
    const token = makeBaseToken({ totalLiquidityUsd: 1_000_000, volume24hUsd: 500_000 });
    const mint = makeCleanMint({
      program: "token-2022",
      programId: TOKEN_2022_PROGRAM_ID,
      mintAuthority: "MintAuth111",
      freezeAuthority: "FreezeAuth111",
      extensions: [
        { extension: "permanentDelegate", state: { delegate: "Del111" } },
        { extension: "metadataPointer", state: {} },
      ],
    });

    const result = scoreTokenAnalysis(token, { mint, topHolders: makeHolders() });
    assert.equal(result.marketScore, 0);
    assert.equal(result.controlsRawBump, 30);
    assert.equal(result.trustDiscountApplied, false);
    assert.equal(result.controlsBump, 30);
    assert.equal(result.riskScore, 30);
    assert.deepEqual(result.controlFlags, [
      "active mint authority",
      "active freeze authority",
      "Token-2022 permanentDelegate",
    ]);

    const highMarket = makeBaseToken({
      totalLiquidityUsd: 1_000,
      fdvUsd: 1_000_000,
      volume24hUsd: 80_000,
      numberOfPools: 1,
      topPoolLiquidityShare: 1,
      tokenAgeDays: 0.2,
      dailyCandleCount7d: 1,
      largestIntradayRange7d: {
        date: "2026-12-06",
        timestamp: 1796515200,
        rangeRatio: 3.5,
        rangePercent: 350,
        high: 0.0045,
        low: 0.001,
      },
    });
    const capped = scoreTokenAnalysis(highMarket, {
      mint,
      topHolders: makeHolders({ top1Share: 0.4, top1SharePercent: 40, top10Share: 0.85, top10SharePercent: 85 }),
    });
    assert.equal(capped.riskScore, 100);
  });

  it("applies both 75% controls trust discount and established market discount when age >= 7d & liquidity > $5M", () => {
    const establishedToken = makeBaseToken({
      totalLiquidityUsd: 6_000_000,
      fdvUsd: 200_000_000, // 3% liq/FDV -> ~62.5 subscore
      volume24hUsd: 3_000_000,
      tokenAgeDays: 14,
      dailyCandleCount7d: 6, // even if top pool only has 6 candles, oldest pool is 14d!
    });
    const mint = makeCleanMint({
      mintAuthority: "MintAuth111",
      freezeAuthority: "FreezeAuth111",
    });

    assert.equal(isEstablishedToken(establishedToken), true);
    const discounted = scoreTokenAnalysis(establishedToken, {
      mint,
      topHolders: makeHolders(),
    });
    assert.equal(discounted.isEstablished, true);
    assert.equal(discounted.controlsRawBump, 24);
    assert.equal(discounted.trustDiscountApplied, true);
    assert.equal(discounted.controlsBump, 6);
    assert.equal(discounted.establishedMarketDiscountApplied, true);
    assert.ok(discounted.marketScore < discounted.rawMarketScore);

    // Not established if age < 7 days
    const youngDeep = { ...establishedToken, tokenAgeDays: 5 };
    assert.equal(isEstablishedToken(youngDeep), false);
    const youngScored = scoreTokenAnalysis(youngDeep, { mint, topHolders: makeHolders() });
    assert.equal(youngScored.trustDiscountApplied, false);
    assert.equal(youngScored.controlsBump, 24);
  });

  it("scales volume/liquidity penalty by liquidity thinness", () => {
    const thinDead = makeBaseToken({
      totalLiquidityUsd: 5_000,
      volume24hUsd: 25, // 0.005x turnover on $5k
    });
    const deepDead = makeBaseToken({
      totalLiquidityUsd: 10_000_000,
      volume24hUsd: 50_000, // same 0.005x turnover on $10M
    });

    const thinScore = scoreTokenAnalysis(thinDead, { mint: makeCleanMint() })
      .signals.find((s) => s.key === "volumeToLiquidity24h")!.subscore!;
    const deepScore = scoreTokenAnalysis(deepDead, { mint: makeCleanMint() })
      .signals.find((s) => s.key === "volumeToLiquidity24h")!.subscore!;

    assert.ok(thinScore > deepScore, `Expected thinScore (${thinScore}) > deepScore (${deepScore})`);
    assert.equal(thinScore, 100);
    assert.equal(deepScore, 40.5);
  });

  it("scores short-horizon spikes/wash flow and non-LP top-holder concentration", () => {
    const riskyShort = makeBaseToken({
      shortHorizon: {
        priceChangeM5Pct: 30,
        priceChangeH1Pct: 60,
        volumeH1Usd: 50_000,
        txnsM5: { buys: 20, sells: 1, buyers: 2, sellers: 1, uniqueTraders: 3 },
        txnsH1: { buys: 30, sells: 2, buyers: 2, sellers: 1, uniqueTraders: 3 },
      },
    });
    const concentratedHolders = makeHolders({
      top1Share: 0.3,
      top1SharePercent: 30,
      top10Share: 0.75,
      top10SharePercent: 75,
      excludedLpOrCurveAccounts: 2,
    });

    const scored = scoreTokenAnalysis(riskyShort, {
      mint: makeCleanMint(),
      topHolders: concentratedHolders,
    });

    const shSig = scored.signals.find((s) => s.key === "shortHorizonActivity");
    const holdSig = scored.signals.find((s) => s.key === "topHolderConcentration");
    assert.equal(shSig?.subscore, 100);
    assert.ok(holdSig && holdSig.subscore! >= 90);
    assert.ok(holdSig?.reason.includes("excluded 2 LP/curve account(s)"));
  });

  it("skips volume/liquidity scoring for verified stablecoins and renormalizes weights", () => {
    const usdc = makeBaseToken({
      tokenAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      symbol: "USDC",
      priceUsd: 1.0,
      totalLiquidityUsd: 50_000_000,
      fdvUsd: 200_000_000,
      volume24hUsd: 100,
      tokenAgeDays: 500,
      dailyCandleCount7d: 7,
    });

    assert.equal(isStablecoinToken(usdc), true);
    const scored = scoreTokenAnalysis(usdc, { mint: makeCleanMint(), topHolders: makeHolders() });
    const volSignal = scored.signals.find((s) => s.key === "volumeToLiquidity24h");
    assert.equal(volSignal?.skipped, true);
    assert.equal(volSignal?.subscore, null);
    assert.equal(volSignal?.effectiveWeight, 0);
    assert.equal(scored.isStablecoin, true);
    assert.equal(scored.marketScore, 0);

    const fakeStable = makeBaseToken({
      tokenAddress: "FakeMint11111111111111111111111111111111111",
      symbol: "USDC",
      priceUsd: 0.0001,
    });
    assert.equal(isStablecoinToken(fakeStable), false);
  });

  it("rejects weights not summing to 1.0", () => {
    assert.throws(() =>
      scoreTokenAnalysis(makeBaseToken(), {
        mint: makeCleanMint(),
        config: {
          ...SCORING_CONFIG,
          weights: { ...SCORING_CONFIG.weights, liquidityDepth: 0.9 },
        },
      })
    );
  });

  it("formats a descending ranked table with Control Flags", () => {
    const low = scoreTokenAnalysis(makeBaseToken({ symbol: "SAFE" }), {
      mint: makeCleanMint(),
      topHolders: makeHolders(),
    });
    const high = scoreTokenAnalysis(
      makeBaseToken({
        symbol: "RISKY",
        totalLiquidityUsd: 2_000,
        numberOfPools: 1,
        topPoolLiquidityShare: 1,
        tokenAgeDays: 0.5,
      }),
      {
        mint: makeCleanMint({ mintAuthority: "MintAuth", freezeAuthority: "FreezeAuth" }),
      }
    );

    const table = formatRankedScoreTable([low, high]);
    const lines = table.split("\n");
    assert.ok(lines[0].includes("Effective sample size: N = 2"));
    assert.ok(lines[1].includes("CtrlBump"));
    assert.ok(lines[1].includes("BaseRate"));
    assert.ok(lines[1].includes("Control Flags"));
    assert.ok(lines[3].includes("RISKY"));
    assert.ok(lines[4].includes("SAFE"));
  });

  it("includes scoringVersion, compact K/M/B/% formatting in reasons, and replaces truncated established liquidity text", () => {
    const baseToken = {
      tokenAddress: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
      symbol: "JUP",
      name: "Jupiter",
      priceUsd: 1.0,
      fdvUsd: 1_500_000_000,
      totalLiquidityUsd: 25_000_000,
      volume24hUsd: 8_500_000,
      numberOfPools: 200,
      poolsTruncated: false,
      oldestPoolCreatedAt: "2024-01-01T00:00:00.000Z",
      tokenAgeDays: 120,
      topPool: { address: "Pool1", name: "JUP/USDC", liquidityUsd: 10_000_000 },
      topPoolLiquidityShare: 0.4,
      topPoolLiquiditySharePercent: 40,
      largestSingleDayPriceMove7d: 0.12,
      largestIntradayRange7d: 0.1425,
      dailyCandleCount7d: 7,
    };

    const nonTruncated = scoreTokenAnalysis(baseToken);
    assert.equal(nonTruncated.scoringVersion, "frozen-2026-12-06");
    assert.equal(nonTruncated.liquidityNote, undefined);

    const allReasonsNonTruncated = nonTruncated.reasons.join("\n");
    assert.ok(allReasonsNonTruncated.includes("$25M"));
    assert.ok(allReasonsNonTruncated.includes("$1.5B"));
    assert.ok(allReasonsNonTruncated.includes("1.67%"));
    assert.ok(allReasonsNonTruncated.includes("40.00%"));
    assert.ok(!allReasonsNonTruncated.includes("25,000,000"));

    const smallCap = scoreTokenAnalysis({
      ...baseToken,
      tokenAddress: "SMALL11111111111111111111111111111111111111",
      symbol: "SMALL",
      totalLiquidityUsd: 45_000,
      fdvUsd: 950_000,
      volume24hUsd: 5_000,
      tokenAgeDays: 2,
      dailyCandleCount7d: 2,
    });
    assert.equal(smallCap.scoringVersion, "frozen-2026-12-06");
    assert.ok(smallCap.reasons.join("\n").includes("$45K"));
    assert.ok(smallCap.reasons.join("\n").includes("$950K"));

    const truncated = scoreTokenAnalysis({
      ...baseToken,
      poolsTruncated: true,
    });
    assert.equal(truncated.scoringVersion, "frozen-2026-12-06");
    assert.equal(truncated.marketScore, nonTruncated.marketScore);
    assert.equal(truncated.riskScore, nonTruncated.riskScore);
    assert.equal(
      truncated.liquidityNote,
      "aggregate across pools, not meaningful for major tokens"
    );
    assert.equal(
      truncated.liquidityDisplay,
      "aggregate across pools, not meaningful for major tokens"
    );
    assert.equal(
      truncated.liquidityToFdvDisplay,
      "aggregate across pools, not meaningful for major tokens"
    );

    const allReasonsTruncated = truncated.reasons.join("\n");
    assert.ok(
      allReasonsTruncated.includes("aggregate across pools, not meaningful for major tokens")
    );
    assert.ok(!allReasonsTruncated.includes("$25M"));
    assert.ok(!allReasonsTruncated.includes("1.67%"));
  });
});
