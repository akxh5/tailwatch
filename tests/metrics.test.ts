import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  classifyAgeBucket,
  computeAndSaveBaselines,
  formatBaselinesTable,
} from "../src/baselines.js";
import {
  computeDiagnostics,
  computeSingleFeatureAuc,
  formatDiagnosticsTable,
} from "../src/diagnostics.js";
import { computeMetrics, formatMetricsReport } from "../src/metrics.js";
import { scoreTokenAnalysis } from "../src/scorer.js";
import type { SnapshotCompareReport, SnapshotFile } from "../src/snapshots.js";

describe("computeMetrics", () => {
  it("computes failed (collapsed || dead) rates per decile, precision/recall at 40/50/60/75, and prints sample size warning", () => {
    const tokens = [
      { addr: "A", score: 15, outcome: "stable" as const },
      { addr: "B", score: 45, outcome: "collapsed" as const },
      { addr: "C", score: 55, outcome: "migrated" as const },
      { addr: "D", score: 65, outcome: "dead" as const },
      { addr: "E", score: 80, outcome: "collapsed" as const },
      { addr: "F", score: 85, outcome: "stable" as const },
    ];

    const snapshot = {
      createdAt: "2026-12-06T08:00:00Z",
      count: tokens.length,
      tokens: tokens.map((t) => ({
        analysis: { tokenAddress: t.addr },
        score: { riskScore: t.score },
      })),
    } as unknown as SnapshotFile;

    const compare = {
      snapshotFile: "snap.json",
      snapshotCreatedAt: "2026-12-06T08:00:00Z",
      comparedAt: "2026-12-06T09:00:00Z",
      elapsedHours: 1,
      outcomeWindow: "1h" as const,
      collapseRule: "test",
      effectiveSampleSize: 6,
      totalFailed: 3,
      totalSurviving: 3,
      lowSampleWarning: true,
      bucketSummary: [],
      entries: tokens.map((t) => ({
        tokenAddress: t.addr,
        symbol: t.addr,
        source: "new_pools" as const,
        status: "ok" as const,
        originalScore: t.score,
        originalRiskLevel: "LOW" as const,
        currentScore: t.score,
        currentRiskLevel: "LOW" as const,
        originalPriceUsd: 1,
        currentPriceUsd: 1,
        priceChangePercent: 0,
        originalLiquidityUsd: 1000,
        currentLiquidityUsd: 1000,
        liquidityChangeUsd: 0,
        liquidityChangePercent: 0,
        outcome: t.outcome,
        collapsed: t.outcome === "collapsed",
        dead: t.outcome === "dead",
        failed: t.outcome === "collapsed" || t.outcome === "dead",
        migrated: t.outcome === "migrated",
        collapseReason: null,
      })),
    } as SnapshotCompareReport;

    const report = computeMetrics(snapshot, compare, {
      snapshotFile: "snap.json",
      compareFile: "cmp.json",
    });

    assert.equal(report.target, "failed");
    assert.equal(report.evaluatedCount, 6);
    assert.equal(report.collapsedCount, 2);
    assert.equal(report.deadCount, 1);
    assert.equal(report.failedCount, 3);
    assert.equal(report.migratedCount, 1);
    assert.equal(report.stableCount, 2);

    const d60 = report.deciles.find((d) => d.decile === "60-70");
    assert.equal(d60?.dead, 1);
    assert.equal(d60?.failed, 1);
    assert.equal(d60?.failedRatePercent, 100);

    const c40 = report.cutoffs.find((c) => c.cutoff === 40);
    assert.equal(c40?.precisionPercent, 60);
    assert.equal(c40?.recallPercent, 100);

    const c75 = report.cutoffs.find((c) => c.cutoff === 75);
    assert.equal(c75?.precisionPercent, 50);
    assert.equal(c75?.recallPercent, 33.33);

    const text = formatMetricsReport(report);
    assert.ok(text.includes("Effective sample size: N = 6/6"));
    assert.ok(text.includes("WARNING: Low sample size"));
  });
});

