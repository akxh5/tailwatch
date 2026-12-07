import {
  Check,
  Copy,
  Flag,
  MagnifyingGlass,
  Warning,
} from "@phosphor-icons/react";
import { useEffect, useState, type FormEvent } from "react";
import { ApiClientError, fetchTokenScore, isValidSolanaAddress } from "../lib/api";
import type { ScoreResponse } from "../types";
import { DeepScanPanel } from "./DeepScanPanel";
import { FormattedNumber } from "./FormattedNumber";
import { RiskBadge } from "./RiskBadge";
import { EmptyState, ErrorState, LoadingSkeleton } from "./StatePanels";

const SAMPLE_MINTS = [
  { label: "USDC", address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" },
  { label: "JUP", address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { label: "BONK", address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
];

interface ScanViewProps {
  selectedAddress?: string | null;
}

export function ScanView({ selectedAddress }: ScanViewProps) {
  const [addressInput, setAddressInput] = useState(selectedAddress ?? "");
  const [includeDeep, setIncludeDeep] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<{ code?: string; message: string } | null>(null);
  const [result, setResult] = useState<ScoreResponse | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);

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
    try {
      const data = await fetchTokenScore(trimmed, { deep: deepFlag });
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
    if (selectedAddress && isValidSolanaAddress(selectedAddress)) {
      setAddressInput(selectedAddress);
      void runScan(selectedAddress, includeDeep);
    }
    // Only trigger automatic scan when Feed passes a new selectedAddress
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

  const signalsList = result?.subscores ?? result?.signals ?? [];

  return (
    <div className="space-y-6">
      <section
        aria-labelledby="scan-form-title"
        className="rounded-lg border border-stone-200 bg-white p-5"
      >
        <h2 id="scan-form-title" className="text-base font-semibold text-stone-900">
          Scan Solana Token
        </h2>
        <p className="mt-1 max-w-[65ch] text-sm text-stone-600">
          Inspect market structure, on-chain mint authorities, and empirical cohort survival rates.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
          <div className="space-y-2">
            <label htmlFor="solana-mint-input" className="block text-sm font-medium text-stone-900">
              Solana Token Mint Address
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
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
                className="w-full rounded-md border border-stone-300 bg-white px-3 py-2 font-mono text-sm text-stone-900 placeholder:text-stone-400 focus:border-teal-700 focus:outline-2 focus:outline-offset-0 focus:outline-teal-700"
              />
              <button
                type="submit"
                disabled={loading}
                className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 active:scale-[0.98]"
              >
                <MagnifyingGlass size={16} weight="bold" aria-hidden="true" />
                <span>{loading ? "Scanning..." : "Scan Token"}</span>
              </button>
            </div>
            <p id="mint-helper" className="text-xs text-stone-600">
              Base58 address (32 to 44 characters). Live scan pulls CoinGecko market pools and Solana RPC mint metadata.
            </p>
            {validationError ? (
              <p id="mint-error" role="alert" className="text-xs font-medium text-rose-700">
                {validationError}
              </p>
            ) : (
              <span id="mint-error" className="sr-only" />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-800">
              <input
                type="checkbox"
                checked={includeDeep}
                onChange={(e) => setIncludeDeep(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 accent-teal-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
              />
              <span>Include Token-2022 transfer-hook deep scan (?deep=1)</span>
            </label>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-stone-500">Examples:</span>
              {SAMPLE_MINTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setAddressInput(sample.address);
                    void runScan(sample.address, includeDeep);
                  }}
                  className="rounded-md border border-stone-300 bg-stone-50 px-2 py-1 font-mono text-xs font-medium text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 active:scale-[0.98]"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>
        </form>
      </section>

      {loading ? <LoadingSkeleton rows={6} label="Scanning token risk profile" /> : null}

      {!loading && apiError ? (
        <ErrorState
          code={apiError.code}
          message={apiError.message}
          onRetry={() => void runScan(addressInput, includeDeep)}
        />
      ) : null}

      {!loading && !apiError && !result ? (
        <EmptyState
          title="No token scanned yet"
          description="Paste a Solana mint address above (or pick one of the examples) to compute its 0–100 fragility screen, cohort failure base rate, market signals, and mint control flags."
        />
      ) : null}

      {!loading && !apiError && result ? (
        <div className="space-y-5">
          {/* Report Card Header */}
          <section
            aria-labelledby="report-card-title"
            className="rounded-lg border border-stone-200 bg-white p-5 space-y-4"
          >
            <div className="flex flex-col gap-4 border-b border-stone-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 id="report-card-title" className="text-xl font-semibold text-stone-900">
                    {result.symbol ?? "UNKNOWN"}{" "}
                    {result.name ? (
                      <span className="font-normal text-stone-600">— {result.name}</span>
                    ) : null}
                  </h3>
                  {result.isStablecoin ? (
                    <span className="rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">
                      Stablecoin
                    </span>
                  ) : null}
                  {result.isEstablished ? (
                    <span className="rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">
                      Established (&gt;=7d &amp; &gt;$5M)
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-600">
                  <span className="break-all font-mono">{result.tokenAddress}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyMint(result.tokenAddress)}
                    aria-label="Copy token mint address"
                    className="inline-flex items-center gap-1 rounded border border-stone-300 bg-stone-50 px-1.5 py-0.5 font-medium text-stone-700 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                  >
                    {copiedMint ? (
                      <>
                        <Check size={12} weight="bold" aria-hidden="true" className="text-teal-700" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy size={12} weight="regular" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-4 self-start sm:text-right">
                <div>
                  <div className="text-xs font-medium text-stone-500">Fragility Score</div>
                  <div className="mt-0.5 flex items-baseline gap-1 font-mono tabular-nums text-3xl font-bold text-stone-900">
                    <span>{result.riskScore.toFixed(1)}</span>
                    <span className="text-sm font-normal text-stone-500">/ 100</span>
                  </div>
                </div>
                <RiskBadge level={result.level ?? result.riskLevel} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
                <div className="text-xs text-stone-500">Market Structure Score</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-stone-900">
                  {result.marketScore.toFixed(1)}
                  {result.establishedMarketDiscountApplied ? (
                    <span className="ml-1.5 font-sans text-xs font-normal text-stone-600">
                      (raw {result.rawMarketScore.toFixed(1)})
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
                <div className="text-xs text-stone-500">On-Chain Controls Bump</div>
                <div className="mt-1 font-mono tabular-nums text-lg font-semibold text-stone-900">
                  +{result.controlsBump.toFixed(1)}
                  {result.trustDiscountApplied ? (
                    <span className="ml-1.5 font-sans text-xs font-normal text-stone-600">
                      (trust-discounted)
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="rounded-md border border-stone-200 bg-stone-50 p-3">
                <div className="text-xs text-stone-500">Age Cohort Base Rate</div>
                {result.ageBaseline ? (
                  <div className="mt-1 text-sm font-medium text-stone-900">
                    {result.ageBaseline.failureRatePercent !== null ? (
                      <>
                        Tokens in{" "}
                        <span className="font-mono font-semibold">{result.ageBaseline.ageBucket}</span>{" "}
                        failed{" "}
                        <FormattedNumber
                          value={result.ageBaseline.failureRatePercent}
                          type="percent"
                          className="font-semibold"
                        />{" "}
                        in our sample,{" "}
                        <span className="font-mono tabular-nums">
                          n={result.ageBaseline.effectiveSampleSize}
                        </span>
                      </>
                    ) : (
                      <span>
                        Cohort{" "}
                        <span className="font-mono font-semibold">{result.ageBaseline.ageBucket}</span>
                        {" — "}no outcome sample yet (n=0)
                      </span>
                    )}
                    {result.ageBaseline.lowSampleWarning ? (
                      <div className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                        <Warning size={13} weight="bold" aria-hidden="true" />
                        <span>Low sample (&lt;20 failures or survivors)</span>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-1 text-sm text-stone-600">Age cohort unavailable</div>
                )}
              </div>
            </div>
          </section>

          {/* Plain-English Reasons & Control Flags */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section
              aria-labelledby="reasons-heading"
              className="rounded-lg border border-stone-200 bg-white p-5 space-y-3"
            >
              <h3 id="reasons-heading" className="text-sm font-semibold text-stone-900">
                Top Reasons &amp; Attribution
              </h3>
              <ul className="space-y-2 text-sm leading-relaxed text-stone-700">
                {result.reasons.map((reason, idx) => (
                  <li key={idx} className="border-l-2 border-stone-300 pl-3">
                    {reason}
                  </li>
                ))}
              </ul>
            </section>

            <section
              aria-labelledby="controls-heading"
              className="rounded-lg border border-stone-200 bg-white p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Flag size={16} weight="bold" aria-hidden="true" className="text-stone-700" />
                <h3 id="controls-heading" className="text-sm font-semibold text-stone-900">
                  On-Chain Control Flags
                </h3>
              </div>
              {result.controlFlags.length === 0 ? (
                <p className="text-sm text-stone-600">
                  No elevated mint authority, freeze authority, or Token-2022 control flags detected.
                </p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {result.controlFlags.map((flag) => (
                    <li
                      key={flag}
                      className="inline-flex items-center gap-1.5 rounded-full border border-orange-300 bg-orange-50 px-3 py-1 text-xs font-medium text-orange-950"
                    >
                      <Warning size={13} weight="bold" aria-hidden="true" />
                      <span>{flag}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Market Signals Table (Desktop) + Cards (Mobile) */}
          <section
            aria-labelledby="signals-heading"
            className="rounded-lg border border-stone-200 bg-white p-5 space-y-3"
          >
            <h3 id="signals-heading" className="text-sm font-semibold text-stone-900">
              Market Signals Breakdown
            </h3>

            {/* Mobile stacked view */}
            <ul className="space-y-2.5 sm:hidden">
              {signalsList.map((sig) => (
                <li key={sig.key} className="rounded-md border border-stone-200 bg-stone-50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-stone-900">{sig.label}</span>
                    <span className="font-mono tabular-nums text-sm font-semibold text-stone-900">
                      {sig.skipped ? "Skipped" : `${sig.subscore ?? "--"}/100`}
                    </span>
                  </div>
                  <div className="flex gap-4 font-mono tabular-nums text-xs text-stone-600">
                    <span>
                      Weight: <FormattedNumber value={sig.effectiveWeight * 100} type="percent" />
                    </span>
                    <span>Contrib: +{sig.weightedContribution.toFixed(2)}</span>
                  </div>
                  <p className="text-xs text-stone-700">{sig.reason}</p>
                </li>
              ))}
            </ul>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 text-xs font-semibold text-stone-600">
                    <th scope="col" className="py-2 pr-4">Signal</th>
                    <th scope="col" className="py-2 pr-4 text-right">Eff. Weight</th>
                    <th scope="col" className="py-2 pr-4 text-right">Subscore</th>
                    <th scope="col" className="py-2 pr-4 text-right">Contribution</th>
                    <th scope="col" className="py-2">Plain-English Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-200">
                  {signalsList.map((sig) => (
                    <tr key={sig.key} className="align-top">
                      <td className="py-2.5 pr-4 font-medium text-stone-900">{sig.label}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-stone-700">
                        <FormattedNumber value={sig.effectiveWeight * 100} type="percent" />
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-stone-900">
                        {sig.skipped ? "Skipped" : sig.subscore !== null ? sig.subscore.toFixed(1) : "--"}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-stone-800">
                        +{sig.weightedContribution.toFixed(2)}
                      </td>
                      <td className="py-2.5 text-stone-700">{sig.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Deep Scan Section — shown only when present */}
          {result.deepScan ? <DeepScanPanel deepScan={result.deepScan} /> : null}
        </div>
      ) : null}
    </div>
  );
}
