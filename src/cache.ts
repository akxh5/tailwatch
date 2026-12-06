import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const DEFAULT_CACHE_DIR = ".cache";
export const DEFAULT_CACHE_TTL_MS = 60_000;

export interface DiskCacheOptions {
  dir?: string;
  ttlMs?: number;
  nowFn?: () => number;
}

interface CacheEnvelope<T> {
  key: string;
  createdAt: number;
  expiresAt: number;
  value: T;
}

export function resolveDefaultCacheTtlMs(): number {
  const raw = process.env.TAILWATCH_CACHE_TTL_SECONDS;
  if (raw !== undefined && raw.trim() !== "") {
    const seconds = Number(raw);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000);
    }
  }
  return DEFAULT_CACHE_TTL_MS;
}

export class DiskCache {
  readonly dir: string;
  readonly ttlMs: number;
  private readonly nowFn: () => number;

  constructor(options: DiskCacheOptions = {}) {
    this.dir = options.dir ?? DEFAULT_CACHE_DIR;
    this.ttlMs = options.ttlMs ?? resolveDefaultCacheTtlMs();
    this.nowFn = options.nowFn ?? Date.now;
  }

  private filePathFor(namespace: string, key: string): string {
    const safeNs = namespace.replace(/[^a-zA-Z0-9_-]/g, "_");
    const hash = crypto.createHash("sha256").update(key).digest("hex");
    return path.join(this.dir, safeNs, `${hash}.json`);
  }

  get<T>(namespace: string, key: string): T | undefined {
    if (this.ttlMs <= 0) return undefined;
    const filePath = this.filePathFor(namespace, key);
    if (!fs.existsSync(filePath)) {
      return undefined;
    }

    try {
      const raw = fs.readFileSync(filePath, "utf8");
      const envelope = JSON.parse(raw) as CacheEnvelope<T>;
      if (typeof envelope.expiresAt !== "number" || this.nowFn() >= envelope.expiresAt) {
        fs.unlinkSync(filePath);
        return undefined;
      }
      return envelope.value;
    } catch {
      return undefined;
    }
  }

  set<T>(namespace: string, key: string, value: T, ttlMsOverride?: number): void {
    const ttl = ttlMsOverride ?? this.ttlMs;
    if (ttl <= 0) return;

    const filePath = this.filePathFor(namespace, key);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const now = this.nowFn();
    const envelope: CacheEnvelope<T> = {
      key,
      createdAt: now,
      expiresAt: now + ttl,
      value,
    };
    fs.writeFileSync(filePath, JSON.stringify(envelope), "utf8");
  }
}
