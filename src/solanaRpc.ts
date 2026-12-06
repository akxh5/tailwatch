import { DiskCache } from "./cache.js";
import { computeBackoffMs, parseRetryAfterMs } from "./client.js";

export const DEFAULT_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const KNOWN_LP_CURVE_PROGRAMS = new Set([
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8", // Raydium AMM v4
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK", // Raydium CLMM
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C", // Raydium CPMM
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc", // Orca Whirlpool
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo", // Meteora DLMM
  "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB", // Meteora Pools
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", // Pump.fun bonding curve
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA", // PumpSwap AMM
  "5quBtoiQqxF9Jv6KYKctB59NT3gtJD2Y65kdnB1Uev3h", // Raydium Stable AMM
]);

export interface Token2022Extension {
  extension: string;
  state?: Record<string, unknown>;
}

export interface SolanaMintInfo {
  mintAddress: string;
  program: "spl-token" | "token-2022" | "unknown";
  programId: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number | null;
  supply: string | null;
  isInitialized: boolean | null;
  extensions: Token2022Extension[];
}

export interface TopHolderEntry {
  account: string;
  owner: string | null;
  amount: string;
  uiAmount: number;
  sharePercent: number;
}

export interface TopHoldersInfo {
  mintAddress: string;
  totalSupplyRaw: string;
  top1Share: number | null;
  top1SharePercent: number | null;
  top10Share: number | null;
  top10SharePercent: number | null;
  analyzedNonLpAccounts: number;
  excludedLpOrCurveAccounts: number;
  holders: TopHolderEntry[];
}

export interface SolanaRpcOptions {
  rpcUrl?: string;
  fetchFn?: typeof fetch;
  /** Disk cache instance. Defaults to DiskCache when using real fetch, or disabled when mock fetchFn is provided. */
  cache?: DiskCache | null;
  bypassCache?: boolean;
  maxRetries?: number;
  baseDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

interface RawParsedAccountValue {
  owner: string;
  data?:
    | {
        program?: string;
        parsed?: {
          type?: string;
          info?: {
            owner?: string;
            mintAuthority?: string | null;
            freezeAuthority?: string | null;
            decimals?: number;
            supply?: string;
            isInitialized?: boolean;
            extensions?: Array<{
              extension?: string;
              state?: Record<string, unknown>;
            }>;
          };
        };
      }
    | [string, string];
}

interface LargestAccountItem {
  address: string;
  amount: string;
  decimals: number;
  uiAmount: number | null;
  uiAmountString?: string;
}

interface JsonRpcResponse<T> {
  jsonrpc: string;
  id: number | string;
  error?: {
    code: number;
    message: string;
  };
  result?: {
    context?: { slot: number };
    value: T;
  };
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function parseMintAccountValue(
  mintAddress: string,
  account: RawParsedAccountValue
): SolanaMintInfo {
  const programId = account.owner;
  const program =
    programId === SPL_TOKEN_PROGRAM_ID
      ? "spl-token"
      : programId === TOKEN_2022_PROGRAM_ID
        ? "token-2022"
        : "unknown";

  if (Array.isArray(account.data)) {
    throw new Error(
      `Account ${mintAddress} returned unparsed binary data (owner: ${programId}); expected a parsed SPL/Token-2022 mint`
    );
  }

  const parsed = account.data?.parsed;
  if (!parsed || parsed.type !== "mint" || !parsed.info) {
    throw new Error(
      `Account ${mintAddress} is not a token mint (parsed type: ${parsed?.type ?? "unknown"}, owner: ${programId})`
    );
  }

  const info = parsed.info;
  const extensions: Token2022Extension[] = Array.isArray(info.extensions)
    ? info.extensions
        .filter((ext): ext is { extension: string; state?: Record<string, unknown> } =>
          typeof ext?.extension === "string"
        )
        .map((ext) => ({
          extension: ext.extension,
          ...(ext.state !== undefined ? { state: ext.state } : {}),
        }))
    : [];

  return {
    mintAddress,
    program,
    programId,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    decimals: typeof info.decimals === "number" ? info.decimals : null,
    supply: typeof info.supply === "string" ? info.supply : null,
    isInitialized:
      typeof info.isInitialized === "boolean" ? info.isInitialized : null,
    extensions,
  };
}

async function callSolanaRpc<T>(
  rpcUrl: string,
  method: string,
  params: unknown[],
  options: {
    fetchFn: typeof fetch;
    maxRetries: number;
    baseDelayMs: number;
    sleepFn: (ms: number) => Promise<void>;
  }
): Promise<T> {
  for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
    let response: Response;
    try {
      response = await options.fetchFn(rpcUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        }),
      });
    } catch (err) {
      if (attempt < options.maxRetries) {
        await options.sleepFn(computeBackoffMs(attempt, options.baseDelayMs, 15_000));
        continue;
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`Solana RPC network request failed for ${rpcUrl}: ${message}`);
    }

    if (response.ok) {
      const payload = (await response.json()) as JsonRpcResponse<T>;
      if (payload.error) {
        throw new Error(
          `Solana RPC error (${payload.error.code}): ${payload.error.message}`
        );
      }
      if (!payload.result) {
        throw new Error(`Solana RPC returned empty result for ${method}`);
      }
      return payload.result.value;
    }

    const bodyText = await response.text().catch(() => "");
    if ((response.status === 429 || response.status >= 500) && attempt < options.maxRetries) {
      const retryAfterMs =
        response.status === 429
          ? parseRetryAfterMs(response.headers.get("retry-after"))
          : undefined;
      await options.sleepFn(
        computeBackoffMs(attempt, options.baseDelayMs, 15_000, retryAfterMs)
      );
      continue;
    }

    throw new Error(
      `Solana RPC HTTP ${response.status} from ${rpcUrl}: ${bodyText || response.statusText}`
    );
  }

  throw new Error(`Solana RPC request failed for ${method}`);
}

