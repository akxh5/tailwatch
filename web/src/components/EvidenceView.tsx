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
      {/* Prominent Low-Sample Warnings kept visible upfront */}
      {lowSampleBuckets.length > 0 || activeHasLowSample ? (
        <div
          role="note"
          aria-label="Low sample size statistical warning"
          className="rounded-[4px] border-2 border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] p-4 text-[var(--tw-risk-moderate-text)] space-y-2"
        >
          <div className="flex items-start gap-2.5">
            <Warning
              size={20}
              weight="bold"
              aria-hidden="true"
              className="mt-0.5 shrink-0"
            />
            <div className="space-y-1">
              <h2 className="font-mono text-xs font-bold uppercase tracking-wider">
                Low-Sample Warning (&lt;20 Failures or &lt;20 Survivors)
              </h2>
              <p className="max-w-[75ch] text-sm text-[var(--tw-fg-base)]">
                Statistical metrics in cohorts or comparisons with fewer than 20 failures or 20 survivors carry wide confidence intervals. Scoring weights remain frozen until mid-age outcome resolution completes.
              </p>
              {lowSampleBuckets.length > 0 ? (
                <p className="font-mono text-xs text-[var(--tw-risk-moderate-text)]">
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
              <h2 id="baselines-heading" className="text-lg font-bold tracking-tight text-[var(--tw-fg-base)]">
                Empirical Failure Baselines by Age Cohort
              </h2>
              {baselines ? (
                <p className="mt-0.5 font-mono text-xs text-[var(--tw-fg-muted)]">
                  Effective sample size: N = {baselines.effectiveSampleSize} (failed=
                  {baselines.totalFailed}, surviving={baselines.totalSurviving})
                </p>
              ) : null}
            </div>
            {baselines?.generatedAt ? (
              <span className="font-mono text-xs text-[var(--tw-fg-muted)]">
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
                    <tr className="border-b border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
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
                  <tbody className="divide-y divide-[var(--tw-border-subtle)]">
                    {baselines.buckets.map((bucket) => (
                      <tr key={bucket.ageBucket} className="hover:bg-[var(--tw-bg-hover)]">
                        <td className="px-3 py-2.5 font-mono font-semibold text-[var(--tw-fg-base)]">
                          {bucket.ageBucket}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {bucket.effectiveSampleSize}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {bucket.collapsed}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {bucket.dead}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[var(--tw-fg-base)]">
                          {bucket.failed}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {bucket.surviving}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-[var(--tw-fg-base)]">
                          <FormattedNumber value={bucket.failureRatePercent} type="percent" />
                        </td>
                        <td className="px-3 py-2.5">
                          {bucket.lowSampleWarning ? (
                            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[2px] border border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--tw-risk-moderate-text)]">
                              <Warning size={12} weight="bold" aria-hidden="true" />
                              <span>WARN &lt;20</span>
                            </span>
                          ) : (
                            <span className="inline-flex shrink-0 whitespace-nowrap rounded-[2px] border border-[var(--tw-risk-low-border)] bg-[var(--tw-risk-low-bg)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--tw-risk-low-text)]">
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
            <div className="flex flex-col gap-3 border-b border-[var(--tw-border-subtle)] pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ChartBar size={18} weight="bold" aria-hidden="true" className="text-[var(--tw-accent-text)]" />
                  <h2 id="decile-heading" className="text-lg font-bold tracking-tight text-[var(--tw-fg-base)]">
                    Score Decile &amp; Cutoff Calibration ({activeMetrics.target})
                  </h2>
                </div>
                <p className="font-mono text-xs text-[var(--tw-fg-muted)]">
                  Compare: {activeMetrics.compareFile} / Elapsed: {activeMetrics.elapsedHours ?? "--"}h / Effective N ={" "}
                  {activeMetrics.evaluatedCount}/{activeMetrics.totalInCompare}
                </p>
              </div>

              {comparisons.length > 1 ? (
                <div className="flex items-center gap-2">
                  <label htmlFor="compare-select" className="font-mono text-xs font-medium text-[var(--tw-fg-muted)]">
                    Run:
                  </label>
                  <select
                    id="compare-select"
                    value={selectedIdx}
                    onChange={(e) => setSelectedIdx(Number(e.target.value))}
                    className="rounded-[3px] border border-[var(--tw-border-strong)] bg-[var(--tw-bg-recessed)] px-2.5 py-1.5 font-mono text-xs text-[var(--tw-fg-base)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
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
                className="flex items-center gap-2 rounded-[3px] border border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] px-3 py-2 font-mono text-xs font-medium text-[var(--tw-risk-moderate-text)]"
              >
                <Warning size={15} weight="bold" aria-hidden="true" className="shrink-0" />
                <span>
                  Low sample warning in this comparison run (failed={activeMetrics.failedCount}, surviving=
                  {activeMetrics.evaluatedCount - activeMetrics.failedCount}).
                </span>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3">
                <div className="font-mono text-[11px] uppercase text-[var(--tw-fg-muted)]">Failed Overall</div>
                <div className="mt-1 text-lg font-bold text-[var(--tw-fg-base)]">
                  <FormattedNumber value={activeMetrics.overallFailedRatePercent} type="percent" />
                </div>
              </div>
              <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3">
                <div className="font-mono text-[11px] uppercase text-[var(--tw-fg-muted)]">Collapsed</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--tw-risk-critical-text)]">
                  {activeMetrics.collapsedCount}
                </div>
              </div>
              <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3">
                <div className="font-mono text-[11px] uppercase text-[var(--tw-fg-muted)]">Dead</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--tw-risk-high-text)]">
                  {activeMetrics.deadCount}
                </div>
              </div>
              <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3">
                <div className="font-mono text-[11px] uppercase text-[var(--tw-fg-muted)]">Migrated</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--tw-risk-moderate-text)]">
                  {activeMetrics.migratedCount}
                </div>
              </div>
              <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3">
                <div className="font-mono text-[11px] uppercase text-[var(--tw-fg-muted)]">Stable</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-bold text-[var(--tw-risk-low-text)]">
                  {activeMetrics.stableCount}
                </div>
              </div>
            </div>

            <DecileCalibrationChart deciles={activeMetrics.deciles} />

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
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
                <tbody className="divide-y divide-[var(--tw-border-subtle)]">
                  {activeMetrics.deciles.map((d) => (
                    <tr key={d.decile} className="hover:bg-[var(--tw-bg-hover)]">
                      <td className="px-3 py-2 font-mono font-semibold text-[var(--tw-fg-base)]">{d.decile}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">{d.count}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">{d.collapsed}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">{d.dead}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[var(--tw-fg-base)]">{d.failed}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">{d.migrated}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">{d.stable}</td>
                      <td className="px-3 py-2 text-right text-[var(--tw-fg-secondary)]">
                        <FormattedNumber value={d.collapseRatePercent} type="percent" />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[var(--tw-fg-base)]">
                        <FormattedNumber value={d.failedRatePercent} type="percent" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2.5 pt-2">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]">
                Precision &amp; Recall by Score Cutoff
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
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
                  <tbody className="divide-y divide-[var(--tw-border-subtle)]">
                    {activeMetrics.cutoffs.map((c) => (
                      <tr key={c.cutoff} className="hover:bg-[var(--tw-bg-hover)]">
                        <td className="px-3 py-2 font-mono font-semibold text-[var(--tw-fg-base)]">
                          &gt;= {c.cutoff}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {c.predictedPositive}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {c.tp}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {c.fp}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {c.fn}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                          {c.tn}
                        </td>
                        <td className="px-3 py-2 text-right text-[var(--tw-fg-base)]">
                          <FormattedNumber value={c.precisionPercent} type="percent" />
                        </td>
                        <td className="px-3 py-2 text-right text-[var(--tw-fg-base)]">
                          <FormattedNumber value={c.recallPercent} type="percent" />
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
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
