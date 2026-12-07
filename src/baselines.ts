import fs from "node:fs";
import path from "node:path";
import type {
  PoolDiscoverySource,
  SnapshotCompareReport,
  SnapshotFile,
} from "./snapshots.js";

export const DEFAULT_BASELINES_FILE = "baselines.json";
export const AGE_COHORTS = [
  "under 1h",
  "1-6h",
  "6-24h",
  "1-7d",
  "7-30d",
  "30d+",
] as const;

export type AgeCohort = (typeof AGE_COHORTS)[number];

export interface AgeCohortBaseline {
  ageBucket: AgeCohort;
  effectiveSampleSize: number;
  collapsed: number;
  dead: number;
  failed: number;
  migrated: number;
  stable: number;
  surviving: number;
  failureRate: number | null;
  failureRatePercent: number | null;
  lowSampleWarning: boolean;
}

export interface BaselinesFile {
  generatedAt: string;
  snapshotsUsed: string[];
  comparisonsUsed: string[];
  effectiveSampleSize: number;
  totalFailed: number;
  totalSurviving: number;
  lowSampleWarning: boolean;
  buckets: AgeCohortBaseline[];
}

export function estimateSnapshotTokenAgeDays(
  snapshotAgeDays: number | null | undefined,
  compareAgeDays: number | null | undefined,
  elapsedHours: number | null | undefined
): number | null {
  if (snapshotAgeDays !== null && snapshotAgeDays !== undefined) {
    return snapshotAgeDays;
  }
  if (compareAgeDays !== null && compareAgeDays !== undefined) {
    const elapsedDays =
      elapsedHours !== null && elapsedHours !== undefined && elapsedHours > 0
        ? elapsedHours / 24
        : 0;
    return Number(Math.max(0, compareAgeDays - elapsedDays).toFixed(2));
  }
  return null;
}

export function classifyAgeBucket(input: {
  tokenAgeDays?: number | null;
  dailyCandleCount7d?: number | null;
  source?: PoolDiscoverySource;
}): AgeCohort | null {
  const { tokenAgeDays, dailyCandleCount7d, source } = input;

  if (tokenAgeDays !== null && tokenAgeDays !== undefined) {
    const hours = tokenAgeDays * 24;
    if (hours < 1) return "under 1h";
    if (hours < 6) return "1-6h";
    if (hours < 24) return "6-24h";
    if (tokenAgeDays < 7) return "1-7d";
    if (tokenAgeDays <= 30) return "7-30d";
    return "30d+";
  }

  if (dailyCandleCount7d !== null && dailyCandleCount7d !== undefined) {
    if (dailyCandleCount7d <= 1) {
      return source === "new_pools" ? "under 1h" : "6-24h";
    }
    if (dailyCandleCount7d < 7) return "1-7d";
    return "7-30d";
  }

  return null;
}

/**
 * Computes age-cohort failure baselines across all snapshot + compare files
 * (deduplicating tokens by tokenAddress using their latest available comparison)
 * and saves the result to `outputFile` (`baselines.json`).
 */
