# Tailwatch Empirical Validation Results

**Frozen Scoring Tag:** `scoring-frozen-2026-12-06`  
**Pre-Registration:** [`HYPOTHESES.md`](./HYPOTHESES.md)  
**Outcome Thresholds & Weights:** Frozen prior to outcome collection (zero weights, `outcomeRules` thresholds, or scoring code modified for this evaluation).  
**Analysis Date:** `2026-12-15` (mid-age `~8.9d` compares executed `2026-12-15T13:31Z–13:32Z`; short-term `~27h` compares executed `2026-12-07T10:55Z–10:58Z`).

---

## Executive Summary of Verdicts

Out of **25 formal pre-registered tests** (`H6`: 4, `H4`: 14, `H5`: 4, `H3`: 3) plus **2 descriptive sanity checks** (`H1`, `H2`):

- **Primary Hypothesis (`H6` — Composite `riskScore` & Mint Controls):** **Partially Passed.**
  - **Composite `riskScore` passed cleanly** on pooled mid-age tokens (`N = 203`, `88` failed / `115` surviving at `~8.9d`): **AUC = 0.7978** (5,000-rep stratified bootstrap 95% CI **`[0.7329, 0.8595]`**, lower bound `> 0.50`, adequate sample size `>= 20` per class), and within the adequately powered `1-7d` cohort (`N = 132`, `80` failed / `52` surviving): **AUC = 0.7207** (95% CI **`[0.6204, 0.8126]`**).
  - **Mint/extension control flags (`controlFlags`) failed** as a standalone positive-risk signal in this sample (`12/203` flagged `< 20` minimum): tokens carrying risky control flags failed **less** often (`1/12 = 8.33%`) than clean tokens (`87/191 = 45.55%`, two-sided Fisher `p = 0.0139`), which reduced composite `riskScore` AUC relative to `marketScore` alone (**0.8292**, 95% CI `[0.7693, 0.8854]`). Meanwhile, generic Token-2022 usage (`metadataPointer`/`tokenMetadata` on `136/203` mid-age tokens) was strongly associated with failure (`51.47%` vs `26.87%`, `p = 0.00093`).
  - **Short-term `< 1h` cohort (`~27h`):** **Failed / Underpowered** (`N = 160`, `151` failed / `9` surviving — `survN < 20` warning), AUC = **0.5710** (95% CI `[0.3514, 0.7789]`, lower bound `<= 0.50`).
- **Secondary (`H4` — 7 Mid-Age Structural/Liquidity/Holder Predictors):** **5/5 testable CoinGecko features passed on pooled mid-age (`N = 203`)** (`4/5` in `1-7d`); **2 holder-concentration predictors could not be evaluated (`N = 0`)**; **`72h` horizon could not be evaluated.**
- **Secondary (`H5` — Extreme 24h Volume/Liquidity Tails vs `0.2x–5x`):** **Failed across all cohorts** (either insufficient tail sample `n < 20` for `> 15x` on `< $50k` liquidity, or **opposite direction** for `< 0.1x` in mid-age: `19.23%` vs `47.75%`, ratio `0.403x`, `p = 0.00051`).
- **Exploratory (`H3` — `< 1h` Age-Normalised Velocity):** **Failed / Inconclusive** (`failN = 76`, `survN = 3 < 20`; all bootstrap 95% CIs span `0.50`).
- **Sanity Checks (`H1`, `H2`):** **`H1` (age gradient)** matched expected monotonic decay where populated (`94.4%` under 1h `->` `61.0%` 1-7d `->` `11.0%` 7-30d `->` `0.0%` 30d+); **`H2` (`24h < 72h < 7d`) could not be evaluated**.

---

## Methodological & Statistical Notes

