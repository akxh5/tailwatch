# Pre-Registered Hypotheses — Tailwatch Solana Token Survival Study

**Pre-registration timestamp:** `2026-12-06` (`2026-12-06T14:47:00Z` / `2026-12-06T20:17:00+05:30`)  
**Status:** Committed **before** any mid-age (`1–30d`) token outcomes (`24h`, `72h`, `7d`) are computed.

---

## 1. Study Cohorts & Outcome Definitions

### 1.1 Existing Prior Data (Already Observed, `< 6.5h` Windows Only)
Prior to this pre-registration, only two `< 6.5h` outcome runs (`comparisons/compare_080123_6.25h.json`, `comparisons/compare_082030_5.95h.json`) have been evaluated, covering `N = 179` deduplicated tokens (`failed = 156`, `surviving = 23`), dominated by `under 1h` new pools (`158` tokens, `97.5%` failed). In `1-7d` and `7-30d` cohorts, prior sample sizes are `N = 4` (`1` failed) and `N = 2` (`0` failed) respectively. No mid-age snapshot (`1–30d`, `$5k–$5M` liquidity) has been compared yet.

### 1.2 Mid-Age Cohort Sampling Frame (`--min-age-days 1 --max-age-days 30 --min-liquidity 5000 --max-liquidity 5000000`)
- Target sample: `N ≈ 150–200` deduplicated Solana tokens across multiple batches, aged `1–30` days (measured from `oldestPoolCreatedAt`), with total liquidity between `$5,000` and `$5,000,000`.
- Fixed-age new-token cohort: under-1h tokens sampled using `--age-minutes-min` / `--age-minutes-max` to isolate age confounding from early-life velocity.

### 1.3 Outcome Rules (`src/scoringConfig.ts` -> `outcomeRules`)
- **Mid-age (`tokenAgeDays >= 1` or `24h` / `72h` / `7d` windows):**
  - `collapsed`: price down `>= 70%` (`<= -70%`), OR total liquidity down `>= 50%` (`<= -50%`) without migration to a replacement pool.
  - `dead`: `>= 1h` elapsed and `24h` volume `<= $100`.
  - `failed`: `collapsed || dead`.
- **Short-term (`tokenAgeDays < 1` at `< 24h` windows):**
  - `collapsed`: price down `> 80%` (`<= -80%`), OR total liquidity down `> 80%` (`<= -80%`) without replacement pool.
  - `dead`: `>= 1h` elapsed and (`h1 txns <= 1` or `h1 volume <= $10`).
  - `failed`: `collapsed || dead`.
- **Minimum statistical reporting threshold:** Every cohort table reports effective sample size `N` and flags `< 20` failures or `< 20` survivors as low-sample. Scoring weights in `src/scoringConfig.ts` remain frozen until at least `>= 20` failures and `>= 20` survivors are observed in the target cohort.

---

## 2. Pre-Registered Hypotheses

### H1 — Age-Gradient Base Rate
Failure rates fall across age cohorts (`under 1h` > `1-6h` > `6-24h` > `1-7d` > `7-30d` > `30d+`). Specifically, the `1-7d` and `7-30d` mid-age cohorts (`$5k–$5M` liquidity) will have strictly lower 24h and 72h failure rates than the `under 1h` cohort (`97.5%` failed within ~6h), and `1-7d` will experience a higher failure rate than `7-30d`.

### H2 — Horizon Accumulation Within Mid-Age Tokens
Within the `1–30d` mid-age cohort (`$5k–$5M` liquidity), cumulative `failed` rate will increase monotonically across evaluation horizons: `24h < 72h < 7d`, with a larger share of mid-age failures driven by `collapsed` (`>= 50%` liquidity drain or `>= 70%` price drop) rather than immediate `dead` volume (`<= $100`) at 24h.

