import fs from "node:fs";
import {
  AGE_COHORTS,
  classifyAgeBucket,
  estimateSnapshotTokenAgeDays,
  type AgeCohort,
} from "./baselines.js";
import {
  buildRawFeatures,
  type SnapshotCompareReport,
  type SnapshotComparisonEntry,
  type SnapshotFile,
  type SnapshotRawFeatures,
  type SnapshotTokenEntry,
} from "./snapshots.js";

export interface FeatureGroupStats {
  count: number;
  median: number | null;
  mean: number | null;
}

export interface DiagnosticFeatureRow {
  feature: string;
  failed: FeatureGroupStats;
  surviving: FeatureGroupStats;
  /** Raw Mann-Whitney AUC = P(X_fail > X_surv) + 0.5 * P(X_fail == X_surv) */
  auc: number | null;
  /** Direction-aligned separability AUC in [0.5, 1.0] */
  separabilityAuc: number | null;
  direction: "higher->fail" | "lower->fail" | "neutral" | null;
}

export interface CohortDiagnosticsReport {
  ageCohort: AgeCohort;
  effectiveSampleSize: number;
  failedCount: number;
  survivingCount: number;
  lowSampleWarning: boolean;
  features: DiagnosticFeatureRow[];
}

export interface DiagnosticsReport {
  pairs: Array<{ snapshotFile: string; compareFile: string }>;
  totalInputTokens: number;
  effectiveSampleSize: number;
  failedCount: number;
  survivingCount: number;
  lowSampleWarning: boolean;
  cohorts: CohortDiagnosticsReport[];
}