- **Bootstrap Intervals:** 5,000 stratified bootstrap replicates (resampling failures and survivors separately with replacement to preserve observed class counts; deterministic Mulberry32 seed `20261206`), evaluated against tie-averaged Mann-Whitney ROC AUC (`src/diagnostics.ts`). For predictors where lower values indicate higher fragility (`lower->fail`), the aligned separability CI reflects `(1 - AUC)` in the observed direction.
- **Hypothesis Pass Rule (per [`HYPOTHESES.md`](./HYPOTHESES.md) Section 4 Addendum):**
  - AUC tests (`H6`, `H4`, `H3`): Bootstrap 95% CI lower bound strictly `> 0.50`, expected risk direction, AND adequate sample size (`>= 20` failures and `>= 20` survivors; strata `< 20` are flagged `LOW SAMPLE` and cannot independently confirm a hypothesis).
  - Tail tests (`H5`): `"Elevated"` requires ALL THREE of `failure_rate >= 1.5x` the `0.2x–5x` moderate bin, `n >= 20` in both bins, and two-sided Fisher's exact `p < 0.05`.
- **Outcome Rules Used (unchanged from frozen config):**
  - Short-term (`< 1d`): `priceChangePercent < -80%`, OR `liquidityChangePercent < -80%` with no replacement pool, OR dead (`h1 txns <= 1` or `volumeH1Usd <= $10` after `>= 1h`).
  - Mid-age (`>= 1d` / `7d` window): `priceChangePercent <= -70%`, OR `liquidityChangePercent <= -50%` with no replacement pool, OR dead (`volume24hUsd <= $100`).

---

## Deviations from Pre-Registration

1. **Elapsed Time (`~8.9d` instead of `72h` and `7d`):**  
   The four deduplicated mid-age snapshots (`snapshot_2026-12-06T14-38-49-388Z.json` through `14-54-26-715Z.json`, total `N = 203`) had pre-registered `24h`, `72h`, and `7d` (`168h`) checkpoints scheduled in [`comparisons/compare_schedule.json`](./comparisons/compare_schedule.json) for `2026-12-07`, `2026-12-09`, and `2026-12-13`. Those scheduled timers did **not** fire automatically while the workspace was inactive. All four mid-age compares were executed manually using `--window=7d` on `2026-12-15T13:31Z–13:32Z`, yielding actual elapsed times of **`214.64h–214.88h` (`~8.94–8.95` days)** rather than `168h` (`7.0` days), and **`0` compares exist at `24h` or `72h`**. The extra ~46.7 hours of exposure slightly increases observed cumulative failure relative to a strict `168h` cutoff; all comparison outputs carry exact elapsed hours in their filenames (`comparisons/compare_*_214.*h.json`).
2. **Missing Top-Holder RPC Features (`H4`):**  
   `top1HolderExclLpShare` and `top10HoldersExclLpShare` were `null` across all `203` mid-age snapshot entries (`FailN = 0, SurvN = 0`), leaving those two `H4` predictors unevaluable on the frozen batches.
3. **Sample Size Constraints Across Sub-Cohorts:**  
   Only pooled mid-age (`N = 203`: `88` failed / `115` surviving) and mid-age `1-7d` (`N = 132`: `80` failed / `52` surviving) meet the `>= 20` failures and `>= 20` survivors threshold. All `< 1h` velocity/score metrics (`survN = 3` or `9`), `7-30d` cohort metrics (`failN = 8`), `1-6h` (`N = 1`), `6-24h` (`N = 2`), `30d+` (`N = 12`), risky mint-control flags (`flaggedN = 12`), and high-turnover tail bins (`n <= 12`) trigger the pre-registered low-sample warning.

---

## 1. Primary Hypothesis (`H6`): Composite `riskScore` & On-Chain Mint Controls

> **Pre-registered claim:** Composite `riskScore` discriminates failed vs surviving tokens (`CI_95_LB(AUC) > 0.50`), and tokens with active mint/freeze/risky Token-2022 controls fail more often than clean SPL mints.

### 1.1 Composite `riskScore` Discrimination (`~8.9d` Mid-Age & `~27h` Short-Term)

