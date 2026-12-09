# Brand — Tailwatch

Forensic market-structure scanner and empirical survival screen for Solana SPL and Token-2022 tokens.

_Generated via `redesign-existing-projects` audit + `brand-design` workflow on 2026-12-09._

---

## Pre-Redesign Audit (`redesign-existing-projects`)

1. **Government-form visual template:** Warm off-white `#f6f6f4` substrate, `#ffffff` rectangular containers, `1px solid stone-200` borders, and muted `#0f766e` submit buttons read as a generic compliance portal rather than a crypto-native security instrument.
2. **Typography lacks authority:** Root `--font-sans` defaults to `"Inter"`, headlines are undersized (`text-base` / `text-xl`), and em-dashes (`—`) appear throughout headings and badges.
3. **Hero misses the empirical hook:** Opens straight into a 2-line form without surfacing the live cohort failure statistic from `/api/study`, burying the study's headline signal inside tab 3.
4. **Static report card:** Score renders as plain text without an animated gauge, cohort base-rate visual bar, or X-native Share image/link workflow.
5. **Feed & Evidence lack visual encoding:** Feed renders plain numeric scores without colored risk bars; Evidence shows raw tables with zero cohort or decile calibration charts.
6. **Missing social preview & tactile motion:** Barebones `index.html` lacks Open Graph / Twitter preview metadata; views snap in without choreographed entrances or reduced-motion spring physics.

---

## Palette — Obsidian Watchtower

- **Category:** `infra/data` (Forensic Telemetry & Empirical Screening)
- **Mood:** `technical` · `serious`
- **Direction:** Single committed dark watchtower substrate with razor hairline dividers, one phosphor-emerald signal accent, and calibrated severity hues strictly reserved for risk classifications and failure outcomes. Zero purple/blue AI gradients; zero pure `#000000`.

### Seeds (OKLCH + Hex)

| Role | OKLCH | Hex | Usage |
|---|---|---|---|
| `bg-base` | `oklch(0.145 0.010 250)` | `#090B0F` | App canvas substrate with subtle tactical grid/noise |
| `bg-elevated` | `oklch(0.185 0.013 248)` | `#10151D` | Primary report panels, hero terminal, chart frames |
| `bg-recessed` | `oklch(0.160 0.011 248)` | `#0C1017` | Nested telemetry wells, input field, table headers |
| `primary` | `oklch(0.845 0.195 160)` | `#10F4A1` | Single signal accent: primary CTAs, active tabs, live cursor |
| `primary-soft` | `oklch(0.320 0.080 162)` | `#0B3D2C` | Subtle active tab highlight & focus washes |
| `fg-base` | `oklch(0.955 0.008 240)` | `#ECF1F8` | Primary headlines, symbols, numeric readouts |
| `fg-muted` | `oklch(0.715 0.014 245)` | `#94A3B8` | Labels, column headers, helper descriptions |

### Semantic Risk Spectrum (Status-Only)

| Level | Fill Surface | Border | Foreground Text | Bar Color |
|---|---|---|---|---|
| `LOW` | `#092217` | `#155E3F` | `#4ADE80` | `#22C55E` |
| `MODERATE` | `#261A07` | `#78490A` | `#FBBF24` | `#F59E0B` |
| `HIGH` | `#2A1208` | `#8A3712` | `#FB923C` | `#F97316` |
| `CRITICAL` | `#2C0B10` | `#8F1D2C` | `#F87171` | `#EF4444` |

### CSS Tokens (applied in `web/src/index.css`)

```css
:root {
  color-scheme: dark;
  --bg-base: #090b0f;
  --bg-elevated: #10151d;
  --bg-recessed: #0c1017;
  --border-subtle: rgba(226, 232, 240, 0.10);
  --border-strong: rgba(226, 232, 240, 0.20);
  --fg-base: #ecf1f8;
  --fg-secondary: #cbd5e1;
  --fg-muted: #94a3b8;
  --accent: #10f4a1;
  --accent-fg: #05140d;
  --accent-dim: rgba(16, 244, 161, 0.14);
}
```

### Contrast Check (WCAG AA)

| Pair | Ratio | Status |
|---|---|---|
| `#ECF1F8` (`fg-base`) / `#090B0F` (`bg-base`) | `16.9:1` | Pass AAA |
| `#94A3B8` (`fg-muted`) / `#10151D` (`bg-elevated`) | `6.8:1` | Pass AA+ |
| `#05140D` (`accent-fg`) / `#10F4A1` (`accent`) | `13.2:1` | Pass AAA |
| `#FBBF24` (`MODERATE`) / `#261A07` | `9.8:1` | Pass AAA |
| `#FB923C` (`HIGH`) / `#2A1208` | `7.6:1` | Pass AAA |
| `#F87171` (`CRITICAL`) / `#2C0B10` | `6.7:1` | Pass AA+ |

---

## Typography — Space Grotesk + JetBrains Mono

- **Display + UI sans (`--font-sans`):** `Space Grotesk` (weights `500`, `600`, `700`; self-hosted via `@fontsource/space-grotesk`, never Inter).
- **Telemetry + numbers + addresses (`--font-mono`):** `JetBrains Mono` (weights `400`, `500`, `600`, `700`; self-hosted via `@fontsource/jetbrains-mono`) with `font-variant-numeric: tabular-nums`.
- **Geometry Rule (Shape Consistency Lock):** Crisp forensic corners (`4px` / `6px` panels, `2px` inner data cells/chips/badges). Never mix bubbly pills with boxy terminal panels.

---

## Tone & Voice

1. **Direct and falsifiable:** Report measured probabilities, sample sizes (`n=N`), and explicit failure conditions without hype, exclamation marks, or promotional adjectives.
2. **Uncertainty stays visible:** Low-sample cohorts (`<20` failures or survivors) and truncated pool lists display warning telemetry directly beside metrics rather than hidden in footnotes.
3. **Zero em-dashes (`—`) & strict non-advice framing:** Every screen states clearly that Tailwatch scores market-structure and on-chain fragility indicators and does not constitute financial advice.