describe("computeSingleFeatureAuc & computeDiagnostics", () => {
  it("computes exact tie-averaged ROC AUC", () => {
    // Perfect separation: failed > surviving
    assert.deepEqual(computeSingleFeatureAuc([10, 20], [1, 2]), {
      auc: 1,
      separabilityAuc: 1,
      direction: "higher->fail",
    });
    // Perfect inverse separation: failed < surviving
    assert.deepEqual(computeSingleFeatureAuc([1, 2], [10, 20]), {
      auc: 0,
      separabilityAuc: 1,
      direction: "lower->fail",
    });
    // Complete tie
    assert.deepEqual(computeSingleFeatureAuc([5, 5], [5, 5]), {
      auc: 0.5,
      separabilityAuc: 0.5,
      direction: "neutral",
    });
  });

  it("groups tokens by age cohort, reports per-cohort AUC and counts, and warns when <20", () => {
    const mkToken = (addr: string, ageDays: number, liq: number, volH1: number) => ({
      source: "new_pools" as const,
      analysis: {
        tokenAddress: addr,
        symbol: addr,
        name: addr,
        priceUsd: 1,
        fdvUsd: 10000,
        totalLiquidityUsd: liq,
        volume24hUsd: 500,
        numberOfPools: 1,
        poolsTruncated: false,
        oldestPoolCreatedAt: null,
        tokenAgeDays: ageDays,
        topPool: { address: `p_${addr}`, name: addr, liquidityUsd: liq },
        topPoolLiquidityShare: 1,
        topPoolLiquiditySharePercent: 100,
        largestSingleDayPriceMove7d: null,
        largestIntradayRange7d: null,
        dailyCandleCount7d: 1,
      },
      mint: null,
      topHolders: null,
      rawFeatures: {
        priceUsd: 1,
        fdvUsd: 10000,
        totalLiquidityUsd: liq,
        volume24hUsd: 500,
        volumeToLiquidity24h: 0.5,
        liquidityToFdv: 0.1,
        numberOfPools: 1,
        poolsTruncated: false,
        topPoolLiquidityUsd: liq,
        topPoolLiquidityShare: 1,
        oldestPoolCreatedAt: null,
        tokenAgeDays: ageDays,
        tokenAgeMinutes: ageDays * 1440,
        dailyCandleCount7d: 1,
        largestSingleDayPriceMove7dPct: 0,
        largestIntradayRange7dPct: 0,
        shortHorizon: {
          priceChangeM5Pct: 0,
          priceChangeH1Pct: 0,
          volumeH1Usd: volH1,
          txnsM5: { buys: 1, sells: 1, buyers: 1, sellers: 1, uniqueTraders: 2 },
          txnsH1: { buys: 2, sells: 1, buyers: 2, sellers: 1, uniqueTraders: 3 },
        },
        txnsPerMinute: 3 / (ageDays * 1440),
        buyersPerMinute: 2 / (ageDays * 1440),
        volumePerMinuteUsd: volH1 / (ageDays * 1440),
        mintAuthorityActive: false,
        freezeAuthorityActive: false,
        token2022Extensions: [],
        top1HolderExclLpShare: null,
        top10HoldersExclLpShare: null,
        excludedLpOrCurveAccounts: null,
      },
      score: { riskScore: 50 },
    });

    const snapshot = {
      createdAt: "2026-12-06T08:00:00Z",
      count: 4,
      tokens: [
        mkToken("U1_FAIL", 0.01, 1000, 10),   // under 1h (0.24h)
        mkToken("U1_SURV", 0.02, 50000, 500), // under 1h (0.48h)
        mkToken("MID_FAIL", 3.0, 2000, 20),   // 1-7d
        mkToken("MID_SURV", 4.0, 80000, 900), // 1-7d
      ],
    } as unknown as SnapshotFile;

    const compare = {
      snapshotFile: "s.json",
      snapshotCreatedAt: "2026-12-06T08:00:00Z",
      comparedAt: "2026-12-06T10:00:00Z",
      elapsedHours: 2,
      outcomeWindow: "1h",
      collapseRule: "test",
      effectiveSampleSize: 4,
      totalFailed: 2,
      totalSurviving: 2,
      lowSampleWarning: true,
      bucketSummary: [],
      entries: [
        { tokenAddress: "U1_FAIL", status: "ok", failed: true, outcome: "collapsed" },
        { tokenAddress: "U1_SURV", status: "ok", failed: false, outcome: "stable" },
        { tokenAddress: "MID_FAIL", status: "ok", failed: true, outcome: "dead" },
        { tokenAddress: "MID_SURV", status: "ok", failed: false, outcome: "stable" },
      ],
    } as unknown as SnapshotCompareReport;

    const diag = computeDiagnostics([
      { snapshotFile: "s.json", compareFile: "c.json", snapshot, compare },
    ]);

    assert.equal(diag.effectiveSampleSize, 4);
    assert.equal(diag.cohorts.length, 2);

    const u1 = diag.cohorts.find((c) => c.ageCohort === "under 1h");
    assert.ok(u1);
    assert.equal(u1.effectiveSampleSize, 2);
    assert.equal(u1.lowSampleWarning, true);
    const liqU1 = u1.features.find((f) => f.feature === "totalLiquidityUsd");
    assert.equal(liqU1?.auc, 0);
    assert.equal(liqU1?.separabilityAuc, 1);
    assert.equal(liqU1?.direction, "lower->fail");
    const volPerMinU1 = u1.features.find((f) => f.feature === "volumePerMinuteUsd");
    assert.equal(volPerMinU1?.auc, 0);
    assert.equal(volPerMinU1?.separabilityAuc, 1);
    assert.ok(u1.features.some((f) => f.feature === "txnsPerMinute"));
    assert.ok(u1.features.some((f) => f.feature === "buyersPerMinute"));

    const mid = diag.cohorts.find((c) => c.ageCohort === "1-7d");
    assert.ok(mid);
    assert.equal(mid.effectiveSampleSize, 2);

    const table = formatDiagnosticsTable(diag);
    assert.ok(table.includes("Age Cohort: under 1h"));
    assert.ok(table.includes("Age Cohort: 1-7d"));
    assert.ok(table.includes("WARNING: Low sample size"));
  });
});

