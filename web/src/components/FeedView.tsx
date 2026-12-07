import { ArrowClockwise, ArrowRight, Funnel } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiClientError, fetchTokenFeed } from "../lib/api";
import type { FeedResponse, RiskLevel } from "../types";
import { FormattedNumber } from "./FormattedNumber";
import { RiskBadge } from "./RiskBadge";
import { EmptyState, ErrorState, LoadingSkeleton } from "./StatePanels";

interface FeedViewProps {
  onSelectAddress: (address: string) => void;
}

const LEVELS: Array<"ALL" | RiskLevel> = ["ALL", "CRITICAL", "HIGH", "MODERATE", "LOW"];

export function FeedView({ onSelectAddress }: FeedViewProps) {
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [levelFilter, setLevelFilter] = useState<"ALL" | RiskLevel>("ALL");

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTokenFeed();
      setFeed(data);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({
          code: "NETWORK_ERROR",
          message: err instanceof Error ? err.message : "Failed to load feed.",
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const sortedTokens = useMemo(() => {
    const list = [...(feed?.tokens ?? [])].sort((a, b) => b.riskScore - a.riskScore);
    if (levelFilter === "ALL") return list;
    return list.filter((t) => (t.level ?? t.riskLevel) === levelFilter);
  }, [feed, levelFilter]);

  return (
    <div className="space-y-5">
      <section className="rounded-lg border border-stone-200 bg-white p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-stone-900">
              Recent Pool Scan Feed
            </h2>
            <p className="mt-0.5 text-sm text-stone-600">
              Latest 30 Solana tokens from new &amp; trending pools sorted by fragility score (30-min lazy refresh cache).
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadFeed()}
            disabled={loading}
            className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-stone-300 bg-stone-50 px-3 py-1.5 text-sm font-medium text-stone-800 hover:bg-stone-100 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 active:scale-[0.98]"
          >
            <ArrowClockwise size={15} weight="bold" aria-hidden="true" />
            <span>{loading ? "Loading..." : "Refresh"}</span>
          </button>
        </div>

        {feed ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 pt-3">
            <div className="flex flex-wrap items-center gap-3 text-xs text-stone-600">
              <span>
                Updated: <span className="font-mono">{new Date(feed.updatedAt).toLocaleString()}</span>
              </span>
              <span className="rounded-full border border-stone-300 bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
                {feed.stale ? "Stale Cache (Budget / Refresh Pending)" : feed.cached ? "Cached" : "Fresh"}
              </span>
              <span className="font-mono tabular-nums">{sortedTokens.length} shown</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by risk level">
              <Funnel size={14} weight="regular" aria-hidden="true" className="text-stone-500 mr-1" />
              {LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  aria-pressed={levelFilter === lvl}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                    levelFilter === lvl
                      ? "bg-teal-700 text-white"
                      : "border border-stone-300 bg-stone-50 text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {loading && !feed ? <LoadingSkeleton rows={6} label="Loading token feed" /> : null}

      {!loading && error ? (
        <ErrorState code={error.code} message={error.message} onRetry={() => void loadFeed()} />
      ) : null}

      {!loading && !error && sortedTokens.length === 0 ? (
        <EmptyState
          title="No tokens match this filter"
          description="Try selecting ALL risk levels or refresh the feed once CoinGecko quota is available."
          actionLabel="Show All"
          onAction={() => setLevelFilter("ALL")}
        />
      ) : null}

      {sortedTokens.length > 0 ? (
        <>
          {/* Mobile card layout */}
          <ul className="space-y-3 md:hidden">
            {sortedTokens.map((tok) => (
              <li
                key={tok.tokenAddress}
                className="rounded-lg border border-stone-200 bg-white p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-stone-900">
                        {tok.symbol ?? "UNKNOWN"}
                      </span>
                      <span className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 font-mono text-[11px] text-stone-600">
                        {tok.source}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-xs text-stone-500">
                      {tok.tokenAddress}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono tabular-nums text-lg font-bold text-stone-900">
                      {tok.riskScore.toFixed(1)}
                    </div>
                    <RiskBadge level={tok.level ?? tok.riskLevel} className="mt-1" />
                  </div>
                </div>

                <dl className="grid grid-cols-3 gap-2 border-t border-stone-100 pt-2.5 text-xs">
                  <div>
                    <dt className="text-stone-500">Price</dt>
                    <dd className="mt-0.5 text-stone-900">
                      <FormattedNumber value={tok.priceUsd} type="token_price" context="compact" />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">Liquidity</dt>
                    <dd className="mt-0.5 text-stone-900">
                      <FormattedNumber value={tok.totalLiquidityUsd} type="fiat_value" context="compact" />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-stone-500">24h Vol</dt>
                    <dd className="mt-0.5 text-stone-900">
                      <FormattedNumber value={tok.volume24hUsd} type="fiat_value" context="compact" />
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="truncate text-xs text-stone-600">
                    {tok.primaryDrivers.join(" · ") || "—"}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectAddress(tok.tokenAddress)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-stone-300 bg-stone-50 px-2.5 py-1 text-xs font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
                  >
                    <span>Inspect</span>
                    <ArrowRight size={12} weight="bold" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto rounded-lg border border-stone-200 bg-white md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-semibold text-stone-600">
                  <th scope="col" className="px-4 py-3">Token</th>
                  <th scope="col" className="px-3 py-3">Source</th>
                  <th scope="col" className="px-3 py-3 text-right">Price</th>
                  <th scope="col" className="px-3 py-3 text-right">Liquidity</th>
                  <th scope="col" className="px-3 py-3 text-right">24h Vol</th>
                  <th scope="col" className="px-3 py-3 text-right">Score</th>
                  <th scope="col" className="px-3 py-3">Level</th>
                  <th scope="col" className="px-3 py-3">Primary Drivers</th>
                  <th scope="col" className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200">
                {sortedTokens.map((tok) => (
                  <tr key={tok.tokenAddress} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-stone-900">{tok.symbol ?? "UNKNOWN"}</div>
                      <div className="font-mono text-xs text-stone-500">
                        {tok.tokenAddress.slice(0, 6)}...{tok.tokenAddress.slice(-4)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="rounded border border-stone-200 bg-stone-50 px-1.5 py-0.5 font-mono text-xs text-stone-700">
                        {tok.source}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <FormattedNumber value={tok.priceUsd} type="token_price" context="compact" copyable />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <FormattedNumber value={tok.totalLiquidityUsd} type="fiat_value" context="compact" />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <FormattedNumber value={tok.volume24hUsd} type="fiat_value" context="compact" />
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-stone-900">
                      {tok.riskScore.toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5">
                      <RiskBadge level={tok.level ?? tok.riskLevel} />
                    </td>
                    <td className="px-3 py-2.5 text-xs text-stone-700">
                      {tok.primaryDrivers.join(", ") || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectAddress(tok.tokenAddress)}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 active:scale-[0.98]"
                      >
                        <span>Inspect</span>
                        <ArrowRight size={12} weight="bold" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