/**
 * Reads a Solana token's mint account via JSON-RPC `getAccountInfo` (`jsonParsed`),
 * with short-TTL disk caching and retry/backoff on 429/5xx.
 */
export async function getSolanaMintAccount(
  mintAddress: string,
  options: SolanaRpcOptions = {}
): Promise<SolanaMintInfo> {
  const trimmed = mintAddress.trim();
  if (!trimmed) {
    throw new Error("Mint address is required");
  }

  const rpcUrl = (
    options.rpcUrl ??
    process.env.SOLANA_RPC_URL ??
    DEFAULT_SOLANA_RPC_URL
  ).trim();
  const fetchFn = options.fetchFn ?? fetch;
  const cache =
    options.cache !== undefined
      ? options.cache
      : options.fetchFn
        ? null
        : new DiskCache();
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 800;
  const sleepFn = options.sleepFn ?? defaultSleep;

  const cacheKey = `${rpcUrl}::${trimmed}`;
  if (cache && !options.bypassCache) {
    const cached = cache.get<SolanaMintInfo>("solana-rpc", cacheKey);
    if (cached !== undefined) {
      return cached;
    }
  }

  const account = await callSolanaRpc<RawParsedAccountValue | null>(
    rpcUrl,
    "getAccountInfo",
    [trimmed, { encoding: "jsonParsed" }],
    { fetchFn, maxRetries, baseDelayMs, sleepFn }
  );

  if (!account) {
    throw new Error(`Mint account not found on Solana RPC: ${trimmed}`);
  }

  const mintInfo = parseMintAccountValue(trimmed, account);

  if (cache) {
    cache.set("solana-rpc", cacheKey, mintInfo);
  }

  return mintInfo;
}

/**
 * Batch-fetches mint accounts via Solana RPC `getMultipleAccounts` (`jsonParsed`) in chunks.
 */