| Slice | N | Failed | Surviving | Failure Rate | AUC | Bootstrap 95% CI | Sample Warning | Verdict |
|---|---:|---:|---:|---:|---:|---|---|---|
| **Mid-age pooled (`~8.9d`)** | **203** | **88** | **115** | **43.35%** | **0.7978** | **`[0.7329, 0.8595]`** | OK (`>=20` both) | **PASS** |
| **Mid-age `1-7d` cohort (`~8.9d`)** | **132** | **80** | **52** | **60.61%** | **0.7207** | **`[0.6204, 0.8126]`** | OK (`>=20` both) | **PASS** |
| Mid-age `7-30d` cohort (`~8.9d`) | 71 | 8 | 63 | 11.27% | 0.7669 | `[0.6052, 0.9147]` | **WARN (`failN = 8 < 20`)** | Low-sample positive |
| *Diagnostic:* `marketScore` only (mid-age pooled) | 203 | 88 | 115 | 43.35% | 0.8292 | `[0.7693, 0.8854]` | OK (`>=20` both) | Higher than composite |
| Batch `14-38-49` (`214.88h`) | 50 | 9 | 41 | 18.00% | 0.8225 | `[0.6545, 0.9512]` | **WARN (`failN = 9 < 20`)** | Low-sample positive |
| Batch `14-48-27` (`214.72h`) | 50 | 37 | 13 | 74.00% | 0.7796 | `[0.6175, 0.9148]` | **WARN (`survN = 13 < 20`)** | Low-sample positive |
| Batch `14-50-35` (`214.70h`) | 75 | 31 | 44 | 41.33% | 0.7089 | `[0.5880, 0.8240]` | OK (`>=20` both) | **PASS** |
| Batch `14-54-26` (`214.64h`) | 28 | 11 | 17 | 39.29% | 0.7326 | `[0.5241, 0.9144]` | **WARN (`<20` both)** | Low-sample positive |
| Short-term `< 1h` (`~27h`) | 160 | 151 | 9 | 94.38% | 0.5710 | `[0.3514, 0.7789]` | **WARN (`survN = 9 < 20`)** | **FAIL** (`CI_LB <= 0.50`) |
| *Exploratory:* All cohorts pooled (`~27h` + `~8.9d`) | 384 | 244 | 140 | 63.54% | 0.8905 | `[0.8541, 0.9227]` | Confounded by mixed windows/ages | Context only |

#### Pooled Mid-Age Calibration & Cutoff Performance (`N = 203`, `~8.9d`)

| Score Decile | Count | Collapsed | Dead | Failed | Migrated | Stable | Failure % |
|---|---:|---:|---:|---:|---:|---:|---:|
| `0–10` | 4 | 0 | 0 | 0 | 0 | 4 | 0.0% |
| `10–20` | 29 | 0 | 1 | 1 | 1 | 27 | 3.4% |
| `20–30` | 36 | 5 | 5 | 10 | 0 | 26 | 27.8% |
| `30–40` | 39 | 9 | 2 | 11 | 0 | 28 | 28.2% |
| `40–50` | 60 | 35 | 7 | 42 | 0 | 18 | 70.0% |
| `50–60` | 29 | 14 | 5 | 19 | 0 | 10 | 65.5% |
| `60–70` | 5 | 3 | 1 | 4 | 0 | 1 | 80.0% |
| `70–80` | 1 | 1 | 0 | 1 | 0 | 0 | 100.0% |

| Score Cutoff | PredPos | TP | FP | FN | TN | Precision | Recall |
|---|---:|---:|---:|---:|---:|---:|---:|
| `>= 40` | 95 | 66 | 29 | 22 | 86 | **69.5%** | **75.0%** |
| `>= 50` | 35 | 24 | 11 | 64 | 104 | **68.6%** | **27.3%** |
| `>= 60` | 6 | 5 | 1 | 83 | 114 | **83.3%** | **5.7%** |
| `>= 75` | 0 | 0 | 0 | 88 | 115 | N/A | 0.0% |

*(Per-batch decile and cutoff outputs are archived in `comparisons/metrics_14*.txt`.)*

### 1.2 On-Chain Mint Controls vs Clean SPL Mints (Mid-Age Pooled `N = 203`)

