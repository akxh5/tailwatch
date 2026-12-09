/* ───────────────────────────────────────────────────────────────────────────
 * SCAN VIEW CHOREOGRAPHY (from mount / report load)
 *
 *    0ms   asymmetric hero (left scan + dynamic stat, right live radar) + landing bands
 *   40ms   report card bezel + SVG score gauge count-up start (stage >= 1)
 *  160ms   cohort base-rate visual bar + control badges reveal (stage >= 2)
 *  280ms   reasons feed + signals breakdown table appear (stage >= 3)
 * ─────────────────────────────────────────────────────────────────────────── */
import {
  ArrowRight,
  ArrowSquareOut,
  Check,
  Copy,
  Flag,
  MagnifyingGlass,
  Play,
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
import { computeWilson95Interval } from "../lib/stats";
import type { ThemeMode } from "../lib/theme";
import type { FeedResponse, ScoreResponse, StudyResponse } from "../types";
import { DeepScanPanel } from "./DeepScanPanel";
import { CohortFailureChart } from "./EvidenceCharts";
import { FormattedNumber } from "./FormattedNumber";
import { getRiskPalette, RiskBadge } from "./RiskBadge";
import { ScoreGauge } from "./ScoreGauge";
import { ShareReportModal } from "./ShareReportModal";
import { ErrorState, LoadingSkeleton } from "./StatePanels";
import { WatchtowerRadar } from "./WatchtowerRadar";

const TIMING = {
  STAGE_HEADER_MS: 40,
  STAGE_CONTEXT_MS: 160,
  STAGE_BREAKDOWN_MS: 280,
  SPRING: { type: "spring" as const, stiffness: 320, damping: 28 },
};

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const SAMPLE_MINTS = [
  { label: "USDC", address: USDC_MINT },
  { label: "JUP", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
];

const HOW_IT_WORKS_STEPS = [
  {
    num: "01",
    title: "Market depth via CoinGecko",
    detail:
      "Reads pool reserves, liquidity relative to FDV, 24h turnover scaled by thinness, concentration across DEX pools, and 7d volatility.",
  },
  {
    num: "02",
    title: "On-chain mint controls",
    detail:
      "Queries Solana RPC for active mint authority, freeze authority, Token-2022 extensions, and top-holder share excluding LP curves.",
  },
  {
    num: "03",
    title: "Verified-source scan with EPIC",
    detail:
      "When a Token-2022 transfer hook exists, checks OtterSec verification and runs static security rules via @solana-epic/cli.",
  },
];

interface ScanViewProps {
  selectedAddress?: string | null;
  theme: ThemeMode;
  deepScanEnabled?: boolean;
  study: StudyResponse | null;
  studyLoading: boolean;
  feed: FeedResponse | null;
  feedLoading: boolean;
  feedError: { code?: string; message: string } | null;
  wakingServer: boolean;
  onOpenEvidence: () => void;
  onOpenFeed: () => void;
}

export function ScanView({
  selectedAddress,
  theme,
  deepScanEnabled,
  study,
  studyLoading,
  feed,
  feedLoading,
  feedError,
  wakingServer,
  onOpenEvidence,
  onOpenFeed,
}: ScanViewProps) {
  const [addressInput, setAddressInput] = useState(selectedAddress ?? "");
  const [includeDeep, setIncludeDeep] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanWaking, setScanWaking] = useState(false);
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
        onWakingChange: setScanWaking,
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

  const deepScanAvailable = deepScanEnabled !== false;
  const effectiveDeep = deepScanAvailable && includeDeep;

  useEffect(() => {
    if (selectedAddress && isValidSolanaAddress(selectedAddress)) {
      setAddressInput(selectedAddress);
      void runScan(selectedAddress, effectiveDeep);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAddress]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runScan(addressInput, effectiveDeep);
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

  const under1hBucket = study?.baselines?.buckets.find((b) => b.ageBucket === "under 1h");
  const wilson =
    under1hBucket && under1hBucket.effectiveSampleSize > 0
      ? computeWilson95Interval(under1hBucket.failed, under1hBucket.effectiveSampleSize)
      : null;

  const headlineText =
    wilson && wilson.percent >= 50
      ? "Most new Solana tokens are dead within a day. Check yours first."
      : "Check new Solana token risk before you trade.";

  const signalsList = result?.subscores ?? result?.signals ?? [];
  const hasHolderConcentrationSignal = signalsList.some(
    (s) => s.key === "topHolderConcentration" && !s.skipped && s.subscore !== null
  );
  const heroSubhead = hasHolderConcentrationSignal
    ? deepScanAvailable
      ? "Paste any Solana mint address to check DEX liquidity depth, mint and freeze authorities, holder concentration, and verified Token-2022 hooks."
      : "Paste any Solana mint address to check DEX liquidity depth, mint and freeze authorities, and holder concentration."
    : deepScanAvailable
      ? "Paste any Solana mint address to check DEX liquidity depth, mint and freeze authorities, and verified Token-2022 hooks."
      : "Paste any Solana mint address to check DEX liquidity depth, pool concentration, and mint and freeze authorities.";

  const resultLevel = result ? (result.level ?? result.riskLevel) : "MODERATE";
  const latestFeedItems = (feed?.tokens ?? []).slice(0, 5);
  const showLatestSkeleton = feedLoading && !feed && !wakingServer;
  const showLatestStrip = !wakingServer && !feedError && (showLatestSkeleton || latestFeedItems.length > 0);
  const baselineBuckets = study?.baselines?.buckets ?? [];

  return (
    <div className="space-y-8">
      {/* Asymmetric Desktop Hero: Left headline + stat + paste box, Right live Radar */}
      <section aria-labelledby="hero-headline" className="watchtower-bezel">
        <div className="watchtower-core p-5 sm:p-8">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
            {/* Left column */}
            <div className="space-y-5 lg:col-span-7">
              <h2
                id="hero-headline"
                className="text-3xl font-bold tracking-tight text-[var(--tw-fg-base)] sm:text-5xl lg:leading-[1.04]"
              >
                {headlineText}
              </h2>

              <p className="max-w-[58ch] text-sm leading-relaxed text-[var(--tw-fg-muted)] sm:text-base">
                {heroSubhead}
              </p>

              {/* Dynamic study stat (rounded % + X of N tokens + Wilson 95% CI, NO LOW SAMPLE badge in hero) */}
              {studyLoading && !study ? (
                <div
                  className="h-14 w-full max-w-lg animate-pulse rounded-[3px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)]"
                  aria-busy="true"
                />
              ) : wilson && under1hBucket ? (
                <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3.5 sm:px-4">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-mono text-3xl font-bold tabular-nums text-[var(--tw-risk-critical-text)] sm:text-4xl">
                      {Math.round(wilson.percent)}%
                    </span>
                    <span className="text-sm font-medium text-[var(--tw-fg-base)]">
                      ({under1hBucket.failed} of {under1hBucket.effectiveSampleSize} tokens under 1 hour old dead or collapsed within 24h)
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-[var(--tw-fg-muted)]">
                    Wilson 95% interval: {Math.round(wilson.lowerPercent)}% to{" "}
                    {Math.round(wilson.upperPercent)}% in our sample
                  </div>
                </div>
              ) : null}

              {/* Paste form with focus glow + "Try an example" USDC CTA */}
              <form onSubmit={handleSubmit} noValidate className="space-y-3 pt-1">
                <label
                  htmlFor="solana-mint-input"
                  className="block font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]"
                >
                  Token Mint Address
                </label>

                <div className="flex flex-col gap-2.5 sm:flex-row">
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
                    className="watchtower-input w-full rounded-[3px] border border-[var(--tw-border-strong)] bg-[var(--tw-bg-recessed)] px-3.5 py-3 font-mono text-sm text-[var(--tw-fg-base)] placeholder:text-[var(--tw-fg-placeholder)] transition-shadow"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className="watchtower-cta inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[3px] px-5 py-3 text-sm font-bold tracking-wide transition-all disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.98]"
                  >
                    <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
                    <span>{loading ? "Scanning..." : "Scan Token"}</span>
                  </button>
                </div>

                {validationError ? (
                  <p
                    id="mint-error"
                    role="alert"
                    className="font-mono text-xs font-medium text-[var(--tw-risk-critical-text)]"
                  >
                    {validationError}
                  </p>
                ) : (
                  <span id="mint-error" className="sr-only" />
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div id="mint-helper" className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddressInput(USDC_MINT);
                        void runScan(USDC_MINT, effectiveDeep);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--tw-accent-border)] bg-[var(--tw-accent-dim)] px-3 py-1 font-mono text-xs font-semibold text-[var(--tw-accent-text)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.98]"
                    >
                      <Play size={12} weight="fill" aria-hidden="true" />
                      <span>Try an example (USDC)</span>
                    </button>

                    {SAMPLE_MINTS.slice(1).map((sample) => (
                      <button
                        key={sample.label}
                        type="button"
                        onClick={() => {
                          setAddressInput(sample.address);
                          void runScan(sample.address, effectiveDeep);
                        }}
                        className="rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--tw-fg-secondary)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-accent-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.98]"
                      >
                        {sample.label}
                      </button>
                    ))}
                  </div>

                  {deepScanAvailable ? (
                    <label className="inline-flex cursor-pointer items-center gap-2 font-mono text-xs text-[var(--tw-fg-secondary)]">
                      <input
                        type="checkbox"
                        checked={includeDeep}
                        onChange={(e) => setIncludeDeep(e.target.checked)}
                        className="h-4 w-4 rounded-[2px] border-[var(--tw-border-strong)] bg-[var(--tw-bg-recessed)] accent-[var(--tw-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
                      />
                      <span>Deep scan transfer hook (?deep=1)</span>
                    </label>
                  ) : null}
                </div>
              </form>
            </div>

            {/* Right column: Live animated radar visual */}
            <div className="lg:col-span-5">
              <WatchtowerRadar
                under1hBucket={under1hBucket}
                studyLoading={studyLoading}
                latestScan={result}
              />
            </div>
          </div>
        </div>
      </section>

      {loading ? (
        <LoadingSkeleton
          rows={6}
          label="Scanning token risk profile"
          notice={scanWaking ? WAKING_SERVER_MESSAGE : null}
        />
      ) : null}

      {!loading && apiError ? (
        <ErrorState
          code={apiError.code}
          message={apiError.message}
          onRetry={() => void runScan(addressInput, effectiveDeep)}
        />
      ) : null}

      {!loading && !apiError && result ? (
        <div className="space-y-5">
          {/* Active Token Report Card */}
          <motion.section
            aria-labelledby="report-card-title"
            initial={{ opacity: 0, y: 14 }}
            animate={stage >= 1 ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }}
            transition={TIMING.SPRING}
            className="watchtower-bezel scroll-mt-20"
          >
            <div className="watchtower-core space-y-5 p-5 sm:p-6">
              <div className="flex flex-col gap-4 border-b border-[var(--tw-border-subtle)] pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      id="report-card-title"
                      className="text-2xl font-bold tracking-tight text-[var(--tw-fg-base)]"
                    >
                      {result.symbol ?? "UNKNOWN"}
                      {result.name ? (
                        <span className="ml-2 font-normal text-[var(--tw-fg-muted)]">
                          {result.name}
                        </span>
                      ) : null}
                    </h3>
                    <RiskBadge level={resultLevel} />
                    {result.isStablecoin ? (
                      <span className="rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--tw-fg-secondary)]">
                        STABLECOIN
                      </span>
                    ) : null}
                    {result.isEstablished ? (
                      <span className="rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--tw-fg-secondary)]">
                        ESTABLISHED (&gt;=7d &amp; &gt;$5M)
                      </span>
                    ) : null}
                    {result.scoringVersion ? (
                      <span className="rounded-[2px] border border-[var(--tw-accent-border)] bg-[var(--tw-accent-dim)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--tw-accent-text)]">
                        {result.scoringVersion}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--tw-fg-muted)]">
                    <span className="break-all font-mono">{result.tokenAddress}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyMint(result.tokenAddress)}
                      aria-label="Copy token mint address"
                      className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--tw-fg-secondary)] hover:border-[var(--tw-border-strong)] hover:text-[var(--tw-fg-base)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
                    >
                      {copiedMint ? (
                        <>
                          <Check size={12} weight="bold" aria-hidden="true" className="text-[var(--tw-accent-text)]" />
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
                      className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--tw-accent-border)] bg-[var(--tw-accent-dim)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--tw-accent-text)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.98]"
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

              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={stage >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 }}
                transition={{ ...TIMING.SPRING, delay: 0.04 }}
                className="grid grid-cols-1 gap-3 md:grid-cols-12"
              >
                <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3.5 md:col-span-3">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                    Market Structure
                  </div>
                  <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-[var(--tw-fg-base)]">
                    {result.marketScore.toFixed(1)}
                    {result.establishedMarketDiscountApplied ? (
                      <span className="ml-2 text-xs font-normal text-[var(--tw-fg-muted)]">
                        (raw {result.rawMarketScore.toFixed(1)})
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3.5 md:col-span-3">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                    Controls Bump
                  </div>
                  <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-[var(--tw-fg-base)]">
                    +{result.controlsBump.toFixed(1)}
                    {result.trustDiscountApplied ? (
                      <span className="ml-2 text-xs font-normal text-[var(--tw-fg-muted)]">
                        (trust-discounted)
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3.5 space-y-2 md:col-span-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                      Age Cohort Base Rate
                    </span>
                    {result.ageBaseline?.lowSampleWarning ? (
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[2px] border border-[var(--tw-risk-moderate-border)] bg-[var(--tw-risk-moderate-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tw-risk-moderate-text)]">
                        <Warning size={11} weight="bold" aria-hidden="true" />
                        <span>Low sample (&lt;20)</span>
                      </span>
                    ) : null}
                  </div>

                  {result.ageBaseline ? (
                    result.ageBaseline.failureRatePercent !== null ? (
                      <>
                        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-[var(--tw-fg-base)]">
                          <span>
                            Cohort{" "}
                            <span className="font-mono font-semibold text-[var(--tw-accent-text)]">
                              {result.ageBaseline.ageBucket}
                            </span>{" "}
                            failed{" "}
                            <FormattedNumber
                              value={result.ageBaseline.failureRatePercent}
                              type="percent"
                              className="font-bold"
                            />
                          </span>
                          <span className="font-mono text-xs tabular-nums text-[var(--tw-fg-muted)]">
                            n={result.ageBaseline.effectiveSampleSize} in our sample
                          </span>
                        </div>
                        <div
                          className="h-2.5 w-full overflow-hidden rounded-[2px] bg-[var(--tw-track)]"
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
                              width:
                                result.ageBaseline.failureRatePercent > 0
                                  ? `${Math.max(2, Math.min(100, result.ageBaseline.failureRatePercent))}%`
                                  : "0%",
                              transformOrigin: "left",
                              backgroundColor:
                                result.ageBaseline.failureRatePercent >= 50
                                  ? "var(--tw-risk-critical-hex)"
                                  : result.ageBaseline.failureRatePercent >= 25
                                    ? "var(--tw-risk-moderate-hex)"
                                    : "var(--tw-risk-low-hex)",
                            }}
                            className="h-full"
                          />
                        </div>
                      </>
                    ) : (
                      <div className="text-sm text-[var(--tw-fg-secondary)]">
                        Cohort{" "}
                        <span className="font-mono font-semibold">
                          {result.ageBaseline.ageBucket}
                        </span>{" "}
                        has no outcome sample yet (n=0)
                      </div>
                    )
                  ) : (
                    <div className="text-sm text-[var(--tw-fg-muted)]">Age cohort unavailable</div>
                  )}
                </div>
              </motion.div>

              {result.liquidityNote ? (
                <div className="rounded-[3px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] px-3.5 py-2.5 font-mono text-xs text-[var(--tw-fg-secondary)]">
                  <span className="font-semibold text-[var(--tw-fg-base)]">
                    Liquidity &amp; Liquidity/FDV:
                  </span>{" "}
                  {result.liquidityNote}
                </div>
              ) : null}
            </div>
          </motion.section>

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
                  className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]"
                >
                  Top Reasons &amp; Attribution
                </h3>
                <ul className="space-y-2 text-sm leading-relaxed text-[var(--tw-fg-secondary)]">
                  {result.reasons.map((reason, idx) => (
                    <li
                      key={idx}
                      className="border-l-2 border-[var(--tw-accent)] bg-[var(--tw-bg-recessed)] py-1.5 pl-3 pr-2"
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
                  <Flag size={15} weight="bold" aria-hidden="true" className="text-[var(--tw-accent-text)]" />
                  <h3
                    id="controls-heading"
                    className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]"
                  >
                    On-Chain Control Flags
                  </h3>
                </div>
                {result.controlFlags.length === 0 ? (
                  <div className="inline-flex items-center gap-2 rounded-[3px] border border-[var(--tw-risk-low-border)] bg-[var(--tw-risk-low-bg)] px-3 py-2 font-mono text-xs font-medium text-[var(--tw-risk-low-text)]">
                    <ShieldCheck size={15} weight="bold" aria-hidden="true" />
                    <span>No elevated mint authority, freeze authority, or hook flags.</span>
                  </div>
                ) : (
                  <ul className="flex flex-wrap gap-2">
                    {result.controlFlags.map((flag) => (
                      <li
                        key={flag}
                        className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--tw-risk-high-border)] bg-[var(--tw-risk-high-bg)] px-2.5 py-1.5 font-mono text-xs font-semibold text-[var(--tw-risk-high-text)]"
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
                className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]"
              >
                Market Signals Breakdown
              </h3>

              <ul className="space-y-2.5 sm:hidden">
                {signalsList.map((sig) => (
                  <li
                    key={sig.key}
                    className="space-y-2 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--tw-fg-base)]">{sig.label}</span>
                      <span className="font-mono tabular-nums text-sm font-bold text-[var(--tw-fg-base)]">
                        {sig.skipped ? "Skipped" : `${sig.subscore ?? "--"}/100`}
                      </span>
                    </div>
                    <div className="flex gap-4 font-mono tabular-nums text-xs text-[var(--tw-fg-muted)]">
                      <span>
                        Weight: <FormattedNumber value={sig.effectiveWeight * 100} type="percent" />
                      </span>
                      <span>Contrib: +{sig.weightedContribution.toFixed(2)}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--tw-fg-secondary)]">{sig.reason}</p>
                  </li>
                ))}
              </ul>

              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--tw-border-subtle)] font-mono text-[11px] uppercase tracking-wider text-[var(--tw-fg-muted)]">
                      <th scope="col" className="py-2.5 pr-4">Signal</th>
                      <th scope="col" className="py-2.5 pr-4 text-right">Eff. Weight</th>
                      <th scope="col" className="py-2.5 pr-4 text-right">Subscore</th>
                      <th scope="col" className="py-2.5 pr-4 text-right">Contrib</th>
                      <th scope="col" className="py-2.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--tw-border-subtle)]">
                    {signalsList.map((sig) => {
                      const subVal = sig.subscore ?? 0;
                      const barColor =
                        subVal >= 75
                          ? getRiskPalette("CRITICAL").hexVar
                          : subVal >= 50
                            ? getRiskPalette("HIGH").hexVar
                            : subVal >= 25
                              ? getRiskPalette("MODERATE").hexVar
                              : getRiskPalette("LOW").hexVar;

                      return (
                        <tr key={sig.key} className="align-top hover:bg-[var(--tw-bg-hover)]">
                          <td className="py-3 pr-4 font-medium text-[var(--tw-fg-base)]">{sig.label}</td>
                          <td className="py-3 pr-4 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                            <FormattedNumber value={sig.effectiveWeight * 100} type="percent" />
                          </td>
                          <td className="py-3 pr-4 text-right">
                            {sig.skipped ? (
                              <span className="font-mono text-xs text-[var(--tw-fg-muted)]">Skipped</span>
                            ) : (
                              <div className="inline-flex flex-col items-end gap-1">
                                <span className="font-mono tabular-nums font-semibold text-[var(--tw-fg-base)]">
                                  {sig.subscore !== null ? sig.subscore.toFixed(1) : "--"}
                                </span>
                                <span className="h-1 w-14 overflow-hidden rounded-[1px] bg-[var(--tw-track)]">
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
                          <td className="py-3 pr-4 text-right font-mono tabular-nums text-[var(--tw-fg-secondary)]">
                            +{sig.weightedContribution.toFixed(2)}
                          </td>
                          <td className="py-3 text-[var(--tw-fg-secondary)]">{sig.reason}</td>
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
            theme={theme}
            onClose={() => setShareOpen(false)}
          />
        </div>
      ) : null}

      {/* Band 1: Latest scans strip from /api/feed (skeleton while loading, hidden if waking/error) */}
      {showLatestStrip ? (
        <section aria-labelledby="latest-scans-heading" className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3
                id="latest-scans-heading"
                className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]"
              >
                Latest Scans
              </h3>
              <p className="mt-0.5 text-xs text-[var(--tw-fg-muted)]">
                Automated fragility screen, not an accusation or a rug call.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenFeed}
              className="inline-flex shrink-0 items-center gap-1 font-mono text-xs font-semibold text-[var(--tw-accent-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
            >
              <span>Full feed</span>
              <ArrowRight size={12} weight="bold" aria-hidden="true" />
            </button>
          </div>

          {showLatestSkeleton ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-busy="true">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-24 animate-pulse rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-elevated)]"
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {latestFeedItems.map((item) => {
                const lvl = item.level ?? item.riskLevel;
                const pal = getRiskPalette(lvl);
                return (
                  <button
                    key={item.tokenAddress}
                    type="button"
                    onClick={() => {
                      setAddressInput(item.tokenAddress);
                      void runScan(item.tokenAddress, effectiveDeep);
                    }}
                    className="group flex flex-col justify-between gap-2.5 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-elevated)] p-3.5 text-left transition-colors hover:border-[var(--tw-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)] active:scale-[0.99]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-[var(--tw-fg-base)]">
                        {item.symbol ?? "UNKNOWN"}
                      </span>
                      <RiskBadge level={lvl} />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between font-mono text-xs">
                        <span className="font-bold tabular-nums text-[var(--tw-fg-base)]">
                          {item.riskScore.toFixed(1)}
                        </span>
                        <span className="text-[var(--tw-fg-muted)]">
                          {item.liquidityDisplay ? "major pools" : (
                            <FormattedNumber value={item.totalLiquidityUsd} type="fiat_value" context="compact" />
                          )}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-[1px] bg-[var(--tw-track)]">
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.max(4, Math.min(100, item.riskScore))}%`,
                            backgroundColor: pal.hexVar,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* Band 2 & 3: 3-step How It Works + Mini Cohort Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section aria-labelledby="how-it-works-heading" className="lg:col-span-7">
          <div className="watchtower-bezel h-full">
            <div className="watchtower-core flex h-full flex-col justify-between p-5">
              <div className="space-y-4">
                <h3
                  id="how-it-works-heading"
                  className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]"
                >
                  How It Works
                </h3>

                <div className="grid grid-cols-1 divide-y divide-[var(--tw-border-subtle)] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)]">
                  {HOW_IT_WORKS_STEPS.map((step) => (
                    <div key={step.num} className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-12 sm:items-start">
                      <div className="font-mono text-xs font-bold text-[var(--tw-accent-text)] sm:col-span-2">
                        STEP {step.num}
                      </div>
                      <div className="space-y-1 sm:col-span-10">
                        <div className="text-sm font-semibold text-[var(--tw-fg-base)]">
                          {step.title}
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--tw-fg-muted)]">
                          {step.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="mini-cohort-heading" className="lg:col-span-5">
          <div className="watchtower-bezel h-full">
            <div className="watchtower-core flex h-full flex-col justify-between gap-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="mini-cohort-heading"
                  className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--tw-fg-secondary)]"
                >
                  Age Cohort Survival Mini Chart
                </h3>
                <button
                  type="button"
                  onClick={onOpenEvidence}
                  className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[var(--tw-accent-text)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
                >
                  <span>Full Evidence</span>
                  <ArrowRight size={12} weight="bold" aria-hidden="true" />
                </button>
              </div>

              {baselineBuckets.length > 0 ? (
                <CohortFailureChart buckets={baselineBuckets} compact />
              ) : (
                <div className="rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-recessed)] p-4 text-xs text-[var(--tw-fg-muted)]">
                  Cohort survival data loads from /api/study once comparisons settle.
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Band 4: Hackathon & CoinGecko API Attribution Strip (per CoinGecko branding requirements) */}
      <section
        aria-label="Project and data provider attribution"
        className="flex flex-col gap-2 rounded-[4px] border border-[var(--tw-border-subtle)] bg-[var(--tw-bg-elevated)] px-5 py-3.5 text-xs text-[var(--tw-fg-muted)] sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="font-medium text-[var(--tw-fg-secondary)]">
          Built for the Long Tail hackathon, powered by{" "}
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[var(--tw-accent-text)] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--tw-accent)]"
          >
            <span>CoinGecko API</span>
            <ArrowSquareOut size={12} weight="bold" aria-hidden="true" />
          </a>
        </p>
        <p className="font-mono text-xs text-[var(--tw-fg-muted)]">
          On-chain DEX pool data via{" "}
          <a
            href="https://www.geckoterminal.com"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[var(--tw-fg-secondary)] underline underline-offset-2 hover:text-[var(--tw-accent-text)]"
          >
            GeckoTerminal
          </a>
        </p>
      </section>
    </div>
  );
}
