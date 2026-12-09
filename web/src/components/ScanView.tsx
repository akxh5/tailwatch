/* ───────────────────────────────────────────────────────────────────────────
 * SCAN VIEW CHOREOGRAPHY (from mount / report result load)
 *
 *    0ms   hero + empirical cohort readout + mint paste terminal visible
 *   80ms   report header bezel + gauge count-up initiate (stage >= 1)
 *  220ms   cohort base-rate visual bar + control flag badges settle (stage >= 2)
 *  360ms   signal reasons + breakdown matrix cascade cleanly (stage >= 3)
 *
 * All transitions respect prefers-reduced-motion via MotionConfig & useReducedMotion.
 * ─────────────────────────────────────────────────────────────────────────── */
import {
  Check,
  Copy,
  Flag,
  MagnifyingGlass,
  ShareNetwork,
  ShieldCheck,
  Warning,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useEffect, useState, type FormEvent } from "react";
import {
  ApiClientError,
  fetchTokenScore,
  isValidSolanaAddress,
  WAKING_SERVER_MESSAGE,
} from "../lib/api";
import type { ScoreResponse, StudyResponse } from "../types";
import { DeepScanPanel } from "./DeepScanPanel";
import { FormattedNumber } from "./FormattedNumber";
import { getRiskPalette, RiskBadge } from "./RiskBadge";
import { ScoreGauge } from "./ScoreGauge";
import { ShareReportModal } from "./ShareReportModal";
import { ErrorState, LoadingSkeleton } from "./StatePanels";

const TIMING = {
  STAGE_HEADER_MS: 40,
  STAGE_CONTEXT_MS: 160,
  STAGE_BREAKDOWN_MS: 280,
  SPRING: { type: "spring" as const, stiffness: 320, damping: 28 },
};

