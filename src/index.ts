#!/usr/bin/env node
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { analyzeSolanaToken } from "./analyzer.js";
import {
  computeAndSaveBaselines,
  formatBaselinesTable,
  loadBaselines,
} from "./baselines.js";
import { DiskCache } from "./cache.js";
import {
  ApiError,
  BudgetExhaustedError,
  CoinGeckoClient,
  NotFoundError,
  RateLimitError,
} from "./client.js";
import {
  extractTransferHookProgramId,
  lookupOtterSecVerification,
  runDeepScan,
  sanitizeDeepText,
  type DeepScanResult,
} from "./deepScan.js";
import { formatDiagnosticsTable, loadAndComputeDiagnostics } from "./diagnostics.js";
import { formatMetricsReport, loadAndComputeMetrics, type MetricTarget } from "./metrics.js";
import {
  formatRankedScoreTable,
  scoreTokenAnalysis,
  type TokenRiskScoreOutput,
} from "./scorer.js";
import { createTailwatchServer } from "./server.js";
import {
  compareSnapshot,
  createSnapshot,
  findLatestSnapshotFile,
  formatCompareTable,
  reclassifyCompareFile,
  type OutcomeWindow,
  type SnapshotCompareReport,
} from "./snapshots.js";
import {
  getSolanaMintAccount,
  getSolanaMintAccounts,
  getSolanaTopHolders,
  type SolanaMintInfo,
  type TopHoldersInfo,
} from "./solanaRpc.js";
import type { TokenAnalysisOutput } from "./types.js";
import { DEFAULT_USAGE_FILE, recordCoinGeckoUsage } from "./usage.js";

function printUsage(): void {
  console.error(
    [
      "Usage:",
      "  tailwatch <solana-token-address>           Analyze token via CoinGecko Onchain API",
      "  tailwatch score <address|file|dir>...      Compute 0-100 risk score(s) (--json / --table / --deep / --no-deep / --no-rpc / --no-cache)",
      "  tailwatch deep <mint-address>              Scan Token-2022 transferHook via OtterSec + @solana-epic/cli (--no-cache)",
      "  tailwatch mint <solana-token-address>      Read mint authority, freeze authority & Token-2022 extensions via Solana RPC",
      "  tailwatch snapshot [N]                     Scan N tokens (default 10) (--min-age-days <d> --max-age-days <d> --age-minutes-min <m> --age-minutes-max <m> --min-liquidity <usd> --max-liquidity <usd>)",
      "  tailwatch compare [snapshot-file]          Rescan tokens from a snapshot (--window=24h|72h|7d / --reclassify <cmp.json> / --json)",
      "  tailwatch metrics [snapshot] <compare>     Print decile failure/collapse rates + precision/recall at 40/50/60/75 (--target=failed|collapsed / --json)",
      "  tailwatch diagnostics <snap> <cmp>...      Print per-cohort single-feature AUC & medians for failed vs surviving (--json)",
      "  tailwatch baselines                        Compute age-cohort failure baselines across all snapshots/comparisons -> baselines.json (--json)",
      "  tailwatch ottersec <program-id>            Query OtterSec verification API for a program ID (--no-cache)",
      "  tailwatch serve [--port=3000]              Start Tailwatch HTTP API server (/api/health, /api/score/:address, /api/feed, /api/study)",
    ].join("\n")
  );
}

function logCoinGeckoUsage(command: string, client: CoinGeckoClient | null): void {
  if (!client) return;
  const stats = client.getUsageStats();
  if (stats.apiCalls === 0 && stats.cacheHits === 0) return;
  const store = recordCoinGeckoUsage(command, stats);
  console.error(
    `[CoinGecko usage] command=${command} calls=${stats.apiCalls} (cacheHits=${stats.cacheHits}) | runningTotal=${store.totalCalls} (${DEFAULT_USAGE_FILE})`
  );
}

