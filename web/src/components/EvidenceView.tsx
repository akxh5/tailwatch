import { ChartBar, Warning } from "@phosphor-icons/react";
import { useState } from "react";
import type { StudyResponse } from "../types";
import { CohortFailureChart, DecileCalibrationChart } from "./EvidenceCharts";
import { FormattedNumber } from "./FormattedNumber";
import { EmptyState, ErrorState, LoadingSkeleton } from "./StatePanels";

interface EvidenceViewProps {
  study: StudyResponse | null;
  loading: boolean;
  wakingServer: boolean;
  error: { code?: string; message: string } | null;
  onRetry: () => void;
}

export function EvidenceView({
  study,
  loading,
  wakingServer,
  error,
  onRetry,
}: EvidenceViewProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);

  if (loading && !study) {
    return (
      <LoadingSkeleton
        rows={6}
        label="Loading empirical validation tables"
        notice={wakingServer ? "Waking the server, this can take up to a minute..." : null}
      />
    );
  }

  if (!loading && error) {
    return <ErrorState code={error.code} message={error.message} onRetry={onRetry} />;
  }

  if (!study) {
    return (
      <EmptyState
        title="No validation evidence available"
        description="Run snapshot comparisons and baselines generation on the backend to populate /api/study."
        actionLabel="Retry"
        onAction={onRetry}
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
      {/* Prominent Low-Sample Warnings preserved upfront */}
      {lowSampleBuckets.length > 0 || activeHasLowSample ? (
        <div
          role="note"
          aria-label="Low sample size statistical warning"
          className="rounded-[4px] border-2 border-amber-500/50 bg-[#261A07] p-4 text-amber-100 space-y-2"
        >
          <div className="flex items-start gap-2.5">
            <Warning
              size={20}
              weight="bold"
              aria-hidden="true"
              className="mt-0.5 shrink-0 text-[#FBBF24]"
            />
            <div className="space-y-1">
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#FBBF24]">
                Low-Sample Warning (&lt;20 Failures or &lt;20 Survivors)
              </h2>
              <p className="max-w-[75ch] text-sm text-amber-100/90">
                Statistical metrics in cohorts or comparisons with fewer than 20 failures or 20 survivors carry wide confidence intervals. Scoring weights remain frozen until mid-age outcome resolution completes.
              </p>
              {lowSampleBuckets.length > 0 ? (
                <p className="font-mono text-xs text-amber-200/90">
                  Flagged cohorts:{" "}
                  {lowSampleBuckets
                    .map((b) => `${b.ageBucket} (fail=${b.failed}, surv=${b.surviving})`)
                    .join(" / ")}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Empirical Baseline Chart & Table by Age Cohort */}
      <section aria-labelledby="baselines-heading" className="watchtower-bezel">
        <div className="watchtower-core space-y-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="baselines-heading" className="text-lg font-bold tracking-tight text-[#ECF1F8]">
                Empirical Failure Baselines by Age Cohort
              </h2>
              {baselines ? (
                <p className="mt-0.5 font-mono text-xs text-slate-400">
                  Effective sample size: N = {baselines.effectiveSampleSize} (failed=
                  {baselines.totalFailed}, surviving={baselines.totalSurviving})
                </p>
              ) : null}
            </div>
            {baselines?.generatedAt ? (
              <span className="font-mono text-xs text-slate-400">
                Generated {new Date(baselines.generatedAt).toLocaleString()}
              </span>
            ) : null}
          </div>

          {baselines && baselines.buckets.length > 0 ? (
            <>
              <CohortFailureChart buckets={baselines.buckets} />

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-[#0C1017] font-mono text-[11px] uppercase tracking-wider text-slate-400">
                      <th scope="col" className="px-3 py-2.5">Age Cohort</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Eff. N</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Collapsed</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Dead</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Failed</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Surviving</th>
                      <th scope="col" className="px-3 py-2.5 text-right">Failure Rate</th>
                      <th scope="col" className="px-3 py-2.5">Sample Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {baselines.buckets.map((bucket) => (
                      <tr key={bucket.ageBucket} className="hover:bg-white/[0.02]">
                        <td className="px-3 py-2.5 font-mono font-semibold text-[#ECF1F8]">
                          {bucket.ageBucket}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {bucket.effectiveSampleSize}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {bucket.collapsed}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {bucket.dead}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#ECF1F8]">
                          {bucket.failed}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {bucket.surviving}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[#ECF1F8]">
                          <FormattedNumber value={bucket.failureRatePercent} type="percent" />
                        </td>
                        <td className="px-3 py-2.5">
                          {bucket.lowSampleWarning ? (
                            <span className="inline-flex items-center gap-1 rounded-[2px] border border-amber-500/40 bg-[#261A07] px-2 py-0.5 font-mono text-xs font-semibold text-[#FBBF24]">
                              <Warning size={12} weight="bold" aria-hidden="true" />
                              <span>WARN &lt;20</span>
                            </span>
                          ) : (
                            <span className="rounded-[2px] border border-[#155E3F] bg-[#092217] px-2 py-0.5 font-mono text-xs font-semibold text-[#4ADE80]">
                              Adequate
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState
              title="No baselines computed"
              description="Run tailwatch baselines after snapshot comparison files are generated."
            />
          )}
        </div>
      </section>

      {/* Decile & Cutoff Chart + Tables */}
      {activeMetrics ? (
        <section aria-labelledby="decile-heading" className="watchtower-bezel scroll-mt-20">
          <div className="watchtower-core space-y-5 p-5">
            <div className="flex flex-col gap-3 border-b border-white/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ChartBar size={18} weight="bold" aria-hidden="true" className="text-[#10F4A1]" />
                  <h2 id="decile-heading" className="text-lg font-bold tracking-tight text-[#ECF1F8]">
                    Score Decile &amp; Cutoff Calibration ({activeMetrics.target})
                  </h2>
                </div>
                <p className="font-mono text-xs text-slate-400">
                  Compare: {activeMetrics.compareFile} / Elapsed: {activeMetrics.elapsedHours ?? "--"}h / Effective N ={" "}
                  {activeMetrics.evaluatedCount}/{activeMetrics.totalInCompare}
                </p>
              </div>

              {comparisons.length > 1 ? (
                <div className="flex items-center gap-2">
                  <label htmlFor="compare-select" className="font-mono text-xs font-medium text-slate-400">
                    Run:
                  </label>
                  <select
                    id="compare-select"
                    value={selectedIdx}
                    onChange={(e) => setSelectedIdx(Number(e.target.value))}
                    className="rounded-[3px] border border-white/15 bg-[#0C1017] px-2.5 py-1.5 font-mono text-xs text-[#ECF1F8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1]"
                  >
                    {comparisons.map((cmp, idx) => (
                      <option key={cmp.compareFile} value={idx}>
                        {cmp.compareFile.replace(/^comparisons\//, "")} (N={cmp.evaluatedCount},{" "}
                        {cmp.elapsedHours ?? "?"}h)
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>

            {activeHasLowSample ? (
              <div
                role="note"
                className="flex items-center gap-2 rounded-[3px] border border-amber-500/40 bg-[#261A07] px-3 py-2 font-mono text-xs font-medium text-[#FBBF24]"
              >
                <Warning size={15} weight="bold" aria-hidden="true" className="shrink-0" />
                <span>
                  Low sample warning in this comparison run (failed={activeMetrics.failedCount}, surviving=
                  {activeMetrics.evaluatedCount - activeMetrics.failedCount}).
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3">
                <div className="font-mono text-[11px] uppercase text-slate-400">Failed Overall</div>
                <div className="mt-1 text-lg font-bold text-[#ECF1F8]">
                  <FormattedNumber value={activeMetrics.overallFailedRatePercent} type="percent" />
                </div>
              </div>
              <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3">
                <div className="font-mono text-[11px] uppercase text-slate-400">Collapsed</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[#F87171]">
                  {activeMetrics.collapsedCount}
                </div>
              </div>
              <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3">
                <div className="font-mono text-[11px] uppercase text-slate-400">Dead</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[#FB923C]">
                  {activeMetrics.deadCount}
                </div>
              </div>
              <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3">
                <div className="font-mono text-[11px] uppercase text-slate-400">Migrated</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[#FBBF24]">
                  {activeMetrics.migratedCount}
                </div>
              </div>
              <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3">
                <div className="font-mono text-[11px] uppercase text-slate-400">Stable</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[#4ADE80]">
                  {activeMetrics.stableCount}
                </div>
              </div>
            </div>

            <DecileCalibrationChart deciles={activeMetrics.deciles} />

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 bg-[#0C1017] font-mono text-[11px] uppercase tracking-wider text-slate-400">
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
                <tbody className="divide-y divide-white/8">
                  {activeMetrics.deciles.map((d) => (
                    <tr key={d.decile} className="hover:bg-white/[0.02]">
                      <td className="px-3 py-2 font-mono font-semibold text-[#ECF1F8]">{d.decile}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">{d.count}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">{d.collapsed}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">{d.dead}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#ECF1F8]">{d.failed}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">{d.migrated}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">{d.stable}</td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        <FormattedNumber value={d.collapseRatePercent} type="percent" />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[#ECF1F8]">
                        <FormattedNumber value={d.failedRatePercent} type="percent" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2.5 pt-2">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300">
                Precision &amp; Recall by Score Cutoff
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-[#0C1017] font-mono text-[11px] uppercase tracking-wider text-slate-400">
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
                  <tbody className="divide-y divide-white/8">
                    {activeMetrics.cutoffs.map((c) => (
                      <tr key={c.cutoff} className="hover:bg-white/[0.02]">
                        <td className="px-3 py-2 font-mono font-semibold text-[#ECF1F8]">
                          &gt;= {c.cutoff}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">
                          {c.predictedPositive}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">
                          {c.tp}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">
                          {c.fp}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">
                          {c.fn}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">
                          {c.tn}
                        </td>
                        <td className="px-3 py-2 text-right text-[#ECF1F8]">
                          <FormattedNumber value={c.precisionPercent} type="percent" />
                        </td>
                        <td className="px-3 py-2 text-right text-[#ECF1F8]">
                          <FormattedNumber value={c.recallPercent} type="percent" />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">
                          {c.f1 !== null ? c.f1.toFixed(3) : "--"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
