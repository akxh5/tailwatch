import { Warning } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useState } from "react";
import type { AgeCohortBaseline, DecileMetrics } from "../types";
import { FormattedNumber } from "./FormattedNumber";

export function CohortFailureChart({ buckets }: { buckets: AgeCohortBaseline[] }) {
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);

  if (buckets.length === 0) return null;

  const active =
    buckets.find((b) => b.ageBucket === hoveredBucket) ?? buckets[0];

  return (
    <div className="space-y-4 rounded-[4px] border border-white/10 bg-[#0C1017] p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#ECF1F8]">
            Failure Rate by Age Cohort
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Hatched bars mark low-sample cohorts (&lt;20 failures or survivors).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
          <span className="rounded-[2px] border border-white/10 bg-[#10151D] px-2 py-1 text-slate-300">
            Cohort <strong className="text-[#10F4A1]">{active.ageBucket}</strong>:{" "}
            <FormattedNumber value={active.failureRatePercent} type="percent" /> (n=
            {active.effectiveSampleSize})
          </span>
          {active.lowSampleWarning ? (
            <span className="inline-flex items-center gap-1 rounded-[2px] border border-amber-500/40 bg-[#261A07] px-2 py-1 text-[11px] font-semibold text-[#FBBF24]">
              <Warning size={12} weight="bold" aria-hidden="true" />
              <span>WARN &lt;20</span>
            </span>
          ) : null}
        </div>
      </div>

      <div
        className="space-y-3"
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
              ? "#475569"
              : pct >= 50
                ? "#EF4444"
                : pct >= 25
                  ? "#F59E0B"
                  : "#22C55E";

          return (
            <button
              key={bucket.ageBucket}
              type="button"
              onMouseEnter={() => setHoveredBucket(bucket.ageBucket)}
              onFocus={() => setHoveredBucket(bucket.ageBucket)}
              className="block w-full rounded-[3px] p-1.5 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1]"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono">
                  <span className="w-20 shrink-0 font-semibold text-[#ECF1F8]">
                    {bucket.ageBucket}
                  </span>
                  <span className="whitespace-nowrap tabular-nums text-slate-400">
                    n={bucket.effectiveSampleSize} ({bucket.failed}F/{bucket.surviving}S)
                  </span>
                  {bucket.lowSampleWarning ? (
                    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-[2px] border border-amber-500/35 bg-[#261A07] px-1.5 py-0.5 text-[10px] font-semibold text-[#FBBF24]">
                      LOW SAMPLE &lt;20
                    </span>
                  ) : null}
                </div>
                <span className="shrink-0 font-mono font-bold tabular-nums text-[#ECF1F8]">
                  {bucket.failureRatePercent !== null ? (
                    <FormattedNumber value={bucket.failureRatePercent} type="percent" />
                  ) : (
                    "N/A"
                  )}
                </span>
              </div>

              <div className="relative h-5 w-full overflow-hidden rounded-[2px] border border-white/10 bg-[#090B0F]">
                {/* Reference grid ticks at 25 / 50 / 75% */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/4 w-px bg-white/8"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/8"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-3/4 w-px bg-white/8"
                />

                {bucket.failureRatePercent !== null && barWidth > 0 ? (
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.55, delay: idx * 0.05, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full"
                    style={{
                      width: `${barWidth}%`,
                      transformOrigin: "left",
                      backgroundColor: color,
                      backgroundImage: bucket.lowSampleWarning
                        ? "repeating-linear-gradient(-45deg, transparent, transparent 5px, rgba(9, 11, 15, 0.42) 5px, rgba(9, 11, 15, 0.42) 10px)"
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
    <div className="space-y-4 rounded-[4px] border border-white/10 bg-[#0C1017] p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#ECF1F8]">
            Score Decile Failure Rate &amp; Sample Volume
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Bars show observed failed% per score decile; dashed ticks warn when decile sample n &lt; 20.
          </p>
        </div>

        <div className="rounded-[2px] border border-white/10 bg-[#10151D] px-2.5 py-1 font-mono text-xs text-slate-300">
          Decile <strong className="text-[#10F4A1]">{active.decile}</strong>: failed{" "}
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
          const heightPct = d.failedRatePercent !== null ? Math.max(4, Math.min(100, pct)) : 0;
          const isLow = d.count < 20;
          const isSelected = idx === selectedIdx;
          const color =
            d.count === 0
              ? "#334155"
              : pct >= 60
                ? "#EF4444"
                : pct >= 35
                  ? "#F97316"
                  : pct >= 15
                    ? "#F59E0B"
                    : "#22C55E";

          return (
            <button
              key={d.decile}
              type="button"
              onMouseEnter={() => setSelectedIdx(idx)}
              onFocus={() => setSelectedIdx(idx)}
              onClick={() => setSelectedIdx(idx)}
              className={`group flex flex-col items-center rounded-[3px] border p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] ${
                isSelected
                  ? "border-[#10F4A1]/60 bg-[#10151D]"
                  : "border-transparent hover:border-white/15 hover:bg-white/[0.02]"
              }`}
            >
              <span className="font-mono text-[10px] font-semibold tabular-nums text-slate-300">
                {d.failedRatePercent !== null ? `${Math.round(pct)}%` : "N/A"}
              </span>

              <div className="relative mt-1.5 flex h-28 w-full items-end justify-center rounded-[2px] border border-white/10 bg-[#090B0F] p-1">
                {/* 50% baseline guide */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-white/10"
                />
                {d.count > 0 ? (
                  <motion.div
                    initial={{ scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.45, delay: idx * 0.03, ease: [0.16, 1, 0.3, 1] }}
                    style={{
                      height: `${heightPct}%`,
                      transformOrigin: "bottom",
                      backgroundColor: color,
                      backgroundImage: isLow
                        ? "repeating-linear-gradient(-45deg, transparent, transparent 4px, rgba(9, 11, 15, 0.4) 4px, rgba(9, 11, 15, 0.4) 8px)"
                        : undefined,
                    }}
                    className="w-full rounded-[1px]"
                  />
                ) : null}
              </div>

              <span className="mt-1.5 font-mono text-[10px] font-semibold text-[#ECF1F8]">
                {d.decile}
              </span>
              <span className="font-mono text-[9px] tabular-nums text-slate-400">
                n={d.count}
                {isLow ? "*" : ""}
              </span>
              {/* Subtle sample-size proportionality underline */}
              <span
                aria-hidden="true"
                className="mt-1 block h-0.5 rounded-[1px] bg-[#10F4A1]/50"
                style={{ width: `${Math.max(12, Math.round((d.count / maxCount) * 100))}%` }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