function getCoinGeckoClient(cache: DiskCache | null): CoinGeckoClient {
  const apiKey = process.env.COINGECKO_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error(
      "COINGECKO_API_KEY is not set. Add it to your .env file (see .env.example)."
    );
  }
  return new CoinGeckoClient({ apiKey, cache });
}

function expandScoreTargets(rawTargets: string[]): string[] {
  const expanded: string[] = [];
  for (const target of rawTargets) {
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
      const files = fs
        .readdirSync(target)
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => path.join(target, name));
      expanded.push(...files);
    } else {
      expanded.push(target);
    }
  }
  return expanded;
}

interface LoadedAnalysis {
  analysis: TokenAnalysisOutput;
  embeddedMint?: SolanaMintInfo | null;
  embeddedTopHolders?: TopHoldersInfo | null;
}

async function loadAnalysisForTarget(
  target: string,
  getClient: () => CoinGeckoClient,
  bypassCache: boolean
): Promise<LoadedAnalysis> {
  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    const raw = JSON.parse(fs.readFileSync(target, "utf8")) as
      | TokenAnalysisOutput
      | {
          analysis: TokenAnalysisOutput;
          mint?: SolanaMintInfo | null;
          topHolders?: TopHoldersInfo | null;
        };
    if ("analysis" in raw && raw.analysis) {
      return {
        analysis: raw.analysis,
        embeddedMint: raw.mint,
        embeddedTopHolders: raw.topHolders,
      };
    }
    return { analysis: raw as TokenAnalysisOutput };
  }
  if (target.endsWith(".json")) {
    throw new Error(`Sample file not found: ${target}`);
  }
  const analysis = await analyzeSolanaToken(getClient(), target, { bypassCache });
  return { analysis };
}

async function handleScoreCommand(args: string[]): Promise<number> {
  const forceJson = args.includes("--json");
  const forceTable = args.includes("--table");
  const forceDeep = args.includes("--deep");
  const skipDeep = args.includes("--no-deep");
  const skipRpc = args.includes("--no-rpc");
  const bypassCache = args.includes("--no-cache");
  const rawTargets = args.filter((a) => !a.startsWith("--"));

  if (rawTargets.length === 0) {
    printUsage();
    return 1;
  }

  const targets = expandScoreTargets(rawTargets);
  if (targets.length === 0) {
    console.error("Error: No JSON files or token addresses found to score.");
    return 1;
  }

  const cache = bypassCache ? null : new DiskCache();
  let cachedClient: CoinGeckoClient | null = null;
  const getClient = () => {
    if (!cachedClient) {
      cachedClient = getCoinGeckoClient(cache);
    }
    return cachedClient;
  };

  const baselines = loadBaselines();
  let holdersRateLimited = false;
  const scores: TokenRiskScoreOutput[] = [];
  for (const target of targets) {
    const { analysis, embeddedMint, embeddedTopHolders } = await loadAnalysisForTarget(
      target,
      getClient,
      bypassCache
    );

    let mint: SolanaMintInfo | null = embeddedMint ?? null;
    if (!mint && !skipRpc) {
      try {
        mint = await getSolanaMintAccount(analysis.tokenAddress, {
          cache,
          bypassCache,
        });
      } catch {
        mint = null;
      }
    }

    let topHolders: TopHoldersInfo | null = embeddedTopHolders ?? null;
    if (!topHolders && !skipRpc && !holdersRateLimited) {
      try {
        topHolders = await getSolanaTopHolders(analysis.tokenAddress, {
          knownPoolAddresses: analysis.poolAddresses,
          totalSupplyRaw: mint?.supply ?? null,
          cache,
          bypassCache,
          maxRetries: 0,
        });
      } catch {
        topHolders = null;
        holdersRateLimited = true;
      }
    }

    let deepScan: DeepScanResult | null | undefined;
    const hasHookProgram = mint ? extractTransferHookProgramId(mint) !== null : false;
    if (!skipDeep && (forceDeep || hasHookProgram)) {
      if (mint) {
        deepScan = await runDeepScan(analysis.tokenAddress, {
          mint,
          cache,
          bypassCache,
        });
      } else if (forceDeep) {
        deepScan = {
          mintAddress: analysis.tokenAddress,
          status: "no_custom_program",
          message: "no custom program to scan",
          programId: null,
          verification: null,
          anchorPrograms: [],
          findings: [],
          findingsBySeverity: {},
          controlFlags: [],
        };
      }
    }

    scores.push(scoreTokenAnalysis(analysis, { mint, topHolders, deepScan, baselines }));
  }

  logCoinGeckoUsage("score", cachedClient);

  if (forceTable || (!forceJson && scores.length > 1)) {
    const sorted = [...scores].sort((a, b) => b.riskScore - a.riskScore);
    console.log(formatRankedScoreTable(sorted));
  } else if (scores.length === 1) {
    console.log(JSON.stringify(scores[0], null, 2));
  } else {
    const sorted = [...scores].sort((a, b) => b.riskScore - a.riskScore);
    console.log(JSON.stringify(sorted, null, 2));
  }

  return 0;
}

