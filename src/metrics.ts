import fs from "node:fs";
import type { SnapshotCompareReport, SnapshotFile } from "./snapshots.js";

export const DEFAULT_METRIC_CUTOFFS = [40, 50, 60, 75];

export type MetricTarget = "failed" | "collapsed";

export interface DecileMetrics {
  decile: string;
  minScore: number;
  maxScore: number;
  count: number;
  collapsed: number;
  dead: number;
  failed: number;
  migrated: number;
  stable: number;
  collapseRate: number | null;
  collapseRatePercent: number | null;
  failedRate: number | null;
  failedRatePercent: number | null;
}

export interface CutoffMetrics {
  cutoff: number;
  predictedPositive: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number | null;
  precisionPercent: number | null;
  recall: number | null;
  recallPercent: number | null;
  f1: number | null;
}

export interface MetricsReport {
  snapshotFile: string;
  compareFile: string;
  target: MetricTarget;
  elapsedHours: number | null;
  totalInCompare: number;
  evaluatedCount: number;
  collapsedCount: number;
  deadCount: number;
  failedCount: number;
  migratedCount: number;
  stableCount: number;
  overallCollapseRatePercent: number | null;
  overallFailedRatePercent: number | null;
  deciles: DecileMetrics[];
  cutoffs: CutoffMetrics[];
}

function round(val: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Computes collapse & failed rates per 10-point score decile and precision/recall at given cutoffs
 * from a snapshot file and its corresponding compare report.
 * Defaults to target="failed" (collapsed || dead).
 */
export function computeMetrics(
  snapshot: SnapshotFile | null,
  compare: SnapshotCompareReport,
  meta: {
    snapshotFile: string;
    compareFile: string;
    cutoffs?: number[];
    target?: MetricTarget;
  }
): MetricsReport {
  const cutoffs = meta.cutoffs ?? DEFAULT_METRIC_CUTOFFS;
  const target: MetricTarget = meta.target ?? "failed";

  const scoreByAddr = new Map<string, number>();
  for (const token of snapshot?.tokens ?? []) {
    scoreByAddr.set(token.analysis.tokenAddress, token.score.riskScore);
  }

  const evaluated = compare.entries
    .filter((entry) => entry.status === "ok")
    .map((entry) => {
      const score = scoreByAddr.get(entry.tokenAddress) ?? entry.originalScore;
      const outcome =
        entry.outcome ?? (entry.collapsed ? "collapsed" : "stable");
      const isCollapsed = outcome === "collapsed";
      const isDead = outcome === "dead";
      const isFailed =
        typeof entry.failed === "boolean" ? entry.failed : isCollapsed || isDead;
      return {
        tokenAddress: entry.tokenAddress,
        score,
        outcome,
        isCollapsed,
        isDead,
        isFailed,
        isPositive: target === "failed" ? isFailed : isCollapsed,
      };
    });

  const deciles: DecileMetrics[] = Array.from({ length: 10 }, (_, idx) => {
    const minScore = idx * 10;
    const maxScore = idx === 9 ? 100 : (idx + 1) * 10;
    const label = idx === 9 ? "90-100" : `${minScore}-${maxScore}`;
    const items = evaluated.filter((item) => {
      const clampedIdx = Math.min(9, Math.max(0, Math.floor(item.score / 10)));
      return clampedIdx === idx;
    });

    const collapsed = items.filter((i) => i.isCollapsed).length;
    const dead = items.filter((i) => i.isDead).length;
    const failed = items.filter((i) => i.isFailed).length;
    const migrated = items.filter((i) => i.outcome === "migrated").length;
    const stable = items.filter((i) => i.outcome === "stable").length;
    const collapseRate =
      items.length > 0 ? round(collapsed / items.length, 4) : null;
    const failedRate =
      items.length > 0 ? round(failed / items.length, 4) : null;

    return {
      decile: label,
      minScore,
      maxScore,
      count: items.length,
      collapsed,
      dead,
      failed,
      migrated,
      stable,
      collapseRate,
      collapseRatePercent:
        collapseRate !== null ? round(collapseRate * 100, 2) : null,
      failedRate,
      failedRatePercent:
        failedRate !== null ? round(failedRate * 100, 2) : null,
    };
  });

  const cutoffMetrics: CutoffMetrics[] = cutoffs.map((cutoff) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;

    for (const item of evaluated) {
      const predPos = item.score >= cutoff;
      if (predPos && item.isPositive) tp++;
      else if (predPos && !item.isPositive) fp++;
      else if (!predPos && item.isPositive) fn++;
      else tn++;
    }

    const predictedPositive = tp + fp;
    const precision = predictedPositive > 0 ? round(tp / predictedPositive, 4) : null;
    const recall = tp + fn > 0 ? round(tp / (tp + fn), 4) : null;
    const f1 =
      precision !== null && recall !== null && precision + recall > 0
        ? round((2 * precision * recall) / (precision + recall), 4)
        : null;

    return {
      cutoff,
      predictedPositive,
      tp,
      fp,
      fn,
      tn,
      precision,
      precisionPercent: precision !== null ? round(precision * 100, 2) : null,
      recall,
      recallPercent: recall !== null ? round(recall * 100, 2) : null,
      f1,
    };
  });

  const collapsedCount = evaluated.filter((e) => e.isCollapsed).length;
  const deadCount = evaluated.filter((e) => e.isDead).length;
  const failedCount = evaluated.filter((e) => e.isFailed).length;
  const migratedCount = evaluated.filter((e) => e.outcome === "migrated").length;
  const stableCount = evaluated.filter((e) => e.outcome === "stable").length;
  const overallCollapseRatePercent =
    evaluated.length > 0
      ? round((collapsedCount / evaluated.length) * 100, 2)
      : null;
  const overallFailedRatePercent =
    evaluated.length > 0
      ? round((failedCount / evaluated.length) * 100, 2)
      : null;

  const startMs = Date.parse(snapshot?.createdAt ?? compare.snapshotCreatedAt ?? "");
  const endMs = Date.parse(compare.comparedAt);
  const elapsedHours =
    compare.elapsedHours ??
    (Number.isFinite(startMs) && Number.isFinite(endMs)
      ? round(Math.max(0, (endMs - startMs) / 3_600_000), 2)
      : null);

  return {
    snapshotFile: meta.snapshotFile,
    compareFile: meta.compareFile,
    target,
    elapsedHours,
    totalInCompare: compare.entries.length,
    evaluatedCount: evaluated.length,
    collapsedCount,
    deadCount,
    failedCount,
    migratedCount,
    stableCount,
    overallCollapseRatePercent,
    overallFailedRatePercent,
    deciles,
    cutoffs: cutoffMetrics,
  };
}