export async function getSolanaMintAccounts(
  mintAddresses: string[],
  options: SolanaRpcOptions & { chunkSize?: number } = {}
): Promise<Map<string, SolanaMintInfo | null>> {
  const rpcUrl = (
    options.rpcUrl ??
    process.env.SOLANA_RPC_URL ??
    DEFAULT_SOLANA_RPC_URL
  ).trim();
  const fetchFn = options.fetchFn ?? fetch;
  const cache =
    options.cache !== undefined
      ? options.cache
      : options.fetchFn
        ? null
        : new DiskCache();
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 800;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const chunkSize = options.chunkSize ?? 50;

  const results = new Map<string, SolanaMintInfo | null>();
  const missing: string[] = [];

  for (const rawAddr of mintAddresses) {
    const addr = rawAddr.trim();
    if (!addr || results.has(addr)) continue;

    if (cache && !options.bypassCache) {
      const cached = cache.get<SolanaMintInfo>("solana-rpc", `${rpcUrl}::${addr}`);
      if (cached !== undefined) {
        results.set(addr, cached);
        continue;
      }
    }

    results.set(addr, null);
    missing.push(addr);
  }

  for (let i = 0; i < missing.length; i += chunkSize) {
    const chunk = missing.slice(i, i + chunkSize);
    const values = await callSolanaRpc<Array<RawParsedAccountValue | null>>(
      rpcUrl,
      "getMultipleAccounts",
      [chunk, { encoding: "jsonParsed" }],
      { fetchFn, maxRetries, baseDelayMs, sleepFn }
    );

    for (let j = 0; j < chunk.length; j++) {
      const addr = chunk[j];
      const account = values?.[j] ?? null;
      if (!account) {
        results.set(addr, null);
        continue;
      }
      try {
        const mintInfo = parseMintAccountValue(addr, account);
        results.set(addr, mintInfo);
        if (cache) {
          cache.set("solana-rpc", `${rpcUrl}::${addr}`, mintInfo);
        }
      } catch {
        results.set(addr, null);
      }
    }
  }

  return results;
}

export interface TopHolderOptions extends SolanaRpcOptions {
  knownPoolAddresses?: string[];
  totalSupplyRaw?: string | null;
}

/**
 * Fetches top token holders via `getTokenLargestAccounts` + `getMultipleAccounts`,
 * excluding LP pools and bonding-curve/program-owned vaults.
 */