async function handleDeepCommand(args: string[]): Promise<number> {
  const bypassCache = args.includes("--no-cache");
  const positional = args.filter((a) => !a.startsWith("--"));
  const mintAddress = positional[0]?.trim();
  if (!mintAddress) {
    printUsage();
    return 1;
  }
  const cache = bypassCache ? null : new DiskCache();
  const result = await runDeepScan(mintAddress, { cache, bypassCache });
  console.log(JSON.stringify(result, null, 2));
  return 0;
}

async function handleMintCommand(args: string[]): Promise<number> {
  const bypassCache = args.includes("--no-cache");
  const positional = args.filter((a) => !a.startsWith("--"));
  const mintAddress = positional[0]?.trim();
  if (!mintAddress) {
    printUsage();
    return 1;
  }
  const cache = bypassCache ? null : new DiskCache();
  const mintInfo = await getSolanaMintAccount(mintAddress, { cache, bypassCache });
  console.log(JSON.stringify(mintInfo, null, 2));
  return 0;
}

function parseNumericOption(
  args: string[],
  flagName: string
): { value?: number; consumedIndices: Set<number> } {
  const consumed = new Set<number>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith(`${flagName}=`)) {
      consumed.add(i);
      return { value: Number(arg.slice(flagName.length + 1)), consumedIndices: consumed };
    }
    if (arg === flagName && i + 1 < args.length) {
      consumed.add(i);
      consumed.add(i + 1);
      return { value: Number(args[i + 1]), consumedIndices: consumed };
    }
  }
  return { consumedIndices: consumed };
}

