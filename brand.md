# Brand — Tailwatch

Dry empirical market-structure scanner and survival screen for Solana SPL and Token-2022 tokens.

_Updated for Round 2 (`redesign-existing-projects` + `brand-design` dual light/dark theme tokens) on 2026-12-09._

---

## Palette — Obsidian Watchtower (Dark & Light Token Set)

- **Category:** `infra/data` (Forensic Telemetry & Empirical Screening)
- **Mood:** `technical` · `serious`
- **Theme Policy:** Follows system `prefers-color-scheme` by default, switches dynamically via header sun/moon toggle, and persists in `localStorage` inside `try/catch`. All component colors bind exclusively to `--tw-*` CSS custom properties in `web/src/index.css`.

### Seeds & Tokens

| Token | Dark (`[data-theme="dark"]`) | Light (`[data-theme="light"]`) | Purpose |
|---|---|---|---|
| `--tw-bg-base` | `#090b0f` | `#f4f6f8` | App canvas substrate with drifting grid |
| `--tw-bg-elevated` | `#10151d` | `#ffffff` | Primary report panels, hero terminal, charts |
| `--tw-bg-recessed` | `#0c1017` | `#edf1f5` | Nested telemetry wells, input box, table headers |
| `--tw-fg-base` | `#ecf1f8` | `#0b121b` | Headlines, symbols, primary numerals |
| `--tw-fg-muted` | `#94a3b8` | `#475569` | Column labels, metadata, helper copy |
| `--tw-accent` | `#10f4a1` | `#047857` | Single signal accent: primary CTAs, focus glow, radar |
| `--tw-accent-fg` | `#04140d` | `#ffffff` | Primary button foreground |

### Semantic Risk Spectrum (Status-Only, WCAG AA)

| Level | Dark Text / Surface | Light Text / Surface |
|---|---|---|
| `LOW` | `#4ADE80` on `#092217` (`10.1:1`) | `#065F46` on `#ECFDF5` (`7.1:1`) |
| `MODERATE` | `#FBBF24` on `#261A07` (`9.8:1`) | `#92400E` on `#FFFBEB` (`6.9:1`) |
| `HIGH` | `#FB923C` on `#2A1208` (`7.6:1`) | `#9A3412` on `#FFF7ED` (`6.8:1`) |
| `CRITICAL` | `#F87171` on `#2C0B10` (`6.7:1`) | `#991B1B` on `#FEF2F2` (`7.5:1`) |

---

## Typography — Space Grotesk + JetBrains Mono

- **Display + UI sans (`--font-sans`):** `Space Grotesk` (self-hosted via `@fontsource/space-grotesk`, never Inter).
- **Telemetry + numbers + addresses (`--font-mono`):** `JetBrains Mono` (self-hosted via `@fontsource/jetbrains-mono`) with `font-variant-numeric: tabular-nums`.
- **Geometry Rule (Shape Consistency Lock):** `4px` / `6px` crisp panels and `2px` inner data chips/badges across both dark and light modes.

---

## Tone & Attribution

1. **Dry & empirical:** Headlines state observed outcomes directly (`"Most new Solana tokens are dead within a day. Check yours first."` with `X of N tokens` and Wilson 95% confidence interval).
2. **Uncertainty stays on Evidence:** Sample size warnings (`<20` failures or survivors) appear on Evidence charts and cohort tables; Hero keeps raw count + Wilson interval cleanly.
3. **CoinGecko & Long Tail Attribution:** Credits `"Built for the Long Tail hackathon, powered by CoinGecko API"` with direct hyperlink to `https://www.coingecko.com/en/api` (and GeckoTerminal where DEX pool feeds are referenced), `>= 12px` legible sans/mono font, no endorsement claims.
