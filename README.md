# Tailwatch

Solana token fragility scanner, empirical survival study, and Token-2022 transfer-hook security analyzer built in TypeScript and React.

Tailwatch is an empirical market-structure and on-chain fragility screen, not financial advice and not an accusation against any token or team.

- **Live Web App:** https://tailwatch-five.vercel.app
- **Live API:** https://tailwatch-otys.onrender.com
- **Repository:** https://github.com/akxh5/tailwatch

Data powered by [CoinGecko API](https://www.coingecko.com/en/api) and on-chain DEX pool telemetry via [GeckoTerminal](https://www.geckoterminal.com).

---

## New in this hackathon (from 1 Dec)

- **CoinGecko Onchain Analyzer (`src/client.ts`, `src/analyzer.ts`)**: Aggregates Solana token price, FDV, total liquidity across pools, top-pool concentration share, oldest-pool creation age (`oldestPoolCreatedAt`), 7d OHLCV intraday range/volatility, and short-horizon (`m5`/`h1`) flow and trader counts, with short-TTL disk caching (`.cache/`) and per-command API call tracking (`.cache/usage.json`).
- **Solana Mint & Top-Holder Inspection (`src/solanaRpc.ts`)**: Reads SPL Token and Token-2022 mint accounts (mint/freeze authorities and Token-2022 extensions) and computes non-LP/non-curve top-holder concentration via `getTokenLargestAccounts`.
- **Configurable Risk Scoring (`src/scorer.ts`, `src/scoringConfig.ts`)**: Computes a 0–100 composite `riskScore` (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`) from weighted market signals plus an additive on-chain controls bump (up to `+30`, capped at `100`), established/trust discounts, compact formatting, truncated-major liquidity guards, and `scoringVersion` (`frozen-2026-12-06`).
- **Cohort Snapshots, Multi-Window Outcome Tracking & Diagnostics (`src/snapshots.ts`, `src/baselines.ts`, `src/metrics.ts`, `src/diagnostics.ts`)**:
  - `snapshot` supports `--min-age-days`, `--max-age-days`, `--age-minutes-min`, `--age-minutes-max`, `--min-liquidity`, and `--max-liquidity` with deduplication across prior `snapshots/*.json`.
  - `compare` supports `24h`, `72h`, and `7d` outcome windows (`collapsed`, `dead`, `migrated`, `stable`) with frozen rules in `src/scoringConfig.ts`.
  - `baselines`, `metrics`, and `diagnostics` report age-cohort failure rates, decile precision/recall, single-feature ROC AUC (including age-normalised `txnsPerMinute`, `buyersPerMinute`, `volumePerMinuteUsd`), effective sample size `N`, and `< 20` low-sample warnings.
- **HTTP API Server (`src/server.ts`, `npm run start:api`)**: Exposes `/api/health`, `/api/score/:address` (`?deep=1` gated by `ENABLE_DEEP`), lazy `/api/feed` (`>= 30` min refresh interval), and `/api/study` (`baselines.json` + latest decile tables), with server-side secret redaction, global `DAILY_CALL_BUDGET` enforcement (`503 BUDGET_EXHAUSTED` or stale cache fallback), per-IP rate limiting, `15s` request timeouts, `60–300s` TTL cache, and configurable CORS.
- **Web Watchtower (`web/`)**: React + Vite + Tailwind dual-theme (system preference + persisted sun/moon toggle) UI featuring a dynamic `/api/study` hero with Wilson 95% confidence interval, radar sweep motif, animated SVG risk gauge with count-up, client-side `1200x675` PNG report-card X sharing, feed risk bars and filters, cohort/decile Evidence charts with explicit `<20` low-sample indicators, and 90-second cold-start auto-retry.
- **Pre-Registered Empirical Evaluation (`HYPOTHESES.md`, `comparisons/compare_schedule.json`)**: Scoring parameters frozen at Git tag [`scoring-frozen-2026-12-06`](https://github.com/akxh5/tailwatch/releases/tag/scoring-frozen-2026-12-06) prior to mid-age outcome resolution.

## Existing (EPIC)

- **Static Security Scanning via `@solana-epic/cli` (`src/deepScan.ts`)**:
  - Inspects Token-2022 `transferHook` extensions on mint accounts (`tailwatch deep <mint-address>` or `tailwatch score --deep`).
  - Queries OtterSec's verification API (`https://verify.osec.io`) for verified program metadata (`is_verified`, `repo_url`, `commit`).
  - Shallow-clones verified Anchor repositories into an isolated temporary directory (no builds, installs, or scripts; `30s` clone timeout and `50 MB` cap in server mode), runs `@solana-epic/cli` static analysis, extracts structured findings with severity and witness paths, sanitizes temp paths and env secrets, and merges findings into `deepScan` and `controlFlags`.

---

## Setup

### 1. Clone and configure backend / CLI

```bash
git clone https://github.com/akxh5/tailwatch.git
cd tailwatch
cp .env.example .env
```

Edit `.env` (or pass environment variables directly; see [`.env.example`](./.env.example) and [`DEPLOY.md`](./DEPLOY.md)):

| Variable | Required | Default | Description |
|---|---|---|---|
| `COINGECKO_API_KEY` | Yes (for live scans/snapshots) | — | CoinGecko Pro Onchain API key (server-side only) |
| `SOLANA_RPC_URL` | No | `https://api.mainnet-beta.solana.com` | Solana JSON-RPC endpoint |
| `PORT` | No | `3000` | HTTP server port (`serve`) |
| `CORS_ORIGIN` | Recommended | `*` | Allowed frontend origin(s) for HTTP API |
| `DAILY_CALL_BUDGET` | Recommended | unlimited | Daily UTC CoinGecko API call budget tracked in `.cache/usage.json` |
| `ENABLE_DEEP` | No | `false` in `production` / `true` in dev | Enables `/api/score/:address?deep=1` repo cloning & EPIC scan |
| `DEEP_CLONE_TIMEOUT_MS` | No | `30000` | Deep-scan shallow clone timeout (ms) |
| `DEEP_MAX_REPO_MB` | No | `50` | Maximum cloned repository size (MB) |
| `TAILWATCH_CACHE_TTL_SECONDS` | No | `60` | Disk cache TTL for CoinGecko / RPC calls |
| `TAILWATCH_SERVER_CACHE_TTL_SECONDS` | No | `120` | HTTP response cache TTL (clamped `60–300`s) |
| `TAILWATCH_FEED_REFRESH_MINUTES` | No | `30` | Minimum interval between live `/api/feed` refreshes |
| `TAILWATCH_RATE_LIMIT_MAX` | No | `60` | Max requests per IP per window |
| `TAILWATCH_RATE_LIMIT_WINDOW_MS` | No | `60000` | Rate-limit window (ms) |

### 2. Install, build, test, and run backend / CLI

```bash
npm ci
npm run build
npm test
npm run start:api
```

### 3. Build, test, and run the frontend (`web/`)

```bash
cd web
npm ci
npm test
VITE_API_URL=http://localhost:3000 npm run build
VITE_API_URL=http://localhost:3000 npm run dev
```

See [`DEPLOY.md`](./DEPLOY.md) for Docker and Vercel/Render production deployment steps.

---

## CLI Commands

```bash
node dist/index.js <solana-token-address>
node dist/index.js score <address|file|dir>... [--json|--table|--deep|--no-deep|--no-rpc|--no-cache]
node dist/index.js deep <mint-address> [--no-cache]
node dist/index.js mint <solana-token-address> [--no-cache]
node dist/index.js ottersec <program-id> [--no-cache]
node dist/index.js snapshot [N] [--min-age-days <d> --max-age-days <d> --age-minutes-min <m> --age-minutes-max <m> --min-liquidity <usd> --max-liquidity <usd>]
node dist/index.js compare [snapshot-file] [--window=24h|72h|7d] [--reclassify <cmp.json>] [--json]
node dist/index.js metrics [snapshot] <compare> [--target=failed|collapsed] [--json]
node dist/index.js diagnostics <snap> <cmp>... [--json]
node dist/index.js baselines [--json]
node dist/index.js serve [--port=3000]
```

---

## Empirical Validation Study

- **Pre-registration & Protocol:** [`HYPOTHESES.md`](./HYPOTHESES.md) (`2026-12-06`), including the Addendum designating `H6` as primary hypothesis (`25` formal tests + `2` descriptive sanity checks), replacing fixed AUC cutoffs with bootstrap 95% CI lower bound `> 0.50`, and locking `outcomeRules` prior to mid-age outcome evaluation.
- **Frozen Model Tag:** [`scoring-frozen-2026-12-06`](https://github.com/akxh5/tailwatch/releases/tag/scoring-frozen-2026-12-06) (`scoringVersion: "frozen-2026-12-06"`).

### What Ran and When

- **2026-12-06 (Snapshots & `< 6.5h` Compares):**
  - Collected 3 initial new/trending snapshots (`07-45-12` `N=4`, `08-01-23` `N=100`, `08-20-30` `N=100`) and 4 deduplicated mid-age `1–30d` batches (`14:38`–`14:54 UTC`, `50 + 50 + 75 + 28 = 203` tokens).
  - Ran short-window compares on `2026-12-06`: `compare_0h.json`, `compare_1h.json`, `compare_6h.json`, `compare_082030_5.82h.json`, `compare_080123_6.25h.json`, and `compare_082030_5.95h.json`.
- **2026-12-07 (`~27h` Compares, Initial Baselines & Diagnostics):**
  - Ran `24h`-window compares on the 3 initial snapshots (`compare_074512_27.17h.json` at `27.17h`, `compare_080123_26.91h.json` at `26.91h`, `compare_082030_26.61h.json` at `26.61h`).
- **2026-12-15 (`~8.9d` Mid-Age `--window=7d` Compares, Final Baselines & Hypothesis Evaluation):**
  - Because scheduled timers did not auto-fire at `72h` (`2026-12-09`) or `7d` (`2026-12-13`), no `24h`/`72h` mid-age compares exist; `--window=7d` compares ran manually on the 4 mid-age batches on `2026-12-15T13:31Z–13:32Z` at **`214.64h–214.88h` (~8.9 days)** (`compare_143849_214.88h.json`, `compare_144827_214.72h.json`, `compare_145035_214.70h.json`, `compare_145426_214.64h.json`).
  - Regenerated [`baselines.json`](./baselines.json) (`Effective N = 384`: `244` failed, `140` surviving), [`comparisons/baselines_214.64h_214.88h.txt`](./comparisons/baselines_214.64h_214.88h.txt), [`comparisons/diagnostics_midage_214.64h_214.88h.txt`](./comparisons/diagnostics_midage_214.64h_214.88h.txt), and [`RESULTS.md`](./RESULTS.md).

### Observed Results Summary & Low-Sample Caveat

From [`baselines.json`](./baselines.json) (`Effective N = 384` deduplicated across `~27h` and `~8.9d` compares) and full pre-registered hypothesis testing in **[`RESULTS.md`](./RESULTS.md)**:

| Age Cohort | Eff. N | Collapsed | Dead | Failed | Surviving | Failure Rate | Low-Sample Caveat (`<20` fail or surv) |
|---|---:|---:|---:|---:|---:|---:|---|
| `under 1h` (`~27h`) | 160 | 38 | 113 | 151 | 9 | 94.4% | `WARN <20` (`surv=9`) |
| `1-6h` | 1 | 1 | 0 | 1 | 0 | 100.0% | `WARN <20` (`fail=1, surv=0`) |
| `6-24h` | 2 | 1 | 0 | 1 | 1 | 50.0% | `WARN <20` (`fail=1, surv=1`) |
| `1-7d` (`~8.9d`) | 136 | 63 | 20 | 83 | 53 | 61.0% | `ok` (`>=20` both) |
| `7-30d` (`~8.9d`) | 73 | 7 | 1 | 8 | 65 | 11.0% | `WARN <20` (`fail=8`) |
| `30d+` (`~8.9d`) | 12 | 0 | 0 | 0 | 12 | 0.0% | `WARN <20` (`fail=0, surv=12`) |

- **Primary (`H6`) — Partial Pass:** On the frozen mid-age cohort (`N = 203`, `88` failed / `115` surviving at `~8.9d`), composite `riskScore` discriminated failure with **AUC = 0.7978** (bootstrap 95% CI **`[0.7329, 0.8595]`**; `1-7d` `N = 132`: **0.7207** `[0.6204, 0.8126]`). However, explicit risky mint/extension control flags (`n = 12 < 20`) failed less often (`8.33%` vs `45.55%`, `p = 0.0139`), so `marketScore` alone scored higher (`0.8292` `[0.7693, 0.8854]`).
- **Secondary & Exploratory (`H4`, `H5`, `H3`):** All `5` observed CoinGecko market features in `H4` passed on pooled mid-age (`tokenAgeDays` SepAUC `0.8311`, `largestIntradayRange7dPct` `0.8128`, `liquidityToFdv` `0.6699`, `totalLiquidityUsd` `0.6338`, `topPoolLiquidityShare` `0.6041`); holder concentration (`N = 0`) and `72h` horizon could not be evaluated. `H5` extreme turnover tails failed (either `< 20` tail samples or opposite direction for `< 0.1x`). Exploratory `< 1h` velocity (`H3`) was underpowered (`survN = 3`).
- Full tables, bootstrap CIs, Fisher exact p-values, and protocol deviations (`~8.9d` instead of `72h`/`7d`) are documented in **[`RESULTS.md`](./RESULTS.md)**.

---

## Known Limitations

See [`KNOWN_ISSUES.md`](./KNOWN_ISSUES.md) for details on planned **v2** calibration changes:

1. **Liquidity double-counting across truncated pool lists:** Major multi-venue tokens with `> 200` pools have overlapping/CLMM pools summed into `totalLiquidityUsd`, inflating liquidity depth and distorting `liquidityToFdv`. v1 mitigates display misleadingness by substituting `"aggregate across pools, not meaningful for major tokens"` when `poolsTruncated && isEstablished`, while leaving frozen v1 scoring formulas unchanged.
2. **Single `topPool` selection bias:** OHLCV volatility and short-horizon (`m5`/`h1`) flow come strictly from the single highest-reserve pool, which may lag migrated or highest-volume spot pools.
3. **Production RPC / deep-scan constraints:** When `ENABLE_DEEP=false` (production default) or when public Solana RPC rate-limits `getTokenLargestAccounts`, those sub-checks are skipped and reflected cleanly in the response/UI.