async function handleSnapshotCommand(args: string[]): Promise<number> {
  const forceJson = args.includes("--json");
  const skipRpc = args.includes("--no-rpc");
  const bypassCache = args.includes("--no-cache");
  const includeSeen = args.includes("--include-seen");

  const shareOpt = parseNumericOption(args, "--new-share");
  const minAgeOpt = parseNumericOption(args, "--min-age-days");
  const maxAgeOpt = parseNumericOption(args, "--max-age-days");
  const ageMinMinsOpt = parseNumericOption(args, "--age-minutes-min");
  const ageMaxMinsOpt = parseNumericOption(args, "--age-minutes-max");
  const minLiqOpt = parseNumericOption(args, "--min-liquidity");
  const maxLiqOpt = parseNumericOption(args, "--max-liquidity");

  const consumed = new Set<number>([
    ...shareOpt.consumedIndices,
    ...minAgeOpt.consumedIndices,
    ...maxAgeOpt.consumedIndices,
    ...ageMinMinsOpt.consumedIndices,
    ...ageMaxMinsOpt.consumedIndices,
    ...minLiqOpt.consumedIndices,
    ...maxLiqOpt.consumedIndices,
  ]);
  const positional = args.filter((a, idx) => !a.startsWith("--") && !consumed.has(idx));

  const newPoolsShare = shareOpt.value ?? 0.8;
  const minAgeDays = minAgeOpt.value;
  const maxAgeDays = maxAgeOpt.value;
  const ageMinutesMin = ageMinMinsOpt.value;
  const ageMinutesMax = ageMaxMinsOpt.value;
  const minLiquidity = minLiqOpt.value;
  const maxLiquidity = maxLiqOpt.value;

  let count = 10;
  if (positional.length > 0) {
    const parsed = Number(positional[0]);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      console.error("Error: snapshot count N must be a positive integer.");
      return 1;
    }
    count = parsed;
  }

  if (!Number.isFinite(newPoolsShare) || newPoolsShare < 0 || newPoolsShare > 1) {
    console.error("Error: --new-share must be a number between 0 and 1.");
    return 1;
  }
  for (const [label, val] of [
    ["--min-age-days", minAgeDays],
    ["--max-age-days", maxAgeDays],
    ["--age-minutes-min", ageMinutesMin],
    ["--age-minutes-max", ageMinutesMax],
    ["--min-liquidity", minLiquidity],
    ["--max-liquidity", maxLiquidity],
  ] as const) {
    if (val !== undefined && (!Number.isFinite(val) || val < 0)) {
      console.error(`Error: ${label} must be a non-negative number.`);
      return 1;
    }
  }
  if (minLiquidity !== undefined && maxLiquidity !== undefined && minLiquidity > maxLiquidity) {
    console.error("Error: --min-liquidity must not exceed --max-liquidity.");
    return 1;
  }
  if (ageMinutesMin !== undefined && ageMinutesMax !== undefined && ageMinutesMin > ageMinutesMax) {
    console.error("Error: --age-minutes-min must not exceed --age-minutes-max.");
    return 1;
  }

  const cache = bypassCache ? null : new DiskCache();
  const client = getCoinGeckoClient(cache);
  const { filePath, snapshot } = await createSnapshot(client, {
    count,
    newPoolsShare,
    minAgeDays,
    maxAgeDays,
    ageMinutesMin,
    ageMinutesMax,
    minLiquidity,
    maxLiquidity,
    skipExisting: !includeSeen,
    bypassCache,
    includeRpc: !skipRpc,
    batchMintFetcher: (addrs) =>
      getSolanaMintAccounts(addrs, { cache, bypassCache }),
    topHoldersFetcher: async (addr, analysis, mint) => {
      try {
        return await getSolanaTopHolders(addr, {
          knownPoolAddresses: analysis.poolAddresses,
          totalSupplyRaw: mint?.supply ?? null,
          cache,
          bypassCache,
          maxRetries: 0,
        });
      } catch {
        return null;
      }
    },
  });

  logCoinGeckoUsage("snapshot", client);

  if (forceJson) {
    console.log(JSON.stringify({ filePath, snapshot }, null, 2));
  } else {
    console.log(`Saved snapshot (${snapshot.count} tokens) to ${filePath}`);
    console.log(formatRankedScoreTable(snapshot.tokens.map((t) => t.score)));
  }

  return 0;
}

async function handleCompareCommand(args: string[]): Promise<number> {
  const forceJson = args.includes("--json");
  const skipRpc = args.includes("--no-rpc");
  const windowArg = args.find((a) => a.startsWith("--window="));
  const explicitWindow = windowArg
    ? (windowArg.slice("--window=".length) as OutcomeWindow)
    : undefined;
  const reclassifyIdx = args.indexOf("--reclassify");
  const reclassifyPath = reclassifyIdx !== -1 ? args[reclassifyIdx + 1] : undefined;
  const positional = args.filter(
    (a, idx) =>
      !a.startsWith("--") && (reclassifyIdx === -1 || idx !== reclassifyIdx + 1)
  );

  const cache = new DiskCache();
  let client: CoinGeckoClient | null = null;
  try {
    client = getCoinGeckoClient(cache);
  } catch (err) {
    if (!reclassifyPath) throw err;
  }

  const report = reclassifyPath
    ? await reclassifyCompareFile(reclassifyPath, {
        snapshotFilePath: positional[0],
        outcomeWindow: explicitWindow,
        client,
      })
    : await compareSnapshot(client!, positional[0] ?? findLatestSnapshotFile(), {
        includeRpc: !skipRpc,
        outcomeWindow: explicitWindow,
        batchMintFetcher: (addrs) =>
          getSolanaMintAccounts(addrs, { cache, bypassCache: true }),
      });

  logCoinGeckoUsage(reclassifyPath ? "compare --reclassify" : "compare", client);

  if (forceJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatCompareTable(report));
  }

  return 0;
}