export function computeAndSaveBaselines(options: {
  snapshotsDir?: string;
  comparisonsDir?: string;
  outputFile?: string;
  nowFn?: () => Date;
} = {}): BaselinesFile {
  const snapshotsDir = options.snapshotsDir ?? "snapshots";
  const comparisonsDir = options.comparisonsDir ?? "comparisons";
  const outputFile = options.outputFile ?? DEFAULT_BASELINES_FILE;
  const nowFn = options.nowFn ?? (() => new Date());

  const snapshotMap = new Map<string, SnapshotFile>();
  if (fs.existsSync(snapshotsDir)) {
    for (const file of fs.readdirSync(snapshotsDir).filter((f) => f.endsWith(".json")).sort()) {
      const fullPath = path.join(snapshotsDir, file);
      try {
        const snap = JSON.parse(fs.readFileSync(fullPath, "utf8")) as SnapshotFile;
        snapshotMap.set(path.resolve(fullPath), snap);
        snapshotMap.set(fullPath, snap);
      } catch {
        // ignore malformed
      }
    }
  }

  const compareEntries: Array<{ file: string; report: SnapshotCompareReport }> = [];
  if (fs.existsSync(comparisonsDir)) {
    for (const file of fs.readdirSync(comparisonsDir).filter((f) => f.endsWith(".json")).sort()) {
      const fullPath = path.join(comparisonsDir, file);
      try {
        const report = JSON.parse(
          fs.readFileSync(fullPath, "utf8")
        ) as SnapshotCompareReport;
        if (Array.isArray(report.entries) && report.snapshotFile) {
          compareEntries.push({ file: fullPath, report });
        }
      } catch {
        // ignore malformed
      }
    }
  }

  // Sort chronologically by comparedAt so later observations overwrite earlier ones for the same token
  compareEntries.sort((a, b) =>
    (a.report.comparedAt ?? "").localeCompare(b.report.comparedAt ?? "")
  );

  const byToken = new Map<
    string,
    {
      ageBucket: AgeCohort;
      collapsed: boolean;
      dead: boolean;
      failed: boolean;
      migrated: boolean;
      stable: boolean;
    }
  >();

  const snapshotsUsed = new Set<string>();
  const comparisonsUsed: string[] = [];

  for (const { file, report } of compareEntries) {
    const snap =
      snapshotMap.get(report.snapshotFile) ??
      snapshotMap.get(path.resolve(report.snapshotFile));
    if (!snap) continue;

    snapshotsUsed.add(report.snapshotFile);
    comparisonsUsed.push(file);

    const tokenMap = new Map(snap.tokens.map((t) => [t.analysis.tokenAddress, t]));

    for (const entry of report.entries) {
      if (entry.status !== "ok") continue;
      const snapTok = tokenMap.get(entry.tokenAddress);
      const ageBucket = classifyAgeBucket({
        tokenAgeDays: estimateSnapshotTokenAgeDays(
          snapTok?.analysis.tokenAgeDays,
          entry.tokenAgeDays,
          report.elapsedHours
        ),
        dailyCandleCount7d: snapTok?.analysis.dailyCandleCount7d ?? null,
        source: snapTok?.source ?? entry.source,
      });
      if (!ageBucket) continue;

      const outcome =
        entry.outcome ?? (entry.collapsed ? "collapsed" : "stable");
      const collapsed = outcome === "collapsed";
      const dead = outcome === "dead";
      const failed =
        typeof entry.failed === "boolean" ? entry.failed : collapsed || dead;
      const migrated = outcome === "migrated";
      const stable = outcome === "stable";

      byToken.set(entry.tokenAddress, {
        ageBucket,
        collapsed,
        dead,
        failed,
        migrated,
        stable,
      });
    }
  }

  const allItems = [...byToken.values()];
  const buckets: AgeCohortBaseline[] = AGE_COHORTS.map((ageBucket) => {
    const items = allItems.filter((i) => i.ageBucket === ageBucket);
    const effectiveSampleSize = items.length;
    const collapsed = items.filter((i) => i.collapsed).length;
    const dead = items.filter((i) => i.dead).length;
    const failed = items.filter((i) => i.failed).length;
    const migrated = items.filter((i) => i.migrated).length;
    const stable = items.filter((i) => i.stable).length;
    const surviving = effectiveSampleSize - failed;
    const failureRate =
      effectiveSampleSize > 0
        ? Number((failed / effectiveSampleSize).toFixed(4))
        : null;
    const failureRatePercent =
      failureRate !== null ? Number((failureRate * 100).toFixed(2)) : null;

    return {
      ageBucket,
      effectiveSampleSize,
      collapsed,
      dead,
      failed,
      migrated,
      stable,
      surviving,
      failureRate,
      failureRatePercent,
      lowSampleWarning:
        effectiveSampleSize > 0 && (failed < 20 || surviving < 20),
    };
  });

  const effectiveSampleSize = allItems.length;
  const totalFailed = allItems.filter((i) => i.failed).length;
  const totalSurviving = effectiveSampleSize - totalFailed;

  const baselines: BaselinesFile = {
    generatedAt: nowFn().toISOString(),
    snapshotsUsed: [...snapshotsUsed].sort(),
    comparisonsUsed,
    effectiveSampleSize,
    totalFailed,
    totalSurviving,
    lowSampleWarning:
      effectiveSampleSize > 0 && (totalFailed < 20 || totalSurviving < 20),
    buckets,
  };

  fs.writeFileSync(outputFile, JSON.stringify(baselines, null, 2), "utf8");
  return baselines;
}

export function loadBaselines(filePath = DEFAULT_BASELINES_FILE): BaselinesFile | null {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as BaselinesFile;
  } catch {
    return null;
  }
}

export function lookupAgeBaseline(
  baselines: BaselinesFile | null | undefined,
  input: { tokenAgeDays?: number | null; dailyCandleCount7d?: number | null }
): AgeCohortBaseline | null {
  if (!baselines) return null;
  const cohort = classifyAgeBucket(input);
  if (!cohort) return null;
  return baselines.buckets.find((b) => b.ageBucket === cohort) ?? null;
}

export function formatBaselinesTable(baselines: BaselinesFile): string {
  const headers = [
    "AgeBucket",
    "EffN",
    "Collapsed",
    "Dead",
    "Failed",
    "Surviving",
    "FailureRate",
    "Note",
  ];
  const rows = baselines.buckets.map((b) => [
    b.ageBucket,
    String(b.effectiveSampleSize),
    String(b.collapsed),
    String(b.dead),
    String(b.failed),
    String(b.surviving),
    b.failureRatePercent !== null ? `${b.failureRatePercent.toFixed(1)}%` : "N/A",
    b.effectiveSampleSize === 0
      ? "no data"
      : b.lowSampleWarning
        ? "WARN <20 fail/surv"
        : "ok",
  ]);

  const widths = headers.map((h, idx) =>
    Math.max(h.length, ...rows.map((r) => r[idx].length))
  );
  const fmtRow = (cols: string[]) =>
    cols.map((c, idx) => c.padEnd(widths[idx])).join(" | ");
  const sep = widths.map((w) => "-".repeat(w)).join("-+-");

  const lines = [
    `Baselines generated: ${baselines.generatedAt}`,
    `Effective sample size: N = ${baselines.effectiveSampleSize} (failed=${baselines.totalFailed}, surviving=${baselines.totalSurviving})`,
    ...(baselines.lowSampleWarning
      ? [
          `WARNING: Low overall sample size (<20 failed or <20 surviving: failed=${baselines.totalFailed}, surviving=${baselines.totalSurviving}).`,
        ]
      : []),
    "",
    fmtRow(headers),
    sep,
    ...rows.map(fmtRow),
  ];

  const warnBuckets = baselines.buckets.filter((b) => b.lowSampleWarning);
  if (warnBuckets.length > 0) {
    lines.push("");
    lines.push(
      `WARNING: Low sample size (<20 failures or <20 survivors) in cohort(s): ${warnBuckets
        .map((b) => `${b.ageBucket} (fail=${b.failed}, surv=${b.surviving})`)
        .join(", ")}`
    );
  }

  return lines.join("\n");
}
