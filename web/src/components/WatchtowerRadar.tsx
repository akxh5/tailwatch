import type { AgeCohortBaseline, RiskLevel, ScoreResponse } from "../types";
import { getRiskPalette } from "./RiskBadge";

interface WatchtowerRadarProps {
  under1hBucket?: AgeCohortBaseline;
  studyLoading: boolean;
  latestScan: ScoreResponse | null;
}

export function WatchtowerRadar({
  under1hBucket,
  studyLoading,
  latestScan,
}: WatchtowerRadarProps) {
  const activeScore = latestScan ? latestScan.riskScore : (under1hBucket?.failureRatePercent ?? null);
  const activeLevel: RiskLevel | undefined = latestScan
    ? (latestScan.level ?? latestScan.riskLevel)
    : under1hBucket?.failureRatePercent !== null && under1hBucket?.failureRatePercent !== undefined
      ? under1hBucket.failureRatePercent >= 75
        ? "CRITICAL"
        : under1hBucket.failureRatePercent >= 50
          ? "HIGH"
          : under1hBucket.failureRatePercent >= 25
            ? "MODERATE"
            : "LOW"
      : undefined;

  const palette = getRiskPalette(activeLevel);

  return (
    <div
      className="relative flex flex-col items-center justify-between gap-4 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-5"
      aria-label="Watchtower telemetry radar display"
    >
      <div className="flex w-full items-center justify-between font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
        <span className="inline-flex items-center gap-2">
          <span
            className="scanner-beacon inline-block h-2 w-2 rounded-[1px]"
            style={{ backgroundColor: "var(--tw-accent)" }}
            aria-hidden="true"
          />
          <span>{latestScan ? "TARGET LOCKED" : "COHORT MONITOR"}</span>
        </span>
        <span className="tabular-nums">
          {latestScan
            ? latestScan.symbol ?? latestScan.tokenAddress.slice(0, 6)
            : "UNDER 1H BASELINE"}
        </span>
      </div>

      <div className="relative flex h-48 w-48 items-center justify-center sm:h-52 sm:w-52">
        <svg
          viewBox="0 0 220 220"
          className="h-full w-full overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="tw-radar-cone" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--tw-accent)" stopOpacity="0.32" />
              <stop offset="100%" stopColor="var(--tw-accent)" stopOpacity="0.02" />
            </radialGradient>
          </defs>

          {/* Outer calibrated rings */}
          <circle
            cx="110"
            cy="110"
            r="96"
            fill="none"
            stroke="var(--tw-border-strong)"
            strokeWidth="1"
          />
          <circle
            cx="110"
            cy="110"
            r="68"
            fill="none"
            stroke="var(--tw-border-subtle)"
            strokeWidth="1"
            strokeDasharray="3 4"
          />
          <circle
            cx="110"
            cy="110"
            r="40"
            fill="none"
            stroke="var(--tw-border-subtle)"
            strokeWidth="1"
          />

          {/* Crosshair axes */}
          <line x1="110" y1="8" x2="110" y2="212" stroke="var(--tw-border-subtle)" strokeWidth="1" />
          <line x1="8" y1="110" x2="212" y2="110" stroke="var(--tw-border-subtle)" strokeWidth="1" />

          {/* Sweeping beam group (rotates smoothly on GPU unless reduced motion) */}
          <g className="radar-sweep-arm">
            <path
              d="M 110 110 L 110 14 A 96 96 0 0 1 196 68 Z"
              fill="url(#tw-radar-cone)"
            />
            <line
              x1="110"
              y1="110"
              x2="110"
              y2="14"
              stroke="var(--tw-accent)"
              strokeWidth="2"
              strokeOpacity="0.9"
            />
          </g>

          {/* Active ring arc reflecting risk or cohort failure share */}
          {activeScore !== null ? (
            <circle
              cx="110"
              cy="110"
              r="82"
              fill="none"
              stroke={palette.hexVar}
              strokeWidth="4"
              strokeDasharray={`${(Math.min(100, Math.max(0, activeScore)) / 100) * 515.2} 515.2`}
              transform="rotate(-90 110 110)"
            />
          ) : null}
        </svg>

        {/* Center telemetry readout */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center rounded-full">
          <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-elevated)] px-3 py-1.5 text-center shadow-sm">
            {studyLoading && activeScore === null ? (
              <div className="font-mono text-xs text-[var(--tw-fg-muted)]">CALIBRATING</div>
            ) : activeScore !== null ? (
              <>
                <div className="font-mono text-2xl font-bold leading-none tabular-nums text-[var(--tw-fg-base)]">
                  {Math.round(activeScore)}%
                </div>
                <div className="mt-1 font-mono text-[10px] tracking-wider text-[var(--tw-fg-muted)] uppercase">
                  {latestScan ? "FRAGILITY" : "FAILED <1H"}
                </div>
              </>
            ) : (
              <div className="font-mono text-xs text-[var(--tw-fg-muted)]">STANDBY</div>
            )}
          </div>
        </div>
      </div>

      <div className="flex w-full items-center justify-between border-t border-[var(--tw-border-subtle)] pt-3 font-mono text-[11px] text-[var(--tw-fg-muted)]">
        <span>SOLANA MAINNET</span>
        <span className="text-[var(--tw-accent-text)]">
          {under1hBucket ? `SAMPLE N=${under1hBucket.effectiveSampleSize}` : "LIVE TELEMETRY"}
        </span>
      </div>
    </div>
  );
}