| Control Group | Flagged N | Flagged Fail % | Clean N | Clean Fail % | Fisher Exact `p` | Sample Warning | Verdict |
|---|---:|---:|---:|---:|---:|---|---|
| Any `controlFlags` (`mint`/`freeze`/risky T22 ext) | 12 | **8.33%** (1/12) | 191 | **45.55%** (87/191) | `0.0139` | **WARN (`n = 12 < 20`)** | **FAIL** (opposite direction & `<20`) |
| `mintAuthorityActive \|\| freezeAuthorityActive` | 9 | **0.00%** (0/9) | 194 | **45.36%** (88/194) | `0.0056` | **WARN (`n = 9 < 20`)** | **FAIL** (opposite direction & `<20`) |
| `Token-2022 permanentDelegate` or `transferHook` | 4 | **0.00%** (0/4) | 199 | **44.22%** (88/199) | `0.1346` | **WARN (`n = 4 < 20`)** | Underpowered |
| `Token-2022 transferFeeConfig` | 6 | **16.67%** (1/6) | 197 | **44.16%** (87/197) | `0.2369` | **WARN (`n = 6 < 20`)** | Underpowered |
| *Exploratory:* Any Token-2022 extension (`> 0`, mostly `metadataPointer`/`tokenMetadata`) | 136 | **51.47%** (70/136) | 67 | **26.87%** (18/67) | `0.00093` | OK (`>=20` both) | Higher failure (`1-7d`: `71.91%` vs `37.21%`) |

**Interpretation (`H6`):** Market structure (`marketScore` AUC `0.8292`) carries essentially all of the predictive discrimination in mid-age tokens. Risky on-chain control flags (`n = 12` in mid-age, `n = 1` in `< 1h`) were rare and occurred primarily on tokenized/managed assets (`0/9` mint/freeze failures) rather than speculative meme launches that already renounced authorities, so adding `controlsBump` reduced composite AUC (`0.7978`) slightly. In contrast, Token-2022 `metadataPointer`/`tokenMetadata` extensions (`134/203` mid-age tokens) tracked the high-churn `1-7d` memecoin segment closely.

---

## 2. Secondary Hypothesis (`H4`): Mid-Age Structural, Liquidity & Holder Predictors

> **Pre-registered claim:** Seven predictors discriminate failure at `72h` and `7d` (`14` tests total; only `~8.9d` ran here).

### 2.1 Pooled Mid-Age (`N = 203`: `failN = 88`, `survN = 115`, `~8.9d`, adequate sample)

| Feature | Expected Dir | Fail Median | Surv Median | Raw AUC | Aligned SepAUC | Bootstrap 95% CI | Status |
|---|---|---:|---:|---:|---:|---|---|
| `tokenAgeDays` | `lower->fail` | `2.395` | `7.65` | `0.1689` | **0.8311** | **`[0.7723, 0.8891]`** | **PASS** |
| `largestIntradayRange7dPct` | `higher->fail` | `1,453.26%` | `191.62%` | `0.8128` | **0.8128** | **`[0.7493, 0.8694]`** | **PASS** |
| `liquidityToFdv` | `lower->fail` (`survN=114`) | `0.3182` | `0.9785` | `0.3301` | **0.6699** | **`[0.5916, 0.7463]`** | **PASS** |
| `totalLiquidityUsd` | `lower->fail` | `$54,628` | `$214,936` | `0.3662` | **0.6338** | **`[0.5575, 0.7081]`** | **PASS** |
| `topPoolLiquidityShare` | `higher->fail` | `1.0000` | `0.9482` | `0.6041` | **0.6041** | **`[0.5310, 0.6774]`** | **PASS** |
| `top1HolderExclLpShare` | `higher->fail` | — | — | `N/A` | `N/A` | `N/A` (`0/0`) | **NOT EVALUABLE** |
| `top10HoldersExclLpShare` | `higher->fail` | — | — | `N/A` | `N/A` | `N/A` (`0/0`) | **NOT EVALUABLE** |

### 2.2 Within Mid-Age Sub-Cohorts (`1-7d` vs `7-30d`, `~8.9d`)

