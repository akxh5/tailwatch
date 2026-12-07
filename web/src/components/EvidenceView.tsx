import { ChartBar, Warning } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { ApiClientError, fetchStudyEvidence } from "../lib/api";
import type { StudyResponse } from "../types";
import { FormattedNumber } from "./FormattedNumber";
import { EmptyState, ErrorState, LoadingSkeleton } from "./StatePanels";

export function EvidenceView() {
  const [study, setStudy] = useState<StudyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const loadStudy = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchStudyEvidence();
      setStudy(data);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({
          code: "NETWORK_ERROR",
          message: err instanceof Error ? err.message : "Failed to load study evidence.",
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStudy();
  }, [loadStudy]);

  if (loading && !study) {
    return <LoadingSkeleton rows={6} label="Loading empirical validation tables" />;
  }

  if (!loading && error) {
    return <ErrorState code={error.code} message={error.message} onRetry={() => void loadStudy()} />;
  }

  if (!study) {
    return (
      <EmptyState
        title="No validation evidence available"
        description="Run snapshot comparisons and baselines generation on the backend to populate /api/study."
        actionLabel="Retry"
        onAction={() => void loadStudy()}
      />
    );
  }

  const baselines = study.baselines;
  const comparisons = study.latestComparisons ?? [];
  const activeMetrics = comparisons[selectedIdx] ?? study.latestMetrics;
  const lowSampleBuckets = (baselines?.buckets ?? []).filter((b) => b.lowSampleWarning);
  const activeHasLowSample =
    activeMetrics !== null &&
    (activeMetrics.failedCount < 20 ||
      activeMetrics.evaluatedCount - activeMetrics.failedCount < 20);

  return (
    <div className="space-y-6">
      {/* Prominent Low-Sample Warnings */}
      {lowSampleBuckets.length > 0 || activeHasLowSample ? (
        <div
          role="note"
          aria-label="Low sample size statistical warning"
          className="rounded-lg border-2 border-amber-400 bg-amber-50 p-4 text-amber-950 space-y-2"
        >
          <div className="flex items-start gap-2.5">
            <Warning size={20} weight="bold" aria-hidden="true" className="mt-0.5 shrink-0 text-amber-800" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-amber-950">
                Low-Sample Warning (&lt;20 Failures or &lt;20 Survivors)
              </h2>
              <p className="text-sm text-amber-900 max-w-[75ch]">
                Statistical metrics in cohorts or comparisons with fewer than 20 failures or 20 survivors carry wide confidence intervals. Scoring weights remain frozen until mid-age outcome resolution completes.
              </p>
              {lowSampleBuckets.length > 0 ? (
                <p className="font-mono text-xs text-amber-900">
                  Flagged cohorts:{" "}
                  {lowSampleBuckets
                    .map((b) => `${b.ageBucket} (fail=${b.failed}, surv=${b.surviving})`)
                    .join(" · ")}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Empirical Baseline Table by Age Cohort */}
      <section
        aria-labelledby="baselines-heading"
        className="rounded-lg border border-stone-200 bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="baselines-heading" className="text-base font-semibold text-stone-900">
              Empirical Failure Baselines by Age Cohort
            </h2>
            {baselines ? (
              <p className="mt-0.5 font-mono text-xs text-stone-600">
                Effective sample size: N = {baselines.effectiveSampleSize} (failed={baselines.totalFailed}, surviving={baselines.totalSurviving})
              </p>
            ) : null}
          </div>
          {baselines?.generatedAt ? (
            <span className="font-mono text-xs text-stone-500">
              Generated {new Date(baselines.generatedAt).toLocaleString()}
            </span>
          ) : null}
        </div>

        {baselines && baselines.buckets.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
                  <th scope="col" className="px-3 py-2.5">Age Cohort</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Eff. N</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Collapsed</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Dead</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Failed</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Surviving</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Failure Rate</th>
                  <th scope="col" className="px-3 py-2.5">Sample Warning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {baselines.buckets.map((bucket) => (
                  <tr key={bucket.ageBucket}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-stone-900">
                      {bucket.ageBucket}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-800">
                      {bucket.effectiveSampleSize}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-700">
                      {bucket.collapsed}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-700">
                      {bucket.dead}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-stone-900">
                      {bucket.failed}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-stone-800">
                      {bucket.surviving}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold text-stone-900">
                      <FormattedNumber value={bucket.failureRatePercent} type="percent" />
                    </td>
                    <td className="px-3 py-2.5">
                      {bucket.lowSampleWarning ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                          <Warning size={12} weight="bold" aria-hidden="true" />
                          <span>WARN &lt;20</span>
                        </span>
                      ) : (
                        <span className="text-xs text-emerald-800 font-medium">Adequate</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="No baselines computed"
            description="Run tailwatch baselines after snapshot comparison files are generated."
          />
        )}
      </section>

      {/* Decile & Cutoff Tables */}
      {activeMetrics ? (
        <section
          aria-labelledby="decile-heading"
          className="rounded-lg border border-stone-200 bg-white p-5 space-y-5"
        >
          <div className="flex flex-col gap-3 border-b border-stone-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ChartBar size={18} weight="bold" aria-hidden="true" className="text-teal-700" />
                <h2 id="decile-heading" className="text-base font-semibold text-stone-900">
                  Score Decile &amp; Cutoff Calibration ({activeMetrics.target})
                </h2>
              </div>
              <p className="font-mono text-xs text-stone-600">
                Compare: {activeMetrics.compareFile} · Elapsed: {activeMetrics.elapsedHours ?? "--"}h · Effective N = {activeMetrics.evaluatedCount}/{activeMetrics.totalInCompare}
              </p>
            </div>

            {comparisons.length > 1 ? (
              <div className="flex items-center gap-2">
                <label htmlFor="compare-select" className="text-xs font-medium text-stone-600">
                  Run:
                </label>
                <select
                  id="compare-select"
                  value={selectedIdx}
                  onChange={(e) => setSelectedIdx(Number(e.target.value))}
                  className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 font-mono text-xs text-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                >
                  {comparisons.map((cmp, idx) => (
                    <option key={cmp.compareFile} value={idx}>
                      {cmp.compareFile.replace(/^comparisons\//, "")} (N={cmp.evaluatedCount}, {cmp.elapsedHours ?? "?"}h)
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          {activeHasLowSample ? (
            <div
              role="note"
              className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950"
            >
              <Warning size={15} weight="bold" aria-hidden="true" className="shrink-0 text-amber-800" />
              <span>
                Low sample warning in this comparison run (failed={activeMetrics.failedCount}, surviving={activeMetrics.evaluatedCount - activeMetrics.failedCount}).
              </span>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Failed Overall</div>
              <div className="mt-0.5 text-base font-bold text-stone-900">
                <FormattedNumber value={activeMetrics.overallFailedRatePercent} type="percent" />
              </div>
            </div>
            <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Collapsed</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-stone-900">
                {activeMetrics.collapsedCount}
              </div>
            </div>
            <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Dead</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-stone-900">
                {activeMetrics.deadCount}
              </div>
            </div>
            <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Migrated</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-stone-900">
                {activeMetrics.migratedCount}
              </div>
            </div>
            <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
              <div className="text-xs text-stone-500">Stable</div>
              <div className="mt-0.5 font-mono tabular-nums text-base font-semibold text-stone-900">
                {activeMetrics.stableCount}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
                  <th scope="col" className="px-3 py-2.5">Score Decile</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Count</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Collapsed</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Dead</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Failed</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Migrated</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Stable</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Collapse%</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Failed%</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {activeMetrics.deciles.map((d) => (
                  <tr key={d.decile}>
                    <td className="px-3 py-2 font-mono font-semibold text-stone-900">{d.decile}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{d.count}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{d.collapsed}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{d.dead}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums font-medium">{d.failed}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{d.migrated}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{d.stable}</td>
                    <td className="px-3 py-2 text-right">
                      <FormattedNumber value={d.collapseRatePercent} type="percent" />
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">
                      <FormattedNumber value={d.failedRatePercent} type="percent" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2 pt-2">
            <h3 className="text-sm font-semibold text-stone-900">
              Precision &amp; Recall by Score Cutoff
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
                    <th scope="col" className="px-3 py-2.5">Cutoff</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Pred Pos</th>
                    <th scope="col" className="px-3 py-2.5 text-right">TP</th>
                    <th scope="col" className="px-3 py-2.5 text-right">FP</th>
                    <th scope="col" className="px-3 py-2.5 text-right">FN</th>
                    <th scope="col" className="px-3 py-2.5 text-right">TN</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Precision</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Recall</th>
                    <th scope="col" className="px-3 py-2.5 text-right">F1</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {activeMetrics.cutoffs.map((c) => (
                    <tr key={c.cutoff}>
                      <td className="px-3 py-2 font-mono font-semibold text-stone-900">&gt;= {c.cutoff}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{c.predictedPositive}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{c.tp}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{c.fp}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{c.fn}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{c.tn}</td>
                      <td className="px-3 py-2 text-right">
                        <FormattedNumber value={c.precisionPercent} type="percent" />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <FormattedNumber value={c.recallPercent} type="percent" />
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {c.f1 !== null ? c.f1.toFixed(3) : "--"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
