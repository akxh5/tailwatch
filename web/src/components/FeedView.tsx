import { ArrowClockwise, ArrowRight, Funnel } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiClientError, fetchTokenFeed, WAKING_SERVER_MESSAGE } from "../lib/api";
import type { FeedResponse, RiskLevel } from "../types";
import { FormattedNumber } from "./FormattedNumber";
import { getRiskPalette, RiskBadge } from "./RiskBadge";
import { EmptyState, ErrorState, LoadingSkeleton } from "./StatePanels";

interface FeedViewProps {
  onSelectAddress: (address: string) => void;
}

const LEVELS: Array<"ALL" | RiskLevel> = ["ALL", "CRITICAL", "HIGH", "MODERATE", "LOW"];

export function FeedView({ onSelectAddress }: FeedViewProps) {
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [wakingServer, setWakingServer] = useState(false);
  const [error, setError] = useState<{ code?: string; message: string } | null>(null);
  const [levelFilter, setLevelFilter] = useState<"ALL" | RiskLevel>("ALL");

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTokenFeed({ onWakingChange: setWakingServer });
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

  const countsByLevel = useMemo(() => {
    const counts: Record<"ALL" | RiskLevel, number> = {
      ALL: feed?.tokens.length ?? 0,
      CRITICAL: 0,
      HIGH: 0,
      MODERATE: 0,
      LOW: 0,
    };
    for (const tok of feed?.tokens ?? []) {
      const lvl = tok.level ?? tok.riskLevel;
      if (lvl in counts) counts[lvl]++;
    }
    return counts;
  }, [feed]);

  const sortedTokens = useMemo(() => {
    const list = [...(feed?.tokens ?? [])].sort((a, b) => b.riskScore - a.riskScore);
    if (levelFilter === "ALL") return list;
    return list.filter((t) => (t.level ?? t.riskLevel) === levelFilter);
  }, [feed, levelFilter]);

  return (
    <div className="space-y-5">
      <section className="watchtower-bezel">
        <div className="watchtower-core space-y-4 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-[#ECF1F8]">
                Recent Pool Scan Feed
              </h2>
              <p className="mt-0.5 text-sm text-slate-400">
                Latest Solana tokens across new and trending pools ranked by fragility score (30-min lazy refresh cache).
              </p>
            </div>

            <div className="flex items-center gap-3">
              {feed?.updatedAt ? (
                <span className="font-mono text-xs text-slate-400">
                  Updated {new Date(feed.updatedAt).toLocaleTimeString()}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => void loadFeed()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-[3px] border border-white/15 bg-[#0C1017] px-3 py-1.5 font-mono text-xs font-semibold text-[#ECF1F8] hover:border-[#10F4A1]/60 hover:text-[#10F4A1] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
              >
                <ArrowClockwise
                  size={14}
                  weight="bold"
                  aria-hidden="true"
                  className={loading ? "animate-spin text-[#10F4A1]" : ""}
                />
                <span>{loading ? "Refreshing..." : "Refresh"}</span>
              </button>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3.5"
            role="group"
            aria-label="Filter tokens by risk level"
          >
            <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-slate-400">
              <Funnel size={13} weight="bold" aria-hidden="true" />
              <span>Filter:</span>
            </span>
            {LEVELS.map((lvl) => {
              const active = levelFilter === lvl;
              const palette = lvl === "ALL" ? null : getRiskPalette(lvl);
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2.5 py-1 font-mono text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] ${
                    active
                      ? "border-[#10F4A1] bg-[#10F4A1] text-[#05140D]"
                      : "border-white/15 bg-[#0C1017] text-slate-300 hover:border-white/30 hover:text-white"
                  }`}
                >
                  {palette && !active ? (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-[1px]"
                      style={{ backgroundColor: palette.hex }}
                    />
                  ) : null}
                  <span>{lvl}</span>
                  <span
                    className={`tabular-nums text-[11px] ${
                      active ? "text-[#05140D]/80" : "text-slate-400"
                    }`}
                  >
                    ({countsByLevel[lvl]})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {loading && !feed ? (
        <LoadingSkeleton
          rows={6}
          label="Loading token feed"
          notice={wakingServer ? WAKING_SERVER_MESSAGE : null}
        />
      ) : null}

      {!loading && error ? (
        <ErrorState code={error.code} message={error.message} onRetry={() => void loadFeed()} />
      ) : null}

      {!loading && !error && feed && sortedTokens.length === 0 ? (
        <EmptyState
          title="No tokens match filter"
          description="Try clearing the active risk level filter or refreshing the server scan."
          actionLabel="Show All Levels"
          onAction={() => setLevelFilter("ALL")}
        />
      ) : null}

      {sortedTokens.length > 0 ? (
        <>
          {/* Mobile stacked cards with inline risk bar */}
          <ul className="space-y-3 md:hidden">
            {sortedTokens.map((tok, idx) => {
              const level = tok.level ?? tok.riskLevel;
              const palette = getRiskPalette(level);
              const pct = Math.max(2, Math.min(100, tok.riskScore));
              return (
                <motion.li
                  key={tok.tokenAddress}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, delay: Math.min(idx * 0.03, 0.35) }}
                  className="watchtower-bezel"
                >
                  <div className="watchtower-core space-y-3 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-[#ECF1F8]">
                            {tok.symbol ?? "UNKNOWN"}
                          </span>
                          <span className="rounded-[2px] border border-white/15 bg-[#0C1017] px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                            {tok.source}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-slate-400">
                          {tok.tokenAddress.slice(0, 6)}...{tok.tokenAddress.slice(-4)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-lg font-bold text-[#ECF1F8]">
                          {tok.riskScore.toFixed(1)}
                        </span>
                        <RiskBadge level={level} />
                      </div>
                    </div>

                    {/* Risk meter bar */}
                    <div className="h-2 w-full overflow-hidden rounded-[1px] bg-white/10">
                      <div
                        className="h-full"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: palette.hex,
                        }}
                      />
                    </div>

                    <dl className="grid grid-cols-3 gap-2 border-t border-white/10 pt-2.5 text-xs">
                      <div>
                        <dt className="font-mono text-[10px] uppercase text-slate-400">Price</dt>
                        <dd className="mt-0.5 text-[#ECF1F8]">
                          <FormattedNumber value={tok.priceUsd} type="token_price" context="compact" />
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[10px] uppercase text-slate-400">Liquidity</dt>
                        <dd className="mt-0.5 text-[#ECF1F8]">
                          {tok.liquidityDisplay ? (
                            <span className="text-[11px] text-slate-300">{tok.liquidityDisplay}</span>
                          ) : (
                            <FormattedNumber
                              value={tok.totalLiquidityUsd}
                              type="fiat_value"
                              context="compact"
                            />
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[10px] uppercase text-slate-400">24h Vol</dt>
                        <dd className="mt-0.5 text-[#ECF1F8]">
                          <FormattedNumber value={tok.volume24hUsd} type="fiat_value" context="compact" />
                        </dd>
                      </div>
                    </dl>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="truncate font-mono text-xs text-slate-400">
                        {tok.primaryDrivers.join(" / ") || "none"}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelectAddress(tok.tokenAddress)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[#10F4A1]/40 bg-[#0B3D2C]/50 px-2.5 py-1 font-mono text-xs font-semibold text-[#10F4A1] hover:bg-[#0B3D2C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
                      >
                        <span>Inspect</span>
                        <ArrowRight size={12} weight="bold" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </motion.li>
              );
            })}
          </ul>

          {/* Desktop telemetry table with colored risk bars */}
          <div className="hidden watchtower-bezel md:block">
            <div className="watchtower-core overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                <tr className="border-b border-white/10 bg-[#0C1017] font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    <th scope="col" className="px-3 py-3">Token</th>
                    <th scope="col" className="px-2.5 py-3">Source</th>
                    <th scope="col" className="px-2.5 py-3 text-right">Price</th>
                    <th scope="col" className="px-2.5 py-3 text-right">Liquidity</th>
                    <th scope="col" className="px-2.5 py-3 text-right">24h Vol</th>
                    <th scope="col" className="px-2.5 py-3">Fragility</th>
                    <th scope="col" className="px-2.5 py-3">Level</th>
                    <th scope="col" className="px-2.5 py-3">Drivers</th>
                    <th scope="col" className="px-3 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8">
                  {sortedTokens.map((tok) => {
                    const level = tok.level ?? tok.riskLevel;
                    const palette = getRiskPalette(level);
                    const pct = Math.max(3, Math.min(100, tok.riskScore));

                    return (
                      <tr key={tok.tokenAddress} className="hover:bg-white/[0.03]">
                        <td className="px-3 py-3">
                          <div className="font-semibold text-[#ECF1F8]">
                            {tok.symbol ?? "UNKNOWN"}
                          </div>
                          <div className="font-mono text-xs text-slate-400">
                            {tok.tokenAddress.slice(0, 6)}...{tok.tokenAddress.slice(-4)}
                          </div>
                        </td>
                        <td className="px-2.5 py-3">
                          <span className="whitespace-nowrap rounded-[2px] border border-white/15 bg-[#0C1017] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                            {tok.source}
                          </span>
                        </td>
                        <td className="px-2.5 py-3 text-right whitespace-nowrap text-[#ECF1F8]">
                          <FormattedNumber
                            value={tok.priceUsd}
                            type="token_price"
                            context="compact"
                            copyable
                          />
                        </td>
                        <td className="px-2.5 py-3 text-right text-[#ECF1F8]">
                          {tok.liquidityDisplay ? (
                            <span className="inline-block max-w-[165px] text-[11px] leading-snug text-slate-400">
                              {tok.liquidityDisplay}
                            </span>
                          ) : (
                            <FormattedNumber
                              value={tok.totalLiquidityUsd}
                              type="fiat_value"
                              context="compact"
                            />
                          )}
                        </td>
                        <td className="px-2.5 py-3 text-right whitespace-nowrap text-[#ECF1F8]">
                          <FormattedNumber
                            value={tok.volume24hUsd}
                            type="fiat_value"
                            context="compact"
                          />
                        </td>
                        <td className="px-2.5 py-3">
                          <div className="flex items-center gap-2">
                            <span className="w-9 text-right font-mono tabular-nums font-bold text-[#ECF1F8]">
                              {tok.riskScore.toFixed(1)}
                            </span>
                            <div
                              className="h-2.5 w-16 overflow-hidden rounded-[1px] bg-white/10"
                              aria-label={`Risk score ${tok.riskScore.toFixed(1)} out of 100`}
                            >
                              <div
                                className="h-full transition-[width] duration-300"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: palette.hex,
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="px-2.5 py-3">
                          <RiskBadge level={level} />
                        </td>
                        <td className="max-w-[175px] px-2.5 py-3 font-mono text-xs text-slate-300">
                          {tok.primaryDrivers.join(", ") || "none"}
                        </td>
                        <td className="px-3 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onSelectAddress(tok.tokenAddress)}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-[2px] border border-white/15 bg-[#0C1017] px-2.5 py-1 font-mono text-xs font-semibold text-[#ECF1F8] hover:border-[#10F4A1]/60 hover:text-[#10F4A1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10F4A1] active:scale-[0.98]"
                          >
                            <span>Inspect</span>
                            <ArrowRight size={12} weight="bold" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
