# Deploying Tailwatch

Tailwatch consists of two independent deployables:
1. **API Server** (Node.js TypeScript service in repo root, served via Docker or `npm run start:api`)
2. **Frontend** (Vite + React + Tailwind app in `web/`, configured for Vercel)

All API keys (`COINGECKO_API_KEY`, `SOLANA_RPC_URL`) remain strictly on the backend. Never put secrets in `web/` or `VITE_*` variables.

---

## 1. Deploy the API Server

### Option A: Docker (`Dockerfile`)
Build and run the container from the repository root:

```bash
docker build -t tailwatch-api .
docker run --rm -p 3000:3000 \
  -e PORT=3000 \
  -e COINGECKO_API_KEY="your_coingecko_pro_api_key" \
  -e SOLANA_RPC_URL="https://api.mainnet-beta.solana.com" \
  -e CORS_ORIGIN="https://your-vercel-domain.vercel.app" \
  -e DAILY_CALL_BUDGET=2000 \
  tailwatch-api
```

### Option B: Node PaaS (Railway / Render / Fly.io / VM)
- **Root Directory:** `.`
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm run start:api` (`node dist/index.js serve`)

### API Environment Variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `COINGECKO_API_KEY` | Yes | — | CoinGecko Pro Onchain API key (server-side only) |
| `PORT` | No | `3000` | HTTP listen port |
| `HOST` | No | `0.0.0.0` (`NODE_ENV=production`) / `127.0.0.1` | Bind address |
| `SOLANA_RPC_URL` | No | `https://api.mainnet-beta.solana.com` | Solana RPC endpoint |
| `CORS_ORIGIN` | Recommended | `*` | Allowed frontend origin(s), comma-separated (set to Vercel URL) |
| `DAILY_CALL_BUDGET` | Recommended | unlimited | Daily UTC CoinGecko call cap tracked in `.cache/usage.json`; returns cached data or `503 BUDGET_EXHAUSTED` once reached |
| `TAILWATCH_FEED_REFRESH_MINUTES` | No | `30` | Lazy `/api/feed` refresh interval (enforced `>= 30` min) |
| `TAILWATCH_SERVER_CACHE_TTL_SECONDS` | No | `120` | Response cache TTL (clamped `60–300`s) |
| `TAILWATCH_RATE_LIMIT_MAX` | No | `60` | Per-IP requests per window |
| `TAILWATCH_RATE_LIMIT_WINDOW_MS` | No | `60000` | Per-IP rate-limit window (ms) |
| `TAILWATCH_TRUST_PROXY` | PaaS behind proxy | `0` | Set `1` behind reverse proxies so rate-limiting uses `X-Forwarded-For` |
| `ENABLE_DEEP` | No | `false` (`NODE_ENV=production`) / `true` (dev) | Enables `?deep=1` repository cloning & `@solana-epic/cli` scanning (concurrency `1`); returns `403 {error:"DEEP_SCAN_DISABLED"}` when disabled |
| `DEEP_CLONE_TIMEOUT_MS` | No | `30000` | Maximum shallow `git clone` / `fetch` duration (ms) for deep scans |
| `DEEP_MAX_REPO_MB` | No | `50` | Maximum cloned repository size (MB) before aborting deep scan |

---

## 2. Deploy the Frontend (`web/` on Vercel)

1. Import the repository into Vercel.
2. Configure **Root Directory** as `web`.
3. Vercel picks up `web/vercel.json` (`framework: vite`, `buildCommand: npm run build`, `outputDirectory: dist`).
4. Set **Environment Variable** in Vercel:
   - `VITE_API_URL=https://your-api-domain.com` (no trailing slash).
5. Deploy, then copy the resulting Vercel URL into `CORS_ORIGIN` on the API server and restart/redeploy the API.

Local test build for `web/`:
```bash
cd web
npm ci
VITE_API_URL=https://your-api-domain.com npm run build
```

---

## 3. Post-Deploy Smoke Checks

Replace `https://your-api-domain.com` with your deployed API URL:

```bash
curl -sS https://your-api-domain.com/api/health
curl -sS https://your-api-domain.com/api/score/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
curl -sS https://your-api-domain.com/api/study
```

Expected checks:
- `/api/health` returns `200` with `"status": "ok"` and `dailyBudget` info.
- `/api/score/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` returns `200` with `USDC`, `riskScore`, `level`, `subscores`, `controlFlags`, and `ageBaseline`.
- `/api/study` returns `200` with `baselines` (`baselines.json`) and `latestMetrics` / `latestComparisons` decile tables (even without `snapshots/` present).
