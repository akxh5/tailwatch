import { Warning } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useState } from "react";
import type { AgeCohortBaseline, DecileMetrics } from "../types";
import { FormattedNumber } from "./FormattedNumber";

export function CohortFailureChart({
  buckets,
  compact = false,
}: {
  buckets: AgeCohortBaseline[];
  compact?: boolean;
}) {
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);

  if (buckets.length === 0) return null;

  const active = buckets.find((b) => b.ageBucket === hoveredBucket) ?? buckets[0];

  return (
    <div className="space-y-4 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-base)]">
            Failure Rate by Age Cohort
          </h3>
          {!compact ? (
            <p className="mt-0.5 text-xs text-[var(--tw-fg-muted)]">
              Hatched bars mark low-sample cohorts (&lt;20 failures or survivors).
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-elevated)] px-2 py-1 text-[var(--tw-fg-secondary)]">
            Cohort <strong className="text-[var(--tw-accent-text)]">{active.ageBucket}</strong>:{" "}
            <FormattedNumber value={active.failureRatePercent} type="percent" /> (n=
            {active.effectiveSampleSize})
          </span>
          {!compact && active.lowSampleWarning ? (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[2px] border border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] px-2 py-1 text-[11px] font-semibold text-[var(--tw-risk-moderate-text)]">
              <Warning size={12} weight="bold" aria-hidden="true" />
              <span>WARN &lt;20</span>
            </span>
          ) : null}
        </div>
      </div>

      <div
        className={compact ? "space-y-2" : "space-y-3"}
        role="img"
        aria-label="Bar chart of empirical failure rates across token age cohorts"
      >
        {buckets.map((bucket, idx) => {
          const pct = bucket.failureRatePercent ?? 0;
          const barWidth =
            bucket.failureRatePercent === null || pct <= 0
              ? 0
              : Math.max(1.5, Math.min(100, pct));
          const color =
            bucket.failureRatePercent === null
              ? "var(--tw-fg-muted)"
              : pct >= 50
                ? "var(--tw-risk-critical-hex)"
                : pct >= 25
                  ? "var(--tw-risk-moderate-hex)"
                  : "var(--tw-risk-low-hex)";

          return (
            <button
              key={bucket.ageBucket}
              type="button"
              onMouseEnter={() => setHoveredBucket(bucket.ageBucket)}
              onFocus={() => setHoveredBucket(bucket.ageBucket)}
              className="block w-full rounded-[3px] p-1 text-left transition-colors hover:bg-[var(--tw-bg-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono">
                  <span className="w-20 shrink-0 font-semibold text-[var(--tw-fg-base)]">
                    {bucket.ageBucket}
                  </span>
                  <span className="whitespace-nowrap tabular-nums text-[var(--tw-fg-muted)]">
                    n={bucket.effectiveSampleSize} ({bucket.failed}F/{bucket.surviving}S)
                  </span>
                  {!compact && bucket.lowSampleWarning ? (
                    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[2px] border border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--tw-risk-moderate-text)]">
                      LOW SAMPLE &lt;20
                    </span>
                  ) : null}
                </div>
                <span className="shrink-0 font-mono font-bold tabular-nums text-[var(--tw-fg-base)]">
                  {bucket.failureRatePercent !== null ? (
                    <FormattedNumber value={bucket.failureRatePercent} type="percent" />
                  ) : (
                    "N/A"
                  )}
                </span>
              </div>

              <div
                className={`relative w-full overflow-hidden rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-base)] ${
                  compact ? "h-3" : "h-5"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-[var(--tw-track-tick)]"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-[var(--tw-track-tick)]"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-[var(--tw-track-tick)]"
                />

                {bucket.failureRatePercent !== null && barWidth > 0 ? (
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.5, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full"
                    style={{
                      width: `${barWidth}%`,
                      transformOrigin: "left",
                      backgroundColor: color,
                      backgroundImage:
                        !compact && bucket.lowSampleWarning
                          ? "repeating-linear-gradient(-45deg, transparent, transparent 5px, var(--tw-hatch) 5px, var(--tw-hatch) 10px)"
                          : undefined,
                    }}
                  />
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DecileCalibrationChart({ deciles }: { deciles: DecileMetrics[] }) {
  const [selectedIdx, setSelectedIdx] = useState<number>(0);

  if (deciles.length === 0) return null;

  const active = deciles[selectedIdx] ?? deciles[0];
  const maxCount = Math.max(1, ...deciles.map((d) => d.count));

  return (
    <div className="space-y-4 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-base)]">
            Score Decile Failure Rate &amp; Sample Volume
          </h3>
          <p className="mt-0.5 text-xs text-[var(--tw-fg-muted)]">
            Bars show observed failed% per score decile; hatched fills warn when decile sample n &lt; 20.
          </p>
        </div>

        <div className="rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-elevated)] px-2.5 py-1 font-mono text-xs text-[var(--tw-fg-secondary)]">
          Decile <strong className="text-[var(--tw-accent-text)]">{active.decile}</strong>: failed{" "}
          <FormattedNumber value={active.failedRatePercent} type="percent" /> ({active.failed}/
          {active.count}, collapse={active.collapsed}, dead={active.dead})
        </div>
      </div>

      <div
        className="grid grid-cols-5 gap-2 pt-2 sm:grid-cols-10"
        role="img"
        aria-label="Column chart of score decile failure rates"
      >
        {deciles.map((d, idx) => {
          const pct = d.failedRatePercent ?? 0;
          const heightPct = d.failedRatePercent !== null && pct > 0 ? Math.max(4, Math.min(100, pct)) : 0;
          const isLow = d.count < 20;
          const isSelected = idx === selectedIdx;
          const color =
            d.count === 0
              ? "var(--tw-fg-muted)"
              : pct >= 60
                ? "var(--tw-risk-critical-hex)"
                : pct >= 35
                  ? "var(--tw-risk-high-hex)"
                  : pct >= 15
                    ? "var(--tw-risk-moderate-hex)"
                    : "var(--tw-risk-low-hex)";

          return (
            <button
              key={d.decile}
              type="button"
              onMouseEnter={() => setSelectedIdx(idx)}
              onFocus={() => setSelectedIdx(idx)}
              onClick={() => setSelectedIdx(idx)}
              className={`group flex flex-col items-center rounded-[3px] border p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] ${
                isSelected
                  ? "border-[var(--tw-accent-border)] bg-[var(--tw-bg-elevated)]"
                  : "border-transparent hover:border-[var(--tw-border-subtle)] hover:bg-[var(--tw-bg-hover)]"
              }`}
            >
              <span className="font-mono text-[10px] font-semibold tabular-nums text-[var(--tw-fg-secondary)]">
                {d.failedRatePercent !== null ? `${Math.round(pct)}%` : "N/A"}
              </span>

              <div className="relative mt-1.5 flex h-28 w-full items-end justify-center rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-base)] p-1">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[var(--tw-track-tick)]"
                />
                {d.count > 0 && heightPct > 0 ? (
                  <motion.div
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.45, delay: idx * 0.03, ease: [0.16, 1, 0.3, 1] }}
                    style={{
                      height: `${heightPct}%`,
                      transformOrigin: "bottom",
                      backgroundColor: color,
                      backgroundImage: isLow
                        ? "repeating-linear-gradient(-45deg, transparent, transparent 4px, var(--tw-hatch) 4px, var(--tw-hatch) 8px)"
                        : undefined,
                    }}
                    className="w-full rounded-[1px]"
                  />
                ) : null}
              </div>

              <span className="mt-1.5 font-mono text-[10px] font-semibold text-[var(--tw-fg-base)]">
                {d.decile}
              </span>
              <span className="font-mono text-[9px] tabular-nums text-[var(--tw-fg-muted)]">
                n={d.count}
                {isLow ? "*" : ""}
              </span>
              <span
                aria-hidden="true"
                className="mt-1 block h-0.5 rounded-[1px]"
                style={{
                  width: `${Math.max(12, Math.round((d.count / maxCount) * 100))}%`,
                  backgroundColor: "var(--tw-accent)",
                  opacity: 0.55,
                }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