### H3 — Activity Velocity vs. Age Confounding in `< 1h` Tokens
In `< 1h` tokens, raw `h1` activity (`txnsH1`, `buyers`, `volumeH1Usd`) showed `SepAUC > 0.92` (`lower->fail`) partly because older tokens within the `under 1h` bucket had both longer survival and more accumulated time. When controlling for age via:
1. Age-normalised rates (`txnsPerMinute`, `buyersPerMinute`, `volumePerMinuteUsd`), and
2. Fixed-age-minute windows (`--age-minutes-min` / `--age-minutes-max`),

higher per-minute activity (`txnsPerMinute`, `buyersPerMinute`, `volumePerMinuteUsd`) will still predict survival (`lower->fail`), but with lower `SepAUC` than unnormalised `h1` counts (`SepAUC` expected in `0.65–0.85` rather than `> 0.92`).

### H4 — Mid-Age Structural & Liquidity Predictors (`1–30d`, `$5k–$5M` Liquidity)
Once extreme outliers (`> $5M` established tokens and `< 24h` pump launches) are excluded:
- Lower `totalLiquidityUsd`, higher `topPoolLiquidityShare` (single-pool dependency), lower `liquidityToFdv`, higher `largestIntradayRange7dPct`, and younger `tokenAgeDays` (`1-7d` vs `7-30d`) will individually separate mid-age `failed` from `surviving` tokens at `72h` and `7d` (`SepAUC >= 0.60`, provided `failed >= 20` and `surviving >= 20`).
- Higher non-LP holder concentration (`top1HolderExclLpShare`, `top10HoldersExclLpShare`) when available from RPC will be positively associated with mid-age failure (`higher->fail`, `SepAUC >= 0.60`).

### H5 — Extreme Volume-to-Liquidity Turnover Risk
Among mid-age (`1–30d`) tokens, both tails of `volumeToLiquidity24h`—illiquid/stale churn (`< 0.1x`) and hyper-churn / wash-trading (`> 15x` on `< $50k` liquidity)—will exhibit elevated `72h` and `7d` failure rates relative to moderate turnover (`0.2x–5x`).

### H6 — On-Chain Mint Controls & Composite Score Calibration
- Active `mintAuthorityActive` or `freezeAuthorityActive`, or risky Token-2022 extensions (`permanentDelegate`, `transferHook`, `defaultAccountState`), will increase failure risk (`higher->fail`) among mid-age tokens compared to renounced SPL mints of comparable liquidity.
- On `72h` and `7d` mid-age outcomes, the frozen baseline `riskScore` will achieve positive discrimination (`ROC AUC >= 0.65`) and monotonically higher failure rates in `HIGH`/`CRITICAL` buckets than `LOW` buckets.

---

## 3. Falsification / Calibration Plan
- After `24h`, `72h`, and `7d` compares complete on the pre-registered mid-age batches, each hypothesis `H1–H6` will be evaluated using `node dist/index.js baselines`, `node dist/index.js metrics`, and `node dist/index.js diagnostics` (per-cohort ROC AUC + `SepAUC`).
- Features whose `SepAUC < 0.55` (or inverted direction with `N >= 20` per outcome class) will be flagged for weight reduction or removal in a subsequent calibration commit.

---

## 4. Pre-Registration Addendum (`2026-12-06T20:27:00+05:30`)

**Frozen scoring reference:** Git tag `scoring-frozen-2026-12-06` (commit `7155ae626a5567d56d6f6d800263db21903b3e8b`, anchored prior to any mid-age outcome evaluation).

### 4.1 Hypothesis Hierarchy
- **Primary Hypothesis:** `H6` (On-chain mint controls & composite `riskScore` discrimination on `72h` and `7d` mid-age outcomes).
- **Secondary Hypotheses:** `H4` (mid-age structural & liquidity predictors) and `H5` (extreme volume-to-liquidity turnover tails).
- **Exploratory Hypothesis:** `H3` (age-normalised velocity `txnsPerMinute`, `buyersPerMinute`, `volumePerMinuteUsd` and fixed-age-minute `< 1h` cohorts).
- **Sanity Checks:** `H1` (age-gradient base rates across cohorts) and `H2` (within-cohort cumulative horizon accumulation `24h < 72h < 7d`) are designated strictly as descriptive sanity checks, not confirmatory hypothesis tests.