async function handleBaselinesCommand(args: string[]): Promise<number> {
  const forceJson = args.includes("--json");
  const baselines = computeAndSaveBaselines();
  if (forceJson) {
    console.log(JSON.stringify(baselines, null, 2));
  } else {
    console.log(formatBaselinesTable(baselines));
  }
  return 0;
}

async function handleMetricsCommand(args: string[]): Promise<number> {
  const forceJson = args.includes("--json");
  const targetArg = args.find((a) => a.startsWith("--target="));
  const targetValue = targetArg ? targetArg.slice("--target=".length) : "failed";
  if (targetValue !== "failed" && targetValue !== "collapsed") {
    console.error("Error: --target must be 'failed' or 'collapsed'.");
    return 1;
  }
  const positional = args.filter((a) => !a.startsWith("--"));

  if (positional.length === 0) {
    printUsage();
    return 1;
  }

  let snapshotFile: string;
  let compareFile: string;
  if (positional.length === 1) {
    compareFile = positional[0];
    const cmp = JSON.parse(
      fs.readFileSync(compareFile, "utf8")
    ) as SnapshotCompareReport;
    snapshotFile = cmp.snapshotFile;
  } else {
    snapshotFile = positional[0];
    compareFile = positional[1];
  }

  const report = loadAndComputeMetrics(
    snapshotFile,
    compareFile,
    undefined,
    targetValue as MetricTarget
  );
  if (forceJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatMetricsReport(report));
  }
  return 0;
}

async function handleDiagnosticsCommand(args: string[]): Promise<number> {
  const forceJson = args.includes("--json");
  const positional = args.filter((a) => !a.startsWith("--"));

  if (positional.length === 0) {
    printUsage();
    return 1;
  }

  const pairs: Array<{ snapshotFile: string; compareFile: string }> = [];
  if (positional.length === 1) {
    const compareFile = positional[0];
    const cmp = JSON.parse(
      fs.readFileSync(compareFile, "utf8")
    ) as SnapshotCompareReport;
    pairs.push({ snapshotFile: cmp.snapshotFile, compareFile });
  } else {
    if (positional.length % 2 !== 0) {
      console.error(
        "Error: diagnostics requires either a single <compare-file> or <snapshot> <compare> pairs."
      );
      return 1;
    }
    for (let i = 0; i < positional.length; i += 2) {
      pairs.push({ snapshotFile: positional[i], compareFile: positional[i + 1] });
    }
  }

  const report = loadAndComputeDiagnostics(pairs);
  if (forceJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatDiagnosticsTable(report));
  }
  return 0;
}

async function handleOtterSecCommand(args: string[]): Promise<number> {
  const bypassCache = args.includes("--no-cache");
  const positional = args.filter((a) => !a.startsWith("--"));
  const programId = positional[0]?.trim();
  if (!programId) {
    printUsage();
    return 1;
  }
  const cache = bypassCache ? null : new DiskCache();
  const info = await lookupOtterSecVerification(programId, {
    cache,
    bypassCache,
  });
  console.log(JSON.stringify(info, null, 2));
  return 0;
}