| Feature | `1-7d` (`N=132`: `80` fail / `52` surv) SepAUC & CI | `1-7d` Verdict | `7-30d` (`N=71`: `8` fail / `63` surv — `WARN`) SepAUC & CI | `7-30d` Verdict |
|---|---|---|---|---|
| `largestIntradayRange7dPct` | `0.7796` (`[0.6928, 0.8579]`, `higher->fail`) | **PASS** | `0.7242` (`[0.4901, 0.9107]`, `higher->fail`) | **FAIL** (`<20` & `CI_LB <= 0.50`) |
| `tokenAgeDays` | `0.7655` (`[0.6766, 0.8460]`, `lower->fail`) | **PASS** | `0.6300` (`[0.4653, 0.7857]`, **`higher->fail`**) | **FAIL** (reversed dir & `<20`) |
| `liquidityToFdv` | `0.6529` (`[0.5548, 0.7450]`, `lower->fail`) | **PASS** | `0.7198` (`[0.5323, 0.8810]`, `lower->fail`, `survN=62`) | **Low-sample (`failN=8 < 20`)** |
| `totalLiquidityUsd` | `0.6344` (`[0.5250, 0.7397]`, `lower->fail`) | **PASS** | `0.6389` (`[0.4544, 0.8075]`, `lower->fail`) | **FAIL** (`<20` & `CI_LB <= 0.50`) |
| `topPoolLiquidityShare` | `0.5218` (`[0.4315, 0.6155]`, `higher->fail`) | **FAIL** (`CI_LB <= 0.50`) | `0.5972` (`[0.4286, 0.7560]`, `higher->fail`) | **FAIL** (`<20` & `CI_LB <= 0.50`) |
| `top1HolderExclLpShare` | `0/0` (`N/A`) | **NOT EVALUABLE** | `0/0` (`N/A`) | **NOT EVALUABLE** |
| `top10HoldersExclLpShare` | `0/0` (`N/A`) | **NOT EVALUABLE** | `0/0` (`N/A`) | **NOT EVALUABLE** |

*(`72h` horizon: all `7` features **NOT EVALUABLE** because no `72h` compares ran.)*

---

## 3. Secondary Hypothesis (`H5`): Extreme 24h Volume/Liquidity Tails vs `0.2x–5x`

> **Pre-registered "elevated" criteria:** Failure rate `>= 1.5x` the `0.2x–5x` moderate bin, `n >= 20` in both bins, AND two-sided Fisher exact `p < 0.05`.

| Cohort | Extreme Bin | Tail Fail % (`fail/n`) | Moderate `0.2x–5x` Fail % (`fail/n`) | Ratio | Both `n >= 20`? | Fisher `p` | Verdict |
|---|---|---:|---:|---:|---|---|---|
| **Mid-age pooled (`N=203`)** | **`< 0.1x` (low)** | **19.23%** (`10/52`) | **47.75%** (`53/111`) | **0.403x** | Yes | `0.00051` | **FAIL** (significant in opposite dir) |
| **Mid-age pooled (`N=203`)** | **`> 15x`, liq `< $50k`** | **100.00%** (`3/3`) | **47.75%** (`53/111`) | **2.094x** | **No** (`3 < 20`) | `0.1153` | **FAIL** (`n < 20`, `p >= 0.05`) |
| `1-7d` cohort (`N=132`) | `< 0.1x` (low) | `25.00%` (`8/32`) | `71.43%` (`50/70`) | `0.350x` | Yes | `0.000014` | **FAIL** (opposite dir) |
| `1-7d` cohort (`N=132`) | `> 15x`, liq `< $50k` | `100.00%` (`3/3`) | `71.43%` (`50/70`) | `1.400x` | **No** (`3 < 20`) | `0.5569` | **FAIL** |
| `7-30d` cohort (`N=71`) | `< 0.1x` (low) | `10.00%` (`2/20`) | `7.32%` (`3/41`) | `1.367x` | Yes | `1.0000` | **FAIL** |
| `7-30d` cohort (`N=71`) | `> 15x`, liq `< $50k` | — (`0/0`) | `7.32%` (`3/41`) | N/A | **No** (`0 < 20`) | `1.0000` | **NOT EVALUABLE** |
| Short-term `< 1h` (`n=37` V2L) | `< 0.1x` (low) | `100.00%` (`10/10`) | `73.33%` (`11/15`) | `1.364x` | **No** (`<20`) | `0.1245` | **FAIL** |
| Short-term `< 1h` (`n=37` V2L) | `> 15x`, liq `< $50k` | `85.71%` (`6/7`) | `73.33%` (`11/15`) | `1.169x` | **No** (`<20`) | `1.0000` | **FAIL** |
| *Context:* All cohorts pooled (`n=261`) | `> 15x`, liq `< $50k` | `91.67%` (`11/12`) | `46.38%` (`64/138`) | `1.977x` | **No** (`12 < 20`) | `0.00456` | Suggestive, `<20` |