export async function getSolanaTopHolders(
  mintAddress: string,
  options: TopHolderOptions = {}
): Promise<TopHoldersInfo> {
  const trimmed = mintAddress.trim();
  if (!trimmed) {
    throw new Error("Mint address is required");
  }

  const rpcUrl = (
    options.rpcUrl ??
    process.env.SOLANA_RPC_URL ??
    DEFAULT_SOLANA_RPC_URL
  ).trim();
  const fetchFn = options.fetchFn ?? fetch;
  const cache =
    options.cache !== undefined
      ? options.cache
      : options.fetchFn
        ? null
        : new DiskCache();
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 1000;
  const sleepFn = options.sleepFn ?? defaultSleep;

  const cacheKey = `${rpcUrl}::largest::${trimmed}`;
  if (cache && !options.bypassCache) {
    const cached = cache.get<TopHoldersInfo>("solana-largest", cacheKey);
    if (cached !== undefined) {
      return cached;
    }
  }

  let totalSupplyRaw = options.totalSupplyRaw ?? null;
  if (!totalSupplyRaw) {
    const mintInfo = await getSolanaMintAccount(trimmed, {
      rpcUrl,
      fetchFn,
      cache,
      bypassCache: options.bypassCache,
      maxRetries,
      baseDelayMs,
      sleepFn,
    });
    totalSupplyRaw = mintInfo.supply;
  }

  const largest = await callSolanaRpc<LargestAccountItem[]>(
    rpcUrl,
    "getTokenLargestAccounts",
    [trimmed],
    { fetchFn, maxRetries, baseDelayMs, sleepFn }
  );

  const accountAddrs = largest.map((item) => item.address);
  const parsedTokenAccounts =
    accountAddrs.length > 0
      ? await callSolanaRpc<Array<RawParsedAccountValue | null>>(
          rpcUrl,
          "getMultipleAccounts",
          [accountAddrs, { encoding: "jsonParsed" }],
          { fetchFn, maxRetries, baseDelayMs, sleepFn }
        )
      : [];

  const tokenOwnersByAccount = new Map<string, string>();
  const uniqueOwners: string[] = [];
  const seenOwners = new Set<string>();

  for (let i = 0; i < accountAddrs.length; i++) {
    const parsed = parsedTokenAccounts[i];
    const ownerPubkey = !Array.isArray(parsed?.data)
      ? parsed?.data?.parsed?.info?.owner
      : undefined;
    if (ownerPubkey) {
      tokenOwnersByAccount.set(accountAddrs[i], ownerPubkey);
      if (!seenOwners.has(ownerPubkey)) {
        seenOwners.add(ownerPubkey);
        uniqueOwners.push(ownerPubkey);
      }
    }
  }

  const ownerAccountInfos =
    uniqueOwners.length > 0
      ? await callSolanaRpc<Array<RawParsedAccountValue | null>>(
          rpcUrl,
          "getMultipleAccounts",
          [uniqueOwners, { encoding: "base64" }],
          { fetchFn, maxRetries, baseDelayMs, sleepFn }
        )
      : [];

  const programOwnedAuthorities = new Set<string>();
  for (let i = 0; i < uniqueOwners.length; i++) {
    const ownerAcct = ownerAccountInfos[i];
    if (ownerAcct && ownerAcct.owner !== SYSTEM_PROGRAM_ID) {
      programOwnedAuthorities.add(uniqueOwners[i]);
    }
  }

  const knownPools = new Set(options.knownPoolAddresses ?? []);
  const supplyBigInt = totalSupplyRaw ? BigInt(totalSupplyRaw) : 0n;
  const supplyNumber = Number(supplyBigInt);

  let excludedLpOrCurveAccounts = 0;
  const nonLpHolders: TopHolderEntry[] = [];

  for (const item of largest) {
    const tokenOwner = tokenOwnersByAccount.get(item.address) ?? null;
    const isLpOrCurve =
      knownPools.has(item.address) ||
      (tokenOwner !== null &&
        (knownPools.has(tokenOwner) ||
          KNOWN_LP_CURVE_PROGRAMS.has(tokenOwner) ||
          programOwnedAuthorities.has(tokenOwner)));

    if (isLpOrCurve) {
      excludedLpOrCurveAccounts++;
      continue;
    }

    const amountNum = Number(item.amount);
    const shareRatio =
      supplyNumber > 0 && Number.isFinite(amountNum) ? amountNum / supplyNumber : 0;

    nonLpHolders.push({
      account: item.address,
      owner: tokenOwner,
      amount: item.amount,
      uiAmount: item.uiAmount ?? Number(item.uiAmountString ?? 0),
      sharePercent: Number((shareRatio * 100).toFixed(4)),
    });
  }

  const top1Share =
    nonLpHolders.length > 0 && supplyNumber > 0
      ? Number((Number(nonLpHolders[0].amount) / supplyNumber).toFixed(6))
      : null;
  const top10Sum = nonLpHolders
    .slice(0, 10)
    .reduce((sum, h) => sum + Number(h.amount), 0);
  const top10Share =
    nonLpHolders.length > 0 && supplyNumber > 0
      ? Number((top10Sum / supplyNumber).toFixed(6))
      : null;

  const info: TopHoldersInfo = {
    mintAddress: trimmed,
    totalSupplyRaw: totalSupplyRaw ?? "0",
    top1Share,
    top1SharePercent: top1Share !== null ? Number((top1Share * 100).toFixed(2)) : null,
    top10Share,
    top10SharePercent: top10Share !== null ? Number((top10Share * 100).toFixed(2)) : null,
    analyzedNonLpAccounts: nonLpHolders.length,
    excludedLpOrCurveAccounts,
    holders: nonLpHolders.slice(0, 5),
  };

  if (cache) {
    cache.set("solana-largest", cacheKey, info);
  }

  return info;
}