function reportError(err: unknown, targetLabel: string): number {
  if (err instanceof BudgetExhaustedError) {
    console.error(
      JSON.stringify(
        {
          error: "BUDGET_EXHAUSTED",
          status: 503,
          message: err.message,
        },
        null,
        2
      )
    );
    return 1;
  }

  if (err instanceof NotFoundError) {
    console.error(
      JSON.stringify(
        {
          error: "NOT_FOUND",
          status: 404,
          message: `Token or pool not found on Solana for address: ${targetLabel}`,
        },
        null,
        2
      )
    );
    return 1;
  }

  if (err instanceof RateLimitError) {
    console.error(
      JSON.stringify(
        {
          error: "RATE_LIMITED",
          status: 429,
          message: err.message,
        },
        null,
        2
      )
    );
    return 1;
  }

  if (err instanceof ApiError) {
    console.error(
      JSON.stringify(
        {
          error: "API_ERROR",
          status: err.status,
          message: err.message,
        },
        null,
        2
      )
    );
    return 1;
  }

  const message = sanitizeDeepText(
    err instanceof Error ? err.message : String(err)
  );
  console.error(
    JSON.stringify(
      {
        error: "UNEXPECTED_ERROR",
        message,
      },
      null,
      2
    )
  );
  return 1;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  const args = argv.filter((arg) => arg !== "--");
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    printUsage();
    return args.length === 0 ? 1 : 0;
  }

  const [command, ...rest] = args;

  try {
    if (command === "score") {
      return await handleScoreCommand(rest);
    }

    if (command === "deep") {
      return await handleDeepCommand(rest);
    }

    if (command === "mint") {
      return await handleMintCommand(rest);
    }

    if (command === "snapshot") {
      return await handleSnapshotCommand(rest);
    }

    if (command === "compare") {
      return await handleCompareCommand(rest);
    }

    if (command === "metrics") {
      return await handleMetricsCommand(rest);
    }

    if (command === "diagnostics") {
      return await handleDiagnosticsCommand(rest);
    }

    if (command === "baselines") {
      return await handleBaselinesCommand(rest);
    }

    if (command === "ottersec") {
      return await handleOtterSecCommand(rest);
    }

    if (command === "serve") {
      const portOpt = parseNumericOption(rest, "--port");
      const hostArg = rest.find((a) => a.startsWith("--host="));
      const host = hostArg ? hostArg.slice("--host=".length) : undefined;
      const srv = createTailwatchServer({
        ...(portOpt.value !== undefined && Number.isFinite(portOpt.value)
          ? { port: portOpt.value }
          : {}),
        ...(host ? { host } : {}),
      });
      const bound = await srv.start();
      console.log(`Tailwatch HTTP server listening on http://${bound.host}:${bound.port}`);
      await new Promise<void>((resolve) => {
        const shutdown = async () => {
          await srv.stop();
          resolve();
        };
        process.once("SIGINT", () => void shutdown());
        process.once("SIGTERM", () => void shutdown());
      });
      return 0;
    }

    const bypassCache = args.includes("--no-cache");
    const positional = (command === "analyze" ? rest : args).filter(
      (a) => !a.startsWith("--")
    );
    const tokenAddress = positional[0]?.trim();
    if (!tokenAddress) {
      printUsage();
      return 1;
    }

    const cache = bypassCache ? null : new DiskCache();
    const client = getCoinGeckoClient(cache);
    const result = await analyzeSolanaToken(client, tokenAddress, { bypassCache });
    logCoinGeckoUsage("analyze", client);
    console.log(JSON.stringify(result, null, 2));
    return 0;
  } catch (err) {
    return reportError(err, command === "analyze" ? (rest[0] ?? "") : command);
  }
}

const isEntryPoint =
  process.argv[1] &&
  (process.argv[1].endsWith("/index.ts") ||
    process.argv[1].endsWith("/index.js") ||
    process.argv[1].endsWith("\\index.ts") ||
    process.argv[1].endsWith("\\index.js"));

if (isEntryPoint) {
  main().then((code) => {
    process.exitCode = code;
  });
}