---

## 4. Exploratory Hypothesis (`H3`): Age-Normalised Velocity (`< 1h` Cohort)

> **Pre-registered status:** Exploratory (`3` features in `< 1h` cohort with `tokenAgeMinutes` populated).  
> **Low-sample warning:** `failN = 76`, **`survN = 3 < 20`**.

| Feature | Fail Median | Surv Median | Direction | Raw AUC | Aligned SepAUC | Directional Bootstrap 95% CI | Verdict |
|---|---:|---:|---|---:|---:|---|---|
| `txnsPerMinute` | `13.70` | `19.42` | `lower->fail` | `0.4649` | `0.5351` | `[0.0658, 0.9605]` | **FAIL / Inconclusive** (`survN=3`, CI spans `0.5`) |
| `buyersPerMinute` | `1.84` | `10.89` | `lower->fail` | `0.3553` | `0.6447` | `[0.2368, 0.9079]` | **FAIL / Inconclusive** (`survN=3`, CI spans `0.5`) |
| `volumePerMinuteUsd` | `$78.97` | `$253.62` | `lower->fail` | `0.4342` | `0.5658` | `[0.1711, 0.8553]` | **FAIL / Inconclusive** (`survN=3`, CI spans `0.5`) |

---

## 5. Descriptive Sanity Checks (`H1` & `H2`)

### `H1` — Baseline Failure Rates by Age Cohort (`baselines.json`, `N = 384`: `244` failed / `140` surviving)

| Age Cohort | Effective N | Collapsed | Dead | Total Failed | Surviving | Failure Rate | Warning |
|---|---:|---:|---:|---:|---:|---:|---|
| `under 1h` (`~27h` window) | 160 | 38 | 113 | 151 | 9 | **94.4%** | `WARN survN = 9 < 20` |
| `1-6h` | 1 | 1 | 0 | 1 | 0 | **100.0%** | `WARN N = 1 < 20` |
| `6-24h` | 2 | 1 | 0 | 1 | 1 | **50.0%** | `WARN N = 2 < 20` |
| `1-7d` (`~8.9d` window) | 136 | 63 | 20 | 83 | 53 | **61.0%** | `OK (>=20 both)` |
| `7-30d` (`~8.9d` window) | 73 | 7 | 1 | 8 | 65 | **11.0%** | `WARN failN = 8 < 20` |
| `30d+` (`~8.9d` window) | 12 | 0 | 0 | 0 | 12 | **0.0%** | `WARN failN = 0 < 20` |

**Verdict (`H1`):** **Consistent** across populated cohorts (`94.4%` under 1h `->` `61.0%` 1-7d `->` `11.0%` 7-30d `->` `0.0%` 30d+), noting that `1-6h` and `6-24h` have only `N = 1` and `N = 2` tokens and `< 1h` was measured over `~27h` vs `~8.9d` for mid-age tokens.

### `H2` — Monotonic Cumulative Hazard (`24h < 72h < 7d`)

**Verdict (`H2`):** **Not Evaluable** — `24h` and `72h` compares were not executed for the mid-age cohorts, leaving only a single elapsed horizon (`~8.9d`) per cohort.