const SAMPLE_MINTS = [
  { label: "USDC", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { label: "JUP", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
];

interface ScanViewProps {
  selectedAddress?: string | null;
  study: StudyResponse | null;
  studyLoading: boolean;
  studyError: { code?: string; message: string } | null;
}

export function ScanView({
  selectedAddress,
  study,
  studyLoading,
  studyError,
}: ScanViewProps) {
  const [addressInput, setAddressInput] = useState(selectedAddress ?? "");
  const [includeDeep, setIncludeDeep] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [wakingServer, setWakingServer] = useState(false);
  const [apiError, setApiError] = useState<{ code?: string; message: string } | null>(null);
  const [result, setResult] = useState<ScoreResponse | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [stage, setStage] = useState(0);

  const runScan = async (targetAddress: string, deepFlag: boolean) => {
    const trimmed = targetAddress.trim();
    if (!isValidSolanaAddress(trimmed)) {
      setValidationError(
        "Enter a valid base58 Solana mint address (32 to 44 characters, no 0/O/I/l)."
      );
      return;
    }

    setValidationError(null);
    setApiError(null);
    setLoading(true);
    setStage(0);
    try {
      const data = await fetchTokenScore(trimmed, {
        deep: deepFlag,
        onWakingChange: setWakingServer,
      });
      setResult(data);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setApiError({ code: err.code, message: err.message });
      } else {
        setApiError({
          code: "NETWORK_ERROR",
          message: err instanceof Error ? err.message : "Failed to reach Tailwatch API.",
        });
      }
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!result) {
      setStage(0);
      return;
    }
    const t1 = window.setTimeout(() => setStage(1), TIMING.STAGE_HEADER_MS);
    const t2 = window.setTimeout(() => setStage(2), TIMING.STAGE_CONTEXT_MS);
    const t3 = window.setTimeout(() => setStage(3), TIMING.STAGE_BREAKDOWN_MS);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [result]);

  useEffect(() => {
    if (selectedAddress && isValidSolanaAddress(selectedAddress)) {
      setAddressInput(selectedAddress);
      void runScan(selectedAddress, includeDeep);
    }
    // Only auto-trigger when a new mint arrives via Feed inspect or URL ?mint= param
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAddress]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runScan(addressInput, includeDeep);
  };

  const handleCopyMint = async (addr: string) => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopiedMint(true);
      window.setTimeout(() => setCopiedMint(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const under1hBucket = study?.baselines?.buckets.find(
    (b) => b.ageBucket === "under 1h"
  );
  const hasUnder1hStat =
    Boolean(under1hBucket) &&
    under1hBucket?.failureRatePercent !== null &&
    under1hBucket?.failureRatePercent !== undefined &&
    (under1hBucket?.effectiveSampleSize ?? 0) > 0;

  const signalsList = result?.subscores ?? result?.signals ?? [];
  const resultLevel = result ? (result.level ?? result.riskLevel) : "MODERATE";

  return (
    <div className="space-y-6">
      {/* Hero with Dynamic Empirical Cohort Stat + Terminal Paste Box */}
      <section aria-labelledby="hero-headline" className="watchtower-bezel">
        <div className="watchtower-core relative overflow-hidden p-5 sm:p-7">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-[#10F4A1]/10 blur-3xl"
          />

          <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
            <div className="space-y-4 lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-[2px] border border-[#10F4A1]/30 bg-[#0B3D2C]/55 px-2.5 py-1 font-mono text-[11px] font-semibold tracking-[0.12em] text-[#10F4A1] uppercase">
                <span>Watchtower Fragility Telemetry</span>
              </div>

              <h2
                id="hero-headline"
                className="text-3xl font-bold tracking-tight text-[#ECF1F8] sm:text-4xl lg:text-[42px] lg:leading-[1.08]"
              >
                Inspect Solana token fragility before liquidity vanishes.
              </h2>

              <p className="max-w-[60ch] text-sm leading-relaxed text-slate-400 sm:text-base">
                Real-time pool depth diagnostics, Token-2022 transfer-hook verification, and prospective empirical cohort baselines.
              </p>
            </div>

            {/* Dynamic Hero Stat Box pulled strictly from /api/study */}
            <div className="lg:col-span-5">
              <div className="rounded-[4px] border border-white/12 bg-[#0C1017] p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-slate-400">
                    Live Cohort Stat (/api/study)
                  </span>
                  {under1hBucket?.lowSampleWarning ? (
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[2px] border border-amber-500/40 bg-[#261A07] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FBBF24]">
                      <Warning size={11} weight="bold" aria-hidden="true" />
                      <span>LOW SAMPLE</span>
                    </span>
                  ) : null}
                </div>

                {studyLoading && !study ? (
                  <div className="space-y-2 py-1" aria-busy="true">
                    <div className="h-10 w-36 animate-pulse rounded-[2px] bg-white/10" />
                    <div className="h-4 w-full animate-pulse rounded-[2px] bg-white/5" />
                    <div className="h-4 w-32 animate-pulse rounded-[2px] bg-white/5" />
                  </div>
                ) : hasUnder1hStat && under1hBucket ? (
                  <>
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-[#F87171] sm:text-5xl">
                        <FormattedNumber value={under1hBucket.failureRatePercent} type="percent" />
                      </span>
                      <span className="rounded-[2px] border border-white/10 bg-[#10151D] px-2 py-0.5 font-mono text-xs font-medium tabular-nums text-slate-300">
                        n={under1hBucket.effectiveSampleSize} in our sample
                      </span>
                    </div>
                    <p className="text-sm font-medium leading-snug text-[#CBD5E1]">
                      of Solana tokens under 1 hour old were dead or collapsed within a day
                    </p>
                  </>
                ) : (
                  <div className="space-y-1 py-1">
                    <div className="font-mono text-sm font-semibold text-slate-300">
                      Cohort telemetry pending
                    </div>
                    <p className="text-xs text-slate-400">
                      {studyError
                        ? `Unable to load /api/study (${studyError.code ?? "ERROR"}). Live mint scanning remains available below.`
                        : "Waiting for under-1h comparison outcomes in /api/study."}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Mint Scanner Paste Terminal */}
          <form
            onSubmit={handleSubmit}
            noValidate
            className="mt-6 border-t border-white/10 pt-5 space-y-3"
          >
            <label
              htmlFor="solana-mint-input"
              className="block font-mono text-xs font-semibold uppercase tracking-wider text-slate-300"
            >
              Paste Solana Mint Address
            </label>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <input
                  id="solana-mint-input"
                  type="text"
                  value={addressInput}
                  onChange={(e) => {
                    setAddressInput(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
                  aria-invalid={Boolean(validationError)}
                  aria-describedby="mint-helper mint-error"
                  className="w-full rounded-[3px] border border-white/15 bg-[#090B0F] px-3.5 py-3 font-mono text-sm text-[#ECF1F8] placeholder:text-slate-500 focus:border-[#10F4A1] focus:outline-2 focus:outline-offset-0 focus:outline-[#10F4A1]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[3px] bg-[#10F4A1] px-5 py-3 text-sm font-bold tracking-wide text-[#05140D] transition-transform hover:bg-[#34F7B2] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
              >
                <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
                <span>{loading ? "Scanning..." : "Scan Mint"}</span>
              </button>
            </div>

            {validationError ? (
              <p id="mint-error" role="alert" className="font-mono text-xs font-medium text-[#F87171]">
                {validationError}
              </p>
            ) : (
              <span id="mint-error" className="sr-only" />
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span id="mint-helper" className="font-mono text-xs text-slate-400">
                  Sample mints:
                </span>
                {SAMPLE_MINTS.map((sample) => (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => {
                      setAddressInput(sample.address);
                      void runScan(sample.address, includeDeep);
                    }}
                    className="rounded-[2px] border border-white/15 bg-[#0C1017] px-2.5 py-1 font-mono text-xs font-semibold text-[#CBD5E1] hover:border-[#10F4A1]/60 hover:text-[#10F4A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 font-mono text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={includeDeep}
                  onChange={(e) => setIncludeDeep(e.target.checked)}
                  className="h-4 w-4 rounded-[2px] border-white/25 bg-[#090B0F] accent-[#10F4A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1]"
                />
                <span>Include Token-2022 transfer-hook deep scan (?deep=1)</span>
              </label>
            </div>
          </form>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton
          rows={6}
          label="Scanning token risk profile"
          notice={wakingServer ? WAKING_SERVER_MESSAGE : null}
        />
      ) : null}

      {!loading && apiError ? (
        <ErrorState
          code={apiError.code}
          message={apiError.message}
          onRetry={() => void runScan(addressInput, includeDeep)}
        />
      ) : null}

      {!loading && !apiError && result ? (
        <div className="space-y-5">
          {/* Report Card Overview */}
          <motion.section
            aria-labelledby="report-card-title"
            initial={{ opacity: 0, y: 14 }}
            animate={stage >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }}
            transition={TIMING.SPRING}
            className="watchtower-bezel scroll-mt-20"
          >
            <div className="watchtower-core space-y-5 p-5 sm:p-6">
              <div className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      id="report-card-title"
                      className="text-2xl font-bold tracking-tight text-[#ECF1F8]"
                    >
                      {result.symbol ?? "UNKNOWN"}
                      {result.name ? (
                        <span className="ml-2 font-normal text-slate-400">
                          {result.name}
                        </span>
                      ) : null}
                    </h3>
                    <RiskBadge level={resultLevel} />
                    {result.isStablecoin ? (
                      <span className="rounded-[2px] border border-white/15 bg-[#0C1017] px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300">
                        STABLECOIN
                      </span>
                    ) : null}
                    {result.isEstablished ? (
                      <span className="rounded-[2px] border border-white/15 bg-[#0C1017] px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300">
                        ESTABLISHED (&gt;=7d &amp; &gt;$5M)
                      </span>
                    ) : null}
                    {result.scoringVersion ? (
                      <span className="rounded-[2px] border border-[#10F4A1]/30 bg-[#0B3D2C]/50 px-2 py-0.5 font-mono text-[11px] font-medium text-[#10F4A1]">
                        {result.scoringVersion}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="break-all font-mono">{result.tokenAddress}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyMint(result.tokenAddress)}
                      aria-label="Copy token mint address"
                      className="inline-flex items-center gap-1 rounded-[2px] border border-white/15 bg-[#0C1017] px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300 hover:border-white/30 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1]"
                    >
                      {copiedMint ? (
                        <>
                          <Check size={12} weight="bold" aria-hidden="true" className="text-[#10F4A1]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} weight="regular" aria-hidden="true" />
                          <span>Copy Mint</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShareOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#10F4A1]/40 bg-[#0B3D2C]/60 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#10F4A1] hover:bg-[#0B3D2C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
                    >
                      <ShareNetwork size={13} weight="bold" aria-hidden="true" />
                      <span>Share</span>
                    </button>
                  </div>
                </div>

                <ScoreGauge
                  score={result.riskScore}
                  level={resultLevel}
                  animationKey={result.tokenAddress}
                />
              </div>

              {/* Stage 2: Metric summary + visual Age Cohort Bar */}
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={stage >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
                transition={{ ...TIMING.SPRING, delay: 0.04 }}
                className="grid grid-cols-1 gap-3 md:grid-cols-12"
              >
                <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3.5 md:col-span-3">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    Market Structure
                  </div>
                  <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-[#ECF1F8]">
                    {result.marketScore.toFixed(1)}
                    {result.establishedMarketDiscountApplied ? (
                      <span className="ml-2 text-xs font-normal text-slate-400">
                        (raw {result.rawMarketScore.toFixed(1)})
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3.5 md:col-span-3">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    Controls Bump
                  </div>
                  <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-[#ECF1F8]">
                    +{result.controlsBump.toFixed(1)}
                    {result.trustDiscountApplied ? (
                      <span className="ml-2 text-xs font-normal text-slate-400">
                        (trust-discounted)
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-[4px] border border-white/10 bg-[#0C1017] p-3.5 space-y-2 md:col-span-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                      Age Cohort Base Rate
                    </span>
                    {result.ageBaseline?.lowSampleWarning ? (
                      <span className="inline-flex items-center gap-1 rounded-[2px] border border-amber-500/40 bg-[#261A07] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#FBBF24]">
                        <Warning size={11} weight="bold" aria-hidden="true" />
                        <span>Low sample (&lt;20)</span>
                      </span>
                    ) : null}
                  </div>

                  {result.ageBaseline ? (
                    result.ageBaseline.failureRatePercent !== null ? (
                      <>
                        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-[#ECF1F8]">
                          <span>
                            Cohort{" "}
                            <span className="font-mono font-semibold text-[#10F4A1]">
                              {result.ageBaseline.ageBucket}
                            </span>{" "}
                            failed{" "}
                            <FormattedNumber
                              value={result.ageBaseline.failureRatePercent}
                              type="percent"
                              className="font-bold"
                            />
                          </span>
                          <span className="font-mono text-xs tabular-nums text-slate-400">
                            n={result.ageBaseline.effectiveSampleSize} in our sample
                          </span>
                        </div>
                        <div
                          className="h-2.5 w-full overflow-hidden rounded-[2px] bg-white/10"
                          role="progressbar"
                          aria-valuenow={Math.round(result.ageBaseline.failureRatePercent)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`Age cohort ${result.ageBaseline.ageBucket} failure rate ${result.ageBaseline.failureRatePercent}%`}
                        >
                          <motion.div
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                            style={{
                              width: `${Math.max(4, Math.min(100, result.ageBaseline.failureRatePercent))}%`,
                              transformOrigin: "left",
                              backgroundColor:
                                result.ageBaseline.failureRatePercent >= 50
                                  ? "#EF4444"
                                  : result.ageBaseline.failureRatePercent >= 25
                                    ? "#F59E0B"
                                    : "#22C55E",
                            }}
                            className="h-full"
                          />
                        </div>
                      </>
                    ) : (
                      <div className="text-sm text-slate-300">
                        Cohort{" "}
                        <span className="font-mono font-semibold">
                          {result.ageBaseline.ageBucket}
                        </span>{" "}
                        has no outcome sample yet (n=0)
                      </div>
                    )
                  ) : (
                    <div className="text-sm text-slate-400">Age cohort unavailable</div>
                  )}
                </div>
              </motion.div>

              {result.liquidityNote ? (
                <div className="rounded-[3px] border border-white/15 bg-[#0C1017] px-3.5 py-2.5 font-mono text-xs text-slate-300">
                  <span className="font-semibold text-[#ECF1F8]">
                    Liquidity &amp; Liquidity/FDV:
                  </span>{" "}
                  {result.liquidityNote}
                </div>
              ) : null}
            </div>
          </motion.section>

          {/* Stage 2b: Plain-English Reasons & On-Chain Control Badges */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={stage >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
            transition={{ ...TIMING.SPRING, delay: 0.08 }}
            className="grid grid-cols-1 gap-5 lg:grid-cols-2"
          >
            <section aria-labelledby="reasons-heading" className="watchtower-bezel">
              <div className="watchtower-core h-full space-y-3 p-5">
                <h3
                  id="reasons-heading"
                  className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300"
                >
                  Top Reasons &amp; Attribution
                </h3>
                <ul className="space-y-2 text-sm leading-relaxed text-[#CBD5E1]">
                  {result.reasons.map((reason, idx) => (
                    <li
                      key={idx}
                      className="border-l-2 border-[#10F4A1]/60 bg-[#0C1017] py-1.5 pl-3 pr-2"
                    >
                      {reason}
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <section aria-labelledby="controls-heading" className="watchtower-bezel">
              <div className="watchtower-core h-full space-y-3 p-5">
                <div className="flex items-center gap-2">
                  <Flag size={15} weight="bold" aria-hidden="true" className="text-[#10F4A1]" />
                  <h3
                    id="controls-heading"
                    className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300"
                  >
                    On-Chain Control Flags
                  </h3>
                </div>
                {result.controlFlags.length === 0 ? (
                  <div className="inline-flex items-center gap-2 rounded-[3px] border border-[#155E3F] bg-[#092217] px-3 py-2 font-mono text-xs font-medium text-[#4ADE80]">
                    <ShieldCheck size={15} weight="bold" aria-hidden="true" />
                    <span>No elevated mint authority, freeze authority, or hook flags.</span>
                  </div>
                ) : (
                  <ul className="flex flex-wrap gap-2">
                    {result.controlFlags.map((flag) => (
                      <li
                        key={flag}
                        className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#8A3712] bg-[#2A1208] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#FB923C]"
                      >
                        <Warning size={13} weight="bold" aria-hidden="true" />
                        <span>{flag}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </motion.div>

          {/* Stage 3: Market Signals Breakdown */}
          <motion.section
            aria-labelledby="signals-heading"
            initial={{ opacity: 0, y: 12 }}
            animate={stage >= 3 ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 }}
            transition={{ ...TIMING.SPRING, delay: 0.06 }}
            className="watchtower-bezel"
          >
            <div className="watchtower-core space-y-3 p-5">
              <h3
                id="signals-heading"
                className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-300"
              >
                Market Signals Breakdown
              </h3>

              {/* Mobile cards */}
              <ul className="space-y-2.5 sm:hidden">
                {signalsList.map((sig) => (
                  <li
                    key={sig.key}
                    className="space-y-2 rounded-[4px] border border-white/10 bg-[#0C1017] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#ECF1F8]">{sig.label}</span>
                      <span className="font-mono tabular-nums text-sm font-bold text-[#ECF1F8]">
                        {sig.skipped ? "Skipped" : `${sig.subscore ?? "--"}/100`}
                      </span>
                    </div>
                    <div className="flex gap-4 font-mono tabular-nums text-xs text-slate-400">
                      <span>
                        Weight: <FormattedNumber value={sig.effectiveWeight * 100} type="percent" />
                      </span>
                      <span>Contrib: +{sig.weightedContribution.toFixed(2)}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-slate-300">{sig.reason}</p>
                  </li>
                ))}
              </ul>

              {/* Desktop table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                      <th scope="col" className="py-2.5 pr-4">Signal</th>
                      <th scope="col" className="py-2.5 pr-4 text-right">Eff. Weight</th>
                      <th scope="col" className="py-2.5 pr-4 text-right">Subscore</th>
                      <th scope="col" className="py-2.5 pr-4 text-right">Contrib</th>
                      <th scope="col" className="py-2.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8">
                    {signalsList.map((sig) => {
                      const subVal = sig.subscore ?? 0;
                      const barColor =
                        subVal >= 75
                          ? getRiskPalette("CRITICAL").hex
                          : subVal >= 50
                            ? getRiskPalette("HIGH").hex
                            : subVal >= 25
                              ? getRiskPalette("MODERATE").hex
                              : getRiskPalette("LOW").hex;

                      return (
                        <tr key={sig.key} className="align-top hover:bg-white/[0.02]">
                          <td className="py-3 pr-4 font-medium text-[#ECF1F8]">{sig.label}</td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-300">
                            <FormattedNumber value={sig.effectiveWeight * 100} type="percent" />
                          </td>
                          <td className="py-3 pr-4 text-right">
                            {sig.skipped ? (
                              <span className="font-mono text-xs text-slate-500">Skipped</span>
                            ) : (
                              <div className="inline-flex flex-col items-end gap-1">
                                <span className="font-mono tabular-nums font-semibold text-[#ECF1F8]">
                                  {sig.subscore !== null ? sig.subscore.toFixed(1) : "--"}
                                </span>
                                <span className="h-1 w-14 overflow-hidden rounded-[1px] bg-white/10">
                                  <span
                                    className="block h-full"
                                    style={{
                                      width: `${Math.max(4, Math.min(100, subVal))}%`,
                                      backgroundColor: barColor,
                                    }}
                                  />
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-300">
                            +{sig.weightedContribution.toFixed(2)}
                          </td>
                          <td className="py-3 text-slate-300">{sig.reason}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.section>

          {result.deepScan ? <DeepScanPanel deepScan={result.deepScan} /> : null}

          <ShareReportModal
            open={shareOpen}
            score={result}
            onClose={() => setShareOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