### 4.2 Decision Criteria & Multiplicity Budget (Replacing `AUC >= 0.60`)
The fixed `SepAUC >= 0.60` / `ROC AUC >= 0.65` point-estimate rule in Sections 2 (`H4`, `H6`) and 3 is superseded by a resampling uncertainty bar:
- **AUC Criterion:** A signal or composite score passes discrimination only if its **95% stratified bootstrap confidence interval lower bound strictly exceeds `0.50`** (`CI_95_LB(AUC) > 0.50`, `>= 2,000` bootstrap replicates), alongside the `< 20` sample warning rule.
- **Definition of "Elevated" for `H5`:** Either extreme `volumeToLiquidity24h` bin (`< 0.1x` illiquid/dead turnover or `> 15x` on `< $50k` liquidity) is considered "elevated" relative to the moderate-turnover reference bin (`0.2x–5x`) **only if all three conditions hold**:
  1. Failure rate in the extreme bin is at least **`1.5×`** the failure rate of the moderate-turnover bin,
  2. Minimum sample size of **`20` tokens per bin** (`n_extreme >= 20` and `n_moderate >= 20`), and
  3. Two-sided **Fisher's exact test `p < 0.05`**.
- **Explicit Number of Hypothesis Tests (`25` formal tests + `2` sanity checks):**
  - `H6` (Primary): **4 tests** — composite `riskScore` AUC at `72h` and `7d` (`2` tests), plus pooled risky mint/extension control flag failure-rate difference vs. clean SPL mints at `72h` and `7d` (`2` tests).
  - `H4` (Secondary): **14 tests** — `7` individual features (`totalLiquidityUsd`, `topPoolLiquidityShare`, `liquidityToFdv`, `largestIntradayRange7dPct`, `tokenAgeDays`, `top1HolderExclLpShare`, `top10HoldersExclLpShare`) evaluated independently at `72h` and `7d` (`7 × 2 = 14`).
  - `H5` (Secondary): **4 tests** — `2` extreme turnover tails (`< 0.1x`, and `> 15x` on `< $50k` liquidity) vs. moderate (`0.2x–5x`) tested via Fisher's exact test at `72h` and `7d` (`2 × 2 = 4`).
  - `H3` (Exploratory): **3 tests** — `txnsPerMinute`, `buyersPerMinute`, and `volumePerMinuteUsd` evaluated in the `< 1h` / fixed-age-minute cohort (`3 × 1 = 3`).
  - `H1`, `H2` (Sanity checks): **2 descriptive ordering checks** (not counted as confirmatory tests).
  - **Total formal tests:** `4 + 14 + 4 + 3 = 25` tests (with all p-values/CIs reported alongside unadjusted and multiplicity-aware context).

### 4.3 Outcome & Recalibration Freeze Governance
- **Outcome Threshold Lock:** The outcome classification rules in `src/scoringConfig.ts` (`outcomeRules`) **may not change after any mid-age outcomes are seen**.
- **Post-Hoc Rule:** Any weight adjustment, feature addition/removal, or threshold recalibration proposed after viewing mid-age outcomes **must be explicitly labelled `post-hoc`** and **evaluated out-of-sample on a later held-out snapshot batch** collected after the calibration change.
- **Analysis-Bugfix Note (`2026-12-07`):** Before any mid-age (`1–30d`) outcomes were computed, cohort attribution in `src/baselines.ts` and `src/diagnostics.ts` (`estimateSnapshotTokenAgeDays`) was fixed to subtract `elapsedHours / 24` when falling back to compare-time `entry.tokenAgeDays` on early snapshots lacking snapshot-time `tokenAgeDays` (`07-45-12`, `08-01-23`), preventing `~27h`-rescanned `< 1h` new-pool tokens from being misbucketed into `1-7d`; `src/scoringConfig.ts` scoring weights and `outcomeRules` were untouched.