describe("baselines & score integration", () => {
  it("classifies all 5 age buckets plus 30d+ and saves baselines.json used by score", () => {
    assert.equal(classifyAgeBucket({ tokenAgeDays: 0.02 }), "under 1h");
    assert.equal(classifyAgeBucket({ tokenAgeDays: 0.1 }), "1-6h");
    assert.equal(classifyAgeBucket({ tokenAgeDays: 0.5 }), "6-24h");
    assert.equal(classifyAgeBucket({ tokenAgeDays: 3 }), "1-7d");
    assert.equal(classifyAgeBucket({ tokenAgeDays: 14 }), "7-30d");
    assert.equal(classifyAgeBucket({ tokenAgeDays: 45 }), "30d+");

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-base-"));
    try {
      const snapsDir = path.join(tmpDir, "snapshots");
      const cmpsDir = path.join(tmpDir, "comparisons");
      const outFile = path.join(tmpDir, "baselines.json");
      fs.mkdirSync(snapsDir, { recursive: true });
      fs.mkdirSync(cmpsDir, { recursive: true });

      const snapPath = path.join(snapsDir, "snapshot_a.json");
      fs.writeFileSync(
        snapPath,
        JSON.stringify({
          createdAt: "2026-12-06T08:00:00Z",
          count: 3,
          tokens: [
            { source: "new_pools", analysis: { tokenAddress: "T1", tokenAgeDays: 0.01 } },
            { source: "trending_pools", analysis: { tokenAddress: "T2", tokenAgeDays: 3 } },
            { source: "trending_pools", analysis: { tokenAddress: "T3", tokenAgeDays: 4 } },
          ],
        })
      );

      fs.writeFileSync(
        path.join(cmpsDir, "compare_a.json"),
        JSON.stringify({
          snapshotFile: snapPath,
          snapshotCreatedAt: "2026-12-06T08:00:00Z",
          comparedAt: "2026-12-06T12:00:00Z",
          entries: [
            { tokenAddress: "T1", status: "ok", outcome: "collapsed", collapsed: true, failed: true },
            { tokenAddress: "T2", status: "ok", outcome: "dead", collapsed: false, failed: true },
            { tokenAddress: "T3", status: "ok", outcome: "stable", collapsed: false, failed: false },
          ],
        })
      );

      const baselines = computeAndSaveBaselines({
        snapshotsDir: snapsDir,
        comparisonsDir: cmpsDir,
        outputFile: outFile,
      });

      assert.ok(fs.existsSync(outFile));
      const b1_7d = baselines.buckets.find((b) => b.ageBucket === "1-7d");
      assert.equal(b1_7d?.effectiveSampleSize, 2);
      assert.equal(b1_7d?.failed, 1);
      assert.equal(b1_7d?.failureRatePercent, 50);
      assert.equal(b1_7d?.lowSampleWarning, true);

      const text = formatBaselinesTable(baselines);
      assert.ok(text.includes("Effective sample size: N = 3"));
      assert.ok(text.includes("WARNING: Low"));

      const scored = scoreTokenAnalysis(
        {
          tokenAddress: "MID",
          symbol: "MID",
          name: "Mid",
          priceUsd: 1,
          fdvUsd: 100000,
          totalLiquidityUsd: 50000,
          volume24hUsd: 25000,
          numberOfPools: 2,
          poolsTruncated: false,
          oldestPoolCreatedAt: null,
          tokenAgeDays: 3,
          topPool: { address: "P", name: "MID/SOL", liquidityUsd: 30000 },
          topPoolLiquidityShare: 0.6,
          topPoolLiquiditySharePercent: 60,
          largestSingleDayPriceMove7d: null,
          largestIntradayRange7d: null,
          dailyCandleCount7d: 3,
        },
        { baselines }
      );
      assert.equal(scored.ageBaseline?.ageBucket, "1-7d");
      assert.equal(scored.ageBaseline?.failureRatePercent, 50);
      assert.ok(scored.reasons.some((r) => r.includes("Age cohort baseline (1-7d): 50.00%")));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
