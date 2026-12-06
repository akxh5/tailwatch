import fs from "node:fs";
import path from "node:path";

export const DEFAULT_USAGE_FILE = path.join(".cache", "usage.json");
const MAX_HISTORY_ENTRIES = 100;

export interface UsageHistoryEntry {
  timestamp: string;
  command: string;
  calls: number;
  cacheHits: number;
}

export interface UsageStore {
  totalCalls: number;
  totalCacheHits: number;
  lastUpdatedAt: string;
  history: UsageHistoryEntry[];
}

export interface CommandUsageStats {
  apiCalls: number;
  cacheHits: number;
}

/**
 * Persists per-command CoinGecko API call counts and the running total to `.cache/usage.json`.
 */
export function recordCoinGeckoUsage(
  command: string,
  stats: CommandUsageStats,
  options: { filePath?: string; nowFn?: () => Date } = {}
): UsageStore {
  const filePath = options.filePath ?? DEFAULT_USAGE_FILE;
  const nowIso = (options.nowFn ? options.nowFn() : new Date()).toISOString();

  let store: UsageStore = {
    totalCalls: 0,
    totalCacheHits: 0,
    lastUpdatedAt: nowIso,
    history: [],
  };

  if (fs.existsSync(filePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<UsageStore>;
      store = {
        totalCalls: typeof parsed.totalCalls === "number" ? parsed.totalCalls : 0,
        totalCacheHits:
          typeof parsed.totalCacheHits === "number" ? parsed.totalCacheHits : 0,
        lastUpdatedAt: parsed.lastUpdatedAt ?? nowIso,
        history: Array.isArray(parsed.history) ? parsed.history : [],
      };
    } catch {
      // Reset malformed usage file
    }
  }

  store.totalCalls += stats.apiCalls;
  store.totalCacheHits += stats.cacheHits;
  store.lastUpdatedAt = nowIso;
  store.history.push({
    timestamp: nowIso,
    command,
    calls: stats.apiCalls,
    cacheHits: stats.cacheHits,
  });

  if (store.history.length > MAX_HISTORY_ENTRIES) {
    store.history = store.history.slice(-MAX_HISTORY_ENTRIES);
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), "utf8");

  return store;
}
