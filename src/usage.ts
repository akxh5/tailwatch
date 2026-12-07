import fs from "node:fs";
import path from "node:path";

export const DEFAULT_USAGE_FILE = path.join(".cache", "usage.json");
const MAX_HISTORY_ENTRIES = 100;

export class BudgetExhaustedError extends Error {
  readonly date: string;
  readonly used: number;
  readonly limit: number;

  constructor(date: string, used: number, limit: number, message?: string) {
    super(
      message ??
        `Daily CoinGecko call budget exhausted for ${date} (${used}/${limit} calls used).`
    );
    this.name = "BudgetExhaustedError";
    this.date = date;
    this.used = used;
    this.limit = limit;
  }
}

export interface UsageHistoryEntry {
  timestamp: string;
  command: string;
  calls: number;
  cacheHits: number;
}

export interface UsageStore {
  totalCalls: number;
  totalCacheHits: number;
  dailyCalls: Record<string, number>;
  lastUpdatedAt: string;
  history: UsageHistoryEntry[];
}

export interface CommandUsageStats {
  apiCalls: number;
  cacheHits: number;
  persistedCalls?: number;
}

export interface DailyBudgetStatus {
  date: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  exhausted: boolean;
}

export function resolveDailyCallBudget(override?: number | null): number | null {
  if (override !== undefined) {
    if (override === null || !Number.isFinite(override) || override < 0) {
      return null;
    }
    return Math.floor(override);
  }
  const raw =
    process.env.DAILY_CALL_BUDGET ?? process.env.TAILWATCH_DAILY_CALL_BUDGET;
  if (raw === undefined || raw.trim() === "") {
    return null;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return Math.floor(parsed);
}

export function utcDateKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function backfillDailyCallsFromHistory(history: UsageHistoryEntry[]): Record<string, number> {
  const daily: Record<string, number> = {};
  for (const entry of history) {
    if (typeof entry?.timestamp === "string" && typeof entry?.calls === "number") {
      const day = entry.timestamp.slice(0, 10);
      daily[day] = (daily[day] ?? 0) + entry.calls;
    }
  }
  return daily;
}

export function readUsageStore(
  filePath = DEFAULT_USAGE_FILE,
  nowFn: () => Date = () => new Date()
): UsageStore {
  const nowIso = nowFn().toISOString();
  const empty: UsageStore = {
    totalCalls: 0,
    totalCacheHits: 0,
    dailyCalls: {},
    lastUpdatedAt: nowIso,
    history: [],
  };

  if (!fs.existsSync(filePath)) {
    return empty;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8")) as Partial<UsageStore>;
    const history = Array.isArray(parsed.history) ? parsed.history : [];
    const dailyCalls =
      parsed.dailyCalls && typeof parsed.dailyCalls === "object"
        ? { ...parsed.dailyCalls }
        : backfillDailyCallsFromHistory(history);

    return {
      totalCalls: typeof parsed.totalCalls === "number" ? parsed.totalCalls : 0,
      totalCacheHits:
        typeof parsed.totalCacheHits === "number" ? parsed.totalCacheHits : 0,
      dailyCalls,
      lastUpdatedAt: parsed.lastUpdatedAt ?? nowIso,
      history,
    };
  } catch {
    return empty;
  }
}

function writeUsageStore(filePath: string, store: UsageStore): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), "utf8");
}

export function getDailyUsageStatus(
  options: {
    filePath?: string;
    budgetLimit?: number | null;
    nowFn?: () => Date;
  } = {}
): DailyBudgetStatus {
  const filePath = options.filePath ?? DEFAULT_USAGE_FILE;
  const nowFn = options.nowFn ?? (() => new Date());
  const date = utcDateKey(nowFn());
  const limit = resolveDailyCallBudget(options.budgetLimit);
  const store = readUsageStore(filePath, nowFn);
  const used = store.dailyCalls[date] ?? 0;
  const remaining = limit !== null ? Math.max(0, limit - used) : null;
  const exhausted = limit !== null && used >= limit;

  return { date, used, limit, remaining, exhausted };
}

/**
 * Checks whether the daily CoinGecko call budget has room for `count` call(s),
 * throwing `BudgetExhaustedError` if exhausted, and atomically records the call(s)
 * in `.cache/usage.json`.
 */
export function consumeDailyCallBudget(
  options: {
    filePath?: string;
    budgetLimit?: number | null;
    count?: number;
    nowFn?: () => Date;
  } = {}
): DailyBudgetStatus {
  const filePath = options.filePath ?? DEFAULT_USAGE_FILE;
  const nowFn = options.nowFn ?? (() => new Date());
  const count = options.count ?? 1;
  const limit = resolveDailyCallBudget(options.budgetLimit);
  const now = nowFn();
  const nowIso = now.toISOString();
  const date = utcDateKey(now);

  const store = readUsageStore(filePath, () => now);
  const used = store.dailyCalls[date] ?? 0;

  if (limit !== null && used + count > limit) {
    throw new BudgetExhaustedError(date, used, limit);
  }

  const nextUsed = used + count;
  store.dailyCalls[date] = nextUsed;
  store.totalCalls += count;
  store.lastUpdatedAt = nowIso;
  writeUsageStore(filePath, store);

  return {
    date,
    used: nextUsed,
    limit,
    remaining: limit !== null ? Math.max(0, limit - nextUsed) : null,
    exhausted: limit !== null && nextUsed >= limit,
  };
}

/**
 * Persists per-command CoinGecko API call counts and the running total to `.cache/usage.json`.
 * If calls were already persisted incrementally via `consumeDailyCallBudget`, only the
 * unpersisted delta is added to `totalCalls` and `dailyCalls` so counts are never doubled.
 */
export function recordCoinGeckoUsage(
  command: string,
  stats: CommandUsageStats,
  options: { filePath?: string; nowFn?: () => Date } = {}
): UsageStore {
  const filePath = options.filePath ?? DEFAULT_USAGE_FILE;
  const nowFn = options.nowFn ?? (() => new Date());
  const now = nowFn();
  const nowIso = now.toISOString();
  const date = utcDateKey(now);

  const store = readUsageStore(filePath, () => now);
  const alreadyPersisted = Math.max(0, stats.persistedCalls ?? 0);
  const unpersistedCalls = Math.max(0, stats.apiCalls - alreadyPersisted);

  store.totalCalls += unpersistedCalls;
  store.totalCacheHits += stats.cacheHits;
  store.dailyCalls[date] = (store.dailyCalls[date] ?? 0) + unpersistedCalls;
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

  writeUsageStore(filePath, store);
  return store;
}