export interface DiagnosticPairInput {
  snapshotFile: string;
  compareFile: string;
  snapshot: SnapshotFile;
  compare: SnapshotCompareReport;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function computeGroupStats(values: number[]): FeatureGroupStats {
  return {
    count: values.length,
    median: median(values),
    mean: mean(values),
  };
}

/**
 * Computes tie-averaged ROC AUC = P(X_fail > X_surv) + 0.5 * P(X_fail == X_surv)
 * via Mann-Whitney U on sorted pooled values.
 */
export function computeSingleFeatureAuc(
  failedVals: number[],
  survivingVals: number[]
): {
  auc: number | null;
  separabilityAuc: number | null;
  direction: "higher->fail" | "lower->fail" | "neutral" | null;
} {
  const n1 = failedVals.length;
  const n0 = survivingVals.length;
  if (n1 === 0 || n0 === 0) {
    return { auc: null, separabilityAuc: null, direction: null };
  }

  const pooled: Array<{ value: number; isFail: boolean }> = [
    ...failedVals.map((value) => ({ value, isFail: true })),
    ...survivingVals.map((value) => ({ value, isFail: false })),
  ].sort((a, b) => a.value - b.value);

  let rankSumFail = 0;
  let i = 0;
  while (i < pooled.length) {
    let j = i + 1;
    while (j < pooled.length && pooled[j].value === pooled[i].value) {
      j++;
    }
    // 1-based average rank for ties across [i, j)
    const avgRank = (i + 1 + j) / 2;
    let failCountInTie = 0;
    for (let k = i; k < j; k++) {
      if (pooled[k].isFail) failCountInTie++;
    }
    rankSumFail += failCountInTie * avgRank;
    i = j;
  }

  const uFail = rankSumFail - (n1 * (n1 + 1)) / 2;
  const auc = Number((uFail / (n1 * n0)).toFixed(4));
  const separabilityAuc = Number(Math.max(auc, 1 - auc).toFixed(4));
  const direction =
    auc > 0.5001 ? "higher->fail" : auc < 0.4999 ? "lower->fail" : "neutral";

  return { auc, separabilityAuc, direction };
}

function isEntryFailed(entry: SnapshotComparisonEntry): boolean {
  if (typeof entry.failed === "boolean") return entry.failed;
  if (entry.outcome) return entry.outcome === "collapsed" || entry.outcome === "dead";
  return Boolean(entry.collapsed);
}

const FEATURE_EXTRACTORS: Array<{
  name: string;
  get: (f: SnapshotRawFeatures) => number | null | undefined;
}> = [
  { name: "priceUsd", get: (f) => f.priceUsd },
  { name: "fdvUsd", get: (f) => f.fdvUsd },
  { name: "totalLiquidityUsd", get: (f) => f.totalLiquidityUsd },
  { name: "volume24hUsd", get: (f) => f.volume24hUsd },
  { name: "volumeToLiquidity24h", get: (f) => f.volumeToLiquidity24h },
  { name: "liquidityToFdv", get: (f) => f.liquidityToFdv },
  { name: "numberOfPools", get: (f) => f.numberOfPools },
  { name: "poolsTruncated", get: (f) => (f.poolsTruncated ? 1 : 0) },
  { name: "topPoolLiquidityUsd", get: (f) => f.topPoolLiquidityUsd },
  { name: "topPoolLiquidityShare", get: (f) => f.topPoolLiquidityShare },
  { name: "tokenAgeDays", get: (f) => f.tokenAgeDays },
  { name: "tokenAgeMinutes", get: (f) => f.tokenAgeMinutes },
  { name: "dailyCandleCount7d", get: (f) => f.dailyCandleCount7d },
  { name: "largestSingleDayPriceMove7dPct", get: (f) => f.largestSingleDayPriceMove7dPct },
  { name: "largestIntradayRange7dPct", get: (f) => f.largestIntradayRange7dPct },
  { name: "txnsPerMinute", get: (f) => f.txnsPerMinute },
  { name: "buyersPerMinute", get: (f) => f.buyersPerMinute },
  { name: "volumePerMinuteUsd", get: (f) => f.volumePerMinuteUsd },
  { name: "shortHorizon.priceChangeM5Pct", get: (f) => f.shortHorizon?.priceChangeM5Pct },
  { name: "shortHorizon.priceChangeH1Pct", get: (f) => f.shortHorizon?.priceChangeH1Pct },
  { name: "shortHorizon.volumeH1Usd", get: (f) => f.shortHorizon?.volumeH1Usd },
  { name: "shortHorizon.txnsM5.buys", get: (f) => f.shortHorizon?.txnsM5?.buys },
  { name: "shortHorizon.txnsM5.sells", get: (f) => f.shortHorizon?.txnsM5?.sells },
  { name: "shortHorizon.txnsM5.buyers", get: (f) => f.shortHorizon?.txnsM5?.buyers },
  { name: "shortHorizon.txnsM5.sellers", get: (f) => f.shortHorizon?.txnsM5?.sellers },
  { name: "shortHorizon.txnsM5.uniqueTraders", get: (f) => f.shortHorizon?.txnsM5?.uniqueTraders },
  { name: "shortHorizon.txnsH1.buys", get: (f) => f.shortHorizon?.txnsH1?.buys },
  { name: "shortHorizon.txnsH1.sells", get: (f) => f.shortHorizon?.txnsH1?.sells },
  { name: "shortHorizon.txnsH1.buyers", get: (f) => f.shortHorizon?.txnsH1?.buyers },
  { name: "shortHorizon.txnsH1.sellers", get: (f) => f.shortHorizon?.txnsH1?.sellers },
  { name: "shortHorizon.txnsH1.uniqueTraders", get: (f) => f.shortHorizon?.txnsH1?.uniqueTraders },
  {
    name: "mintAuthorityActive",
    get: (f) => (f.mintAuthorityActive === null ? null : f.mintAuthorityActive ? 1 : 0),
  },
  {
    name: "freezeAuthorityActive",
    get: (f) => (f.freezeAuthorityActive === null ? null : f.freezeAuthorityActive ? 1 : 0),
  },
  { name: "token2022ExtensionsCount", get: (f) => f.token2022Extensions.length },
  { name: "top1HolderExclLpShare", get: (f) => f.top1HolderExclLpShare },
  { name: "top10HoldersExclLpShare", get: (f) => f.top10HoldersExclLpShare },
  { name: "excludedLpOrCurveAccounts", get: (f) => f.excludedLpOrCurveAccounts },
];

/**
 * Computes single-feature AUC, counts, medians, and means for failed vs surviving tokens
 * grouped by age cohort (`under 1h`, `1-6h`, `6-24h`, `1-7d`, `7-30d`, `30d+`).
 */
export function computeDiagnostics(pairs: DiagnosticPairInput[]): DiagnosticsReport {
  const byAddress = new Map<
    string,
    {
      raw: SnapshotRawFeatures;
      failed: boolean;
      ageCohort: AgeCohort;
      richness: number;
    }
  >();

  let totalInputTokens = 0;

  for (const pair of pairs) {
    const compareMap = new Map<string, SnapshotComparisonEntry>();
    for (const entry of pair.compare.entries) {
      compareMap.set(entry.tokenAddress, entry);
    }

    const snapshotMsRaw = Date.parse(pair.snapshot.createdAt);
    const snapshotCreatedMs = Number.isFinite(snapshotMsRaw) ? snapshotMsRaw : undefined;

    for (const token of pair.snapshot.tokens) {
      const addr = token.analysis.tokenAddress;
      const cmp = compareMap.get(addr);
      if (!cmp || cmp.status !== "ok") continue;

      totalInputTokens++;
      const computedRaw = buildRawFeatures(
        token.analysis,
        token.mint,
        token.topHolders ?? null,
        snapshotCreatedMs
      );
      const raw: SnapshotRawFeatures = token.rawFeatures
        ? {
            ...computedRaw,
            ...token.rawFeatures,
            tokenAgeMinutes: token.rawFeatures.tokenAgeMinutes ?? computedRaw.tokenAgeMinutes,
            txnsPerMinute: token.rawFeatures.txnsPerMinute ?? computedRaw.txnsPerMinute,
            buyersPerMinute: token.rawFeatures.buyersPerMinute ?? computedRaw.buyersPerMinute,
            volumePerMinuteUsd:
              token.rawFeatures.volumePerMinuteUsd ?? computedRaw.volumePerMinuteUsd,
          }
        : computedRaw;
      const ageCohort = classifyAgeBucket({
        tokenAgeDays: estimateSnapshotTokenAgeDays(
          raw.tokenAgeDays,
          cmp.tokenAgeDays,
          pair.compare.elapsedHours
        ),
        dailyCandleCount7d: raw.dailyCandleCount7d,
        source: token.source,
      });
      if (!ageCohort) continue;

      const failed = isEntryFailed(cmp);
      const richness = (raw.shortHorizon ? 2 : 0) + (raw.tokenAgeDays !== null ? 1 : 0);

      const existing = byAddress.get(addr);
      if (!existing || richness >= existing.richness) {
        byAddress.set(addr, { raw, failed, ageCohort, richness });
      }
    }
  }

  const allItems = [...byAddress.values()];
  const cohorts: CohortDiagnosticsReport[] = [];

  for (const cohort of AGE_COHORTS) {
    const cohortItems = allItems.filter((x) => x.ageCohort === cohort);
    if (cohortItems.length === 0) continue;

    const failedItems = cohortItems.filter((x) => x.failed);
    const survivingItems = cohortItems.filter((x) => !x.failed);

    const features: DiagnosticFeatureRow[] = FEATURE_EXTRACTORS.map(({ name, get }) => {
      const failedVals: number[] = [];
      for (const item of failedItems) {
        const val = get(item.raw);
        if (typeof val === "number" && Number.isFinite(val)) {
          failedVals.push(val);
        }
      }

      const survivingVals: number[] = [];
      for (const item of survivingItems) {
        const val = get(item.raw);
        if (typeof val === "number" && Number.isFinite(val)) {
          survivingVals.push(val);
        }
      }

      const aucInfo = computeSingleFeatureAuc(failedVals, survivingVals);

      return {
        feature: name,
        failed: computeGroupStats(failedVals),
        surviving: computeGroupStats(survivingVals),
        ...aucInfo,
      };
    });

    cohorts.push({
      ageCohort: cohort,
      effectiveSampleSize: cohortItems.length,
      failedCount: failedItems.length,
      survivingCount: survivingItems.length,
      lowSampleWarning: failedItems.length < 20 || survivingItems.length < 20,
      features,
    });
  }

  const failedCount = allItems.filter((x) => x.failed).length;
  const survivingCount = allItems.length - failedCount;

  return {
    pairs: pairs.map((p) => ({
      snapshotFile: p.snapshotFile,
      compareFile: p.compareFile,
    })),
    totalInputTokens,
    effectiveSampleSize: allItems.length,
    failedCount,
    survivingCount,
    lowSampleWarning:
      allItems.length > 0 && (failedCount < 20 || survivingCount < 20),
    cohorts,
  };
}

export function loadAndComputeDiagnostics(
  pairPaths: Array<{ snapshotFile: string; compareFile: string }>
): DiagnosticsReport {
  const loaded: DiagnosticPairInput[] = pairPaths.map(({ snapshotFile, compareFile }) => {
    if (!fs.existsSync(snapshotFile)) {
      throw new Error(`Snapshot file not found: ${snapshotFile}`);
    }
    if (!fs.existsSync(compareFile)) {
      throw new Error(`Compare file not found: ${compareFile}`);
    }
    return {
      snapshotFile,
      compareFile,
      snapshot: JSON.parse(fs.readFileSync(snapshotFile, "utf8")) as SnapshotFile,
      compare: JSON.parse(fs.readFileSync(compareFile, "utf8")) as SnapshotCompareReport,
    };
  });

  return computeDiagnostics(loaded);
}

function fmtStat(v: number | null): string {
  if (v === null) return "N/A";
  const abs = Math.abs(v);
  if (abs === 0) return "0";
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return v.toFixed(1);
  if (abs >= 1) return v.toFixed(2);
  if (abs >= 0.0001) return v.toFixed(4);
  return v.toExponential(2);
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

export function formatDiagnosticsTable(report: DiagnosticsReport): string {
  const sections: string[] = [
    `Effective sample size (deduplicated across pairs): N = ${report.effectiveSampleSize} (failed=${report.failedCount}, surviving=${report.survivingCount})`,
    ...(report.lowSampleWarning
      ? [
          `WARNING: Low overall sample size (<20 failed or <20 surviving: failed=${report.failedCount}, surviving=${report.survivingCount}).`,
        ]
      : []),
  ];

  const headers = [
    "Feature",
    "FailN",
    "SurvN",
    "FailMed",
    "SurvMed",
    "AUC",
    "SepAUC",
    "Direction",
  ];

  for (const cohort of report.cohorts) {
    sections.push("");
    sections.push(
      `=== Age Cohort: ${cohort.ageCohort} | Effective sample size: N = ${cohort.effectiveSampleSize} (failed=${cohort.failedCount}, surviving=${cohort.survivingCount}) ===`
    );
    if (cohort.lowSampleWarning) {
      sections.push(
        `WARNING: Low sample size in cohort '${cohort.ageCohort}' (<20 failures or <20 survivors: failed=${cohort.failedCount}, surviving=${cohort.survivingCount}).`
      );
    }

    const sortedFeatures = [...cohort.features].sort(
      (a, b) => (b.separabilityAuc ?? -1) - (a.separabilityAuc ?? -1)
    );

    const rows = sortedFeatures.map((row) => [
      row.feature,
      String(row.failed.count),
      String(row.surviving.count),
      fmtStat(row.failed.median),
      fmtStat(row.surviving.median),
      row.auc !== null ? row.auc.toFixed(3) : "N/A",
      row.separabilityAuc !== null ? row.separabilityAuc.toFixed(3) : "N/A",
      row.direction ?? "N/A",
    ]);

    sections.push(formatGrid(headers, rows));
  }

  return sections.join("\n");
}