export function loadAndComputeMetrics(
  snapshotFile: string,
  compareFile: string,
  cutoffs: number[] = DEFAULT_METRIC_CUTOFFS,
  target: MetricTarget = "failed"
): MetricsReport {
  if (!fs.existsSync(snapshotFile)) {
    throw new Error(`Snapshot file not found: ${snapshotFile}`);
  }
  if (!fs.existsSync(compareFile)) {
    throw new Error(`Compare file not found: ${compareFile}`);
  }

  const snapshot = JSON.parse(fs.readFileSync(snapshotFile, "utf8")) as SnapshotFile;
  const compare = JSON.parse(fs.readFileSync(compareFile, "utf8")) as SnapshotCompareReport;

  return computeMetrics(snapshot, compare, {
    snapshotFile,
    compareFile,
    cutoffs,
    target,
  });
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

export function formatMetricsReport(report: MetricsReport): string {
  const decileHeaders = [
    "Decile",
    "Count",
    "Collapsed",
    "Dead",
    "Failed",
    "Migrated",
    "Stable",
    "Collapse%",
    "Failed%",
  ];
  const decileRows = report.deciles.map((d) => [
    d.decile,
    String(d.count),
    String(d.collapsed),
    String(d.dead),
    String(d.failed),
    String(d.migrated),
    String(d.stable),
    d.collapseRatePercent !== null ? `${d.collapseRatePercent.toFixed(1)}%` : "N/A",
    d.failedRatePercent !== null ? `${d.failedRatePercent.toFixed(1)}%` : "N/A",
  ]);

  const cutoffHeaders = ["Cutoff", "PredPos", "TP", "FP", "FN", "TN", "Precision", "Recall", "F1"];
  const cutoffRows = report.cutoffs.map((c) => [
    `>= ${c.cutoff}`,
    String(c.predictedPositive),
    String(c.tp),
    String(c.fp),
    String(c.fn),
    String(c.tn),
    c.precisionPercent !== null ? `${c.precisionPercent.toFixed(1)}%` : "N/A",
    c.recallPercent !== null ? `${c.recallPercent.toFixed(1)}%` : "N/A",
    c.f1 !== null ? c.f1.toFixed(3) : "N/A",
  ]);

  const elapsedLine =
    report.elapsedHours !== null
      ? `Elapsed:  ${report.elapsedHours.toFixed(2)}h`
      : "Elapsed:  N/A";

  const survivingCount = report.evaluatedCount - report.failedCount;
  const lowSampleWarning =
    report.evaluatedCount > 0 &&
    (report.failedCount < 20 || survivingCount < 20);

  return [
    `Snapshot: ${report.snapshotFile}`,
    `Compare:  ${report.compareFile}`,
    elapsedLine,
    `Effective sample size: N = ${report.evaluatedCount}/${report.totalInCompare} (failed=${report.failedCount} [${report.overallFailedRatePercent ?? 0}%], surviving=${survivingCount})`,
    `Breakdown: collapsed=${report.collapsedCount}, dead=${report.deadCount}, migrated=${report.migratedCount}, stable=${report.stableCount}`,
    ...(lowSampleWarning
      ? [
          `WARNING: Low sample size (<20 failed or <20 surviving: failed=${report.failedCount}, surviving=${survivingCount}).`,
        ]
      : []),
    "",
    `Outcome & Failure Rate by Score Decile (Effective N = ${report.evaluatedCount}):`,
    formatGrid(decileHeaders, decileRows),
    "",
    `Precision & Recall by Score Cutoff (target=${report.target}, Effective N = ${report.evaluatedCount}):`,
    formatGrid(cutoffHeaders, cutoffRows),
  ].join("\n");
}
