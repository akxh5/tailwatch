# Tailwatch

Solana token market-structure, on-chain control, and survival telemetry CLI built in TypeScript.

## New in this hackathon (from 1 Dec)

- **CoinGecko Onchain Analyzer (`src/client.ts`, `src/analyzer.ts`)**: Aggregates Solana token price, FDV, total liquidity across all pools, top-pool share, oldest-pool creation age (`oldestPoolCreatedAt`), 7d OHLCV volatility/range, and short-horizon (`m5`/`h1`) flow & trader counts, with short-TTL disk caching (`.cache/`) and per-command API usage tracking (`.cache/usage.json`).
- **Solana Mint & Top-Holder Inspection (`src/solanaRpc.ts`)**: Reads SPL Token and Token-2022 mint accounts (mint/freeze authorities and Token-2022 extensions) and computes non-LP/non-curve top-holder concentration via `getTokenLargestAccounts`.
- **Configurable Risk Scoring (`src/scorer.ts`, `src/scoringConfig.ts`)**: Computes a 0–100 composite `riskScore` (`LOW`, `MODERATE`, `HIGH`, `CRITICAL`) from weighted market signals plus an additive on-chain controls bump (up to `+30`, capped at `100`), trust/established discounts, and age-cohort base rate context (`baselines.json`).
- **Cohort Snapshots, Multi-Window Outcome Tracking & Diagnostics (`src/snapshots.ts`, `src/baselines.ts`, `src/metrics.ts`, `src/diagnostics.ts`)**:
  - `snapshot` supports `--min-age-days`, `--max-age-days`, `--age-minutes-min`, `--age-minutes-max`, `--min-liquidity`, and `--max-liquidity` with deduplication across prior `snapshots/*.json`.
  - `compare` supports `24h`, `72h`, and `7d` outcome windows (`collapsed`, `dead`, `migrated`, `stable`) with configurable rules in `src/scoringConfig.ts`.
  - `baselines`, `metrics`, and `diagnostics` report age-cohort failure rates, decile precision/recall, single-feature ROC AUC (including age-normalised `txnsPerMinute`, `buyersPerMinute`, `volumePerMinuteUsd`), effective sample size `N`, and `< 20` low-sample warnings.
- **HTTP API Server (`src/server.ts`, `tailwatch serve`)**: Exposes `/api/health`, `/api/score/:address` (`?deep=1` optional), lazy `/api/feed` (`>= 30` min refresh interval), and `/api/study` (`baselines.json` + latest decile tables), with server-side secret redaction, global `DAILY_CALL_BUDGET` tracking in `.cache/usage.json` (`503 BUDGET_EXHAUSTED` or stale cache fallback), per-IP rate limiting, `15s` request timeouts, `60–300s` TTL cache, and env-configurable CORS.
- **Pre-Registered Empirical Evaluation (`HYPOTHESES.md`, `comparisons/compare_schedule.json`)**: Frozen scoring baseline tagged at `scoring-frozen-2026-12-06` prior to mid-age outcome resolution.

## Existing (EPIC)

- **Static Security Scanning via `@solana-epic/cli` (`src/deepScan.ts`)**:
  - Inspects Token-2022 `transferHook` extensions on mint accounts (`tailwatch deep <mint-address>` or `tailwatch score --deep`).
  - Queries OtterSec's verification API (`https://verify.osec.io`) for verified program metadata (`is_verified`, `repo_url`, `commit`).
  - Shallow-clones verified Anchor repositories into an isolated temporary directory (no builds, installs, or scripts), runs `@solana-epic/cli` static analysis, extracts structured findings with severity and witness paths, sanitizes temp paths and env secrets, and merges findings into `deepScan` and `controlFlags`.

## Setup

```bash
npm install
cp .env.example .env
# Set COINGECKO_API_KEY in .env (and optionally SOLANA_RPC_URL)
npm run build
npm test
```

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
```
