# Known Issues & Planned v2 Scoring Changes

All v1 scoring weights, thresholds, and formulas remain frozen under [`scoring-frozen-2026-12-06`](https://github.com/akxh5/tailwatch/releases/tag/scoring-frozen-2026-12-06) (also reported as `scoringVersion: "frozen-2026-12-06"` in API and CLI score responses) for the pre-registered prospective study described in [HYPOTHESES.md](./HYPOTHESES.md).

The two issues below are documented for **v2** calibration after the v1 validation study completes and will not alter v1 formulas in place.

---

## 1. Liquidity Double-Counting Across Truncated Pool Lists

### What happens in v1
- `totalLiquidityUsd` sums `reserveInUsd` across up to the top 200 pools returned for a token mint (`poolsTruncated` is flagged when the endpoint hits page/cap limits).
- On major / multi-venue tokens (e.g., USDC, SOL, JUP, BONK, WIF), CoinGecko lists overlapping pools, concentrated-liquidity ranges, bridged pairs, and multi-hop routing pools across DEXs. Summing every returned pool inflates `totalLiquidityUsd` beyond real spot depth and distorts `liquidityToFdvRatio` and `volumeToLiquidity24h`.
- Because `poolsTruncated` can trigger on tokens with >200 pools, the summed value is neither complete nor deduplicated.

### v1 display mitigation (non-scoring)
- When `poolsTruncated && isEstablished`, `reasons` strings and report fields display `"aggregate across pools, not meaningful for major tokens"` in place of raw liquidity and liquidity/FDV numbers while keeping the underlying frozen calculation untouched.

### Planned v2 fix
- Deduplicate liquidity per quote asset / canonical venue or cap aggregation to verified primary spot pools (e.g., excluding synthetic/wrapped duplicate quotes or double-sided accounting) so `totalLiquidityUsd` and `liquidityToFdvRatio` reflect executable depth rather than summed multi-pool reserve snapshots.
- Track explicit `poolAggregationMethod` metadata alongside `scoringVersion`.

---

## 2. Single `topPool` Selection Bias

### What happens in v1
- Volatility (`OHLCV` intraday range), `shortHorizon` flow metrics (`m5`/`h1` price change, buys/sells, unique buyers/sellers, 1h volume), and `topPool` metadata are anchored to a single pool selected as `topPool` (highest `reserveInUsd` returned pool).
- On tokens with fragmented liquidity across multiple DEXs, the highest-reserve pool may be a low-volume stable/paired pool, an inactive LP range, or an exotic quote pair rather than the primary price-discovery market.
- Conversely, when activity migrates from an older pool to a newer venue, `topPool`-only OHLCV or 1h order flow can misrepresent current market volatility or trader activity.

### Planned v2 fix
- Compute volume-weighted or activity-weighted composites across active spot pools above a minimum reserve floor, or select the primary OHLCV / flow pool by 24h trading volume rather than static reserve alone.
- Include multi-pool agreement diagnostics (reserve leader vs volume leader divergence) as separate non-v1 features.
