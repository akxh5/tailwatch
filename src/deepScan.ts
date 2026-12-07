import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { DiskCache } from "./cache.js";
import { getSolanaMintAccount, type SolanaMintInfo } from "./solanaRpc.js";

export const DEFAULT_OTTERSEC_API_URL = "https://verify.osec.io";
export const DEFAULT_DEEP_CLONE_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_REPO_BYTES = 50 * 1024 * 1024; // 50 MB

export function resolveEnableDeep(override?: boolean): boolean {
  if (override !== undefined) return override;
  const raw = process.env.ENABLE_DEEP ?? process.env.TAILWATCH_ENABLE_DEEP;
  if (raw !== undefined && raw.trim() !== "") {
    const norm = raw.trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(norm)) return true;
    if (["0", "false", "no", "off"].includes(norm)) return false;
  }
  return process.env.NODE_ENV !== "production";
}

export function resolveDeepCloneTimeoutMs(override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return Math.round(override);
  }
  const raw = process.env.DEEP_CLONE_TIMEOUT_MS;
  if (raw !== undefined && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed);
  }
  return DEFAULT_DEEP_CLONE_TIMEOUT_MS;
}

export function resolveMaxRepoBytes(override?: number): number {
  if (override !== undefined && Number.isFinite(override) && override > 0) {
    return Math.round(override);
  }
  const rawMb = process.env.DEEP_MAX_REPO_MB;
  if (rawMb !== undefined && rawMb.trim() !== "") {
    const mb = Number(rawMb);
    if (Number.isFinite(mb) && mb > 0) return Math.round(mb * 1024 * 1024);
  }
  return DEFAULT_MAX_REPO_BYTES;
}

/**
 * Computes recursive disk size in bytes for `dir` (ignoring symlinks to avoid loops).
 */
export function computeDirectorySizeBytes(dir: string): number {
  let total = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += computeDirectorySizeBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.lstatSync(full).size;
      } catch {
        // ignore vanished file
      }
    }
  }
  return total;
}

// Global FIFO mutex enforcing deep-scan concurrency of 1 across callers.
let deepScanLockTail: Promise<void> = Promise.resolve();
async function withDeepScanConcurrencyOne<T>(fn: () => Promise<T>): Promise<T> {
  const prev = deepScanLockTail;
  let release!: () => void;
  deepScanLockTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

export interface OtterSecVerificationInfo {
  programId: string;
  isVerified: boolean;
  message: string;
  repoUrl: string | null;
  rawRepoUrl: string | null;
  commit: string | null;
  onChainHash: string | null;
  executableHash: string | null;
  lastVerifiedAt: string | null;
}

export interface EpicFindingLocation {
  file: string;
  line: number;
  column: number;
}

export interface EpicFinding {
  ruleId: string;
  ruleName: string | null;
  severity: string;
  message: string;
  location: EpicFindingLocation;
  witnessPaths: string[][];
}

export type DeepScanStatus =
  | "no_custom_program"
  | "unverified"
  | "verified_scanned"
  | "verified_non_anchor"
  | "verified_no_anchor_source"
  | "scan_error";

export interface DeepScanResult {
  mintAddress: string;
  status: DeepScanStatus;
  message: string;
  programId: string | null;
  programFramework?: "anchor" | "non-anchor" | null;
  scannedDefaultBranch?: boolean;
  verification: OtterSecVerificationInfo | null;
  anchorPrograms: string[];
  nonAnchorPrograms?: string[];
  findings: EpicFinding[];
  findingsBySeverity: Record<string, number>;
  controlFlags: string[];
}

interface RawOtterSecResponse {
  is_verified?: boolean;
  message?: string;
  on_chain_hash?: string;
  executable_hash?: string;
  last_verified_at?: string | null;
  repo_url?: string;
  commit?: string | null;
}

interface RawEpicFinding {
  rule_id?: string;
  rule_name?: string;
  severity?: string;
  message?: string;
  location?: {
    file?: string;
    line?: number;
    column?: number;
    node_id?: number | null;
    statement_index?: number | null;
  };
  witness?: unknown;
  witness_path?: unknown;
  witness_paths?: unknown;
  witnessPaths?: unknown;
  trace?: unknown;
  codeFlows?: unknown;
}

/**
 * Extracts the Transfer Hook program ID from a SolanaMintInfo if configured.
 */
export function extractTransferHookProgramId(mint: SolanaMintInfo): string | null {
  const hookExt = mint.extensions.find((ext) => ext.extension === "transferHook");
  if (!hookExt || !hookExt.state) {
    return null;
  }
  const programId = hookExt.state.programId;
  if (typeof programId === "string" && programId.trim().length > 0) {
    return programId.trim();
  }
  return null;
}

/**
 * Parses an OtterSec `repo_url` and `commit` into a cloneable HTTPS repo URL and optional commit SHA.
 */
export function parseRepoUrlAndCommit(
  rawRepoUrl: string | undefined | null,
  rawCommit: string | undefined | null
): { repoUrl: string | null; commit: string | null } {
  const cleanCommit =
    rawCommit &&
    rawCommit.trim() !== "" &&
    rawCommit.trim().toLowerCase() !== "none" &&
    rawCommit.trim().toLowerCase() !== "null"
      ? rawCommit.trim()
      : null;

  if (!rawRepoUrl || !rawRepoUrl.trim()) {
    return { repoUrl: null, commit: cleanCommit };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawRepoUrl.trim());
  } catch {
    return { repoUrl: null, commit: cleanCommit };
  }

  if (parsed.protocol !== "https:") {
    return { repoUrl: null, commit: cleanCommit };
  }

  // Handle URLs like https://github.com/org/repo/commit/<sha> or /tree/<sha>
  const parts = parsed.pathname.split("/").filter(Boolean);
  let extractedCommit = cleanCommit;
  if (parts.length >= 4 && (parts[2] === "commit" || parts[2] === "tree")) {
    if (!extractedCommit) {
      extractedCommit = parts[3];
    }
    parsed.pathname = `/${parts[0]}/${parts[1]}`;
  }

  parsed.search = "";
  parsed.hash = "";
  return {
    repoUrl: parsed.toString().replace(/\/+$/, ""),
    commit: extractedCommit,
  };
}

/**
 * Looks up a Solana program ID in OtterSec's verification API (`GET /status/{program_id}`).
 */
export async function lookupOtterSecVerification(
  programId: string,
  options: {
    apiUrl?: string;
    fetchFn?: typeof fetch;
    cache?: DiskCache | null;
    bypassCache?: boolean;
  } = {}
): Promise<OtterSecVerificationInfo> {
  const baseUrl = (options.apiUrl ?? DEFAULT_OTTERSEC_API_URL).replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? fetch;
  const cache =
    options.cache !== undefined
      ? options.cache
      : options.fetchFn
        ? null
        : new DiskCache();

  const url = `${baseUrl}/status/${encodeURIComponent(programId)}`;
  if (cache && !options.bypassCache) {
    const cached = cache.get<OtterSecVerificationInfo>("ottersec", url);
    if (cached !== undefined) {
      return cached;
    }
  }

  const response = await fetchFn(url, {
    method: "GET",
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    if (response.status === 404) {
      const unverified: OtterSecVerificationInfo = {
        programId,
        isVerified: false,
        message: "Program not found in OtterSec verification registry",
        repoUrl: null,
        rawRepoUrl: null,
        commit: null,
        onChainHash: null,
        executableHash: null,
        lastVerifiedAt: null,
      };
      if (cache) cache.set("ottersec", url, unverified);
      return unverified;
    }
    const body = await response.text().catch(() => "");
    throw new Error(
      `OtterSec verification API HTTP ${response.status}: ${body || response.statusText}`
    );
  }

  const raw = (await response.json()) as RawOtterSecResponse;
  const { repoUrl, commit } = parseRepoUrlAndCommit(raw.repo_url, raw.commit);

  const info: OtterSecVerificationInfo = {
    programId,
    isVerified: Boolean(raw.is_verified),
    message: raw.message ?? (raw.is_verified ? "Verified" : "Not verified"),
    repoUrl,
    rawRepoUrl: raw.repo_url ? raw.repo_url.trim() : null,
    commit,
    onChainHash: raw.on_chain_hash || null,
    executableHash: raw.executable_hash || null,
    lastVerifiedAt: raw.last_verified_at ?? null,
  };

  if (cache) {
    cache.set("ottersec", url, info);
  }

  return info;
}

/**
 * Strips temp directory paths and any known secret strings from text before emitting output.
 */
export function sanitizeDeepText(
  text: string,
  tempRoots: string[] = []
): string {
  let cleaned = text;
  const secrets = [
    process.env.COINGECKO_API_KEY,
    process.env.SOLANA_RPC_URL,
  ].filter((s): s is string => Boolean(s && s.trim().length >= 8));

  for (const secret of secrets) {
    cleaned = cleaned.split(secret).join("[REDACTED]");
  }

  const expandedRoots = new Set<string>();
  for (const root of tempRoots) {
    if (!root) continue;
    expandedRoots.add(root);
    try {
      expandedRoots.add(fs.realpathSync(root));
    } catch {
      // ignore if already removed
    }
  }
  const sysTmp = os.tmpdir();
  if (sysTmp) {
    expandedRoots.add(sysTmp);
    try {
      expandedRoots.add(fs.realpathSync(sysTmp));
    } catch {
      // ignore
    }
  }

  // Sort longest-first so full repoDir paths are stripped before os.tmpdir()
  const sortedRoots = [...expandedRoots].sort((a, b) => b.length - a.length);
  for (const root of sortedRoots) {
    const withSlash = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
    cleaned = cleaned.split(withSlash).join("");
    cleaned = cleaned.split(root).join("<temp>");
  }

  // Strip any stray macOS/Unix temp folder paths if present
  cleaned = cleaned
    .replace(/\/(?:private\/)?var\/folders\/[^\s:'"]+/g, "<temp>")
    .replace(/\/(?:private\/)?tmp\/tailwatch-deep-[^\s:'"]+/g, "<temp>");

  return cleaned;
}

function sanitizeRelativeFile(filePath: string, repoRoot: string): string {
  if (!filePath) return "unknown";
  const candidate = path.isAbsolute(filePath) ? filePath : path.resolve(repoRoot, filePath);

  for (const root of [repoRoot]) {
    let realRoot = root;
    let realCandidate = candidate;
    try {
      realRoot = fs.realpathSync(root);
    } catch {
      // keep original
    }
    try {
      realCandidate = fs.realpathSync(candidate);
    } catch {
      // keep original
    }

    const rel = path.relative(realRoot, realCandidate);
    if (rel === "") {
      return ".";
    }
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join("/");
    }
  }

  return sanitizeDeepText(path.basename(filePath), [repoRoot]);
}

/**
 * Finds Anchor program directories inside a cloned repository without building or running scripts.
 */
export function findAnchorProgramDirs(repoDir: string): string[] {
  const found = new Set<string>();
  const skip = new Set([".git", "node_modules", "target", "dist"]);

  const hasAnchorProgramSource = (dir: string): boolean => {
    const cargoPath = path.join(dir, "Cargo.toml");
    if (!fs.existsSync(cargoPath)) return false;
    try {
      const cargo = fs.readFileSync(cargoPath, "utf8");
      if (cargo.includes("anchor-lang") || cargo.includes("anchor_lang")) {
        return true;
      }
    } catch {
      return false;
    }
    const libRs = path.join(dir, "src", "lib.rs");
    if (fs.existsSync(libRs)) {
      try {
        const src = fs.readFileSync(libRs, "utf8");
        return src.includes("#[program]") || src.includes("anchor_lang");
      } catch {
        return false;
      }
    }
    return false;
  };

  const walk = (dir: string, depth: number) => {
    if (depth > 5) return;
    if (hasAnchorProgramSource(dir)) {
      found.add(dir);
      return;
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() || skip.has(entry.name)) continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  };

  walk(repoDir, 0);

  if (found.size === 0 && fs.existsSync(path.join(repoDir, "Anchor.toml"))) {
    found.add(repoDir);
  }

  return [...found].sort();
}

/**
 * Finds non-Anchor Rust/Solana program Cargo directories inside a cloned repository.
 */
export function findNonAnchorProgramDirs(repoDir: string): string[] {
  const found = new Set<string>();
  const skip = new Set([".git", "node_modules", "target", "dist"]);

  const isNonAnchorRustProgram = (dir: string): boolean => {
    const cargoPath = path.join(dir, "Cargo.toml");
    if (!fs.existsSync(cargoPath)) return false;
    try {
      const cargo = fs.readFileSync(cargoPath, "utf8");
      if (cargo.includes("anchor-lang") || cargo.includes("anchor_lang")) {
        return false;
      }
      if (
        cargo.includes("solana-program") ||
        cargo.includes("pinocchio") ||
        cargo.includes("spl-token") ||
        cargo.includes("solana_program")
      ) {
        return true;
      }
    } catch {
      return false;
    }
    return fs.existsSync(path.join(dir, "src", "lib.rs"));
  };

  const walk = (dir: string, depth: number) => {
    if (depth > 5) return;
    if (isNonAnchorRustProgram(dir)) {
      found.add(dir);
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || skip.has(entry.name)) continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  };

  walk(repoDir, 0);
  return [...found].sort();
}

function normalizeSeverity(raw: string | undefined): string {
  const upper = (raw ?? "UNKNOWN").trim().toUpperCase();
  if (upper === "WARN") return "WARNING";
  return upper;
}

function extractWitnessPaths(
  raw: RawEpicFinding,
  repoDir: string,
  relFile: string,
  line: number,
  sanitizedMessage: string
): string[][] {
  const candidates = raw.witness_paths ?? raw.witnessPaths ?? raw.witness_path ?? raw.witness ?? raw.trace;
  const paths: string[][] = [];

  if (Array.isArray(candidates)) {
    if (candidates.every((el) => typeof el === "string")) {
      if (candidates.length > 0) {
        paths.push(candidates.map((s) => sanitizeDeepText(s, [repoDir])));
      }
    } else {
      for (const item of candidates) {
        if (Array.isArray(item)) {
          paths.push(item.map((s) => sanitizeDeepText(String(s), [repoDir])));
        } else if (item && typeof item === "object") {
          const step = item as { file?: string; line?: number; message?: string; label?: string };
          const stepFile = step.file ? sanitizeRelativeFile(step.file, repoDir) : relFile;
          const stepLine = typeof step.line === "number" ? step.line : line;
          const stepNote = sanitizeDeepText(step.message ?? step.label ?? "", [repoDir]);
          paths.push([`${stepFile}:${stepLine}${stepNote ? ` (${stepNote})` : ""}`]);
        }
      }
    }
  } else if (typeof candidates === "string" && candidates.trim()) {
    paths.push([sanitizeDeepText(candidates.trim(), [repoDir])]);
  }

  if (paths.length === 0) {
    const nodeInfo =
      raw.location?.node_id !== undefined && raw.location?.node_id !== null
        ? ` [node ${raw.location.node_id}${raw.location.statement_index !== undefined && raw.location.statement_index !== null ? `, stmt ${raw.location.statement_index}` : ""}]`
        : "";
    paths.push([`${relFile}:${line}${nodeInfo} -> ${sanitizedMessage}`]);
  }

  return paths;
}

/**
 * Parses raw `@solana-epic/cli` JSON output into sanitized EpicFinding entries.
 */
export function parseEpicAuditOutput(
  stdout: string,
  repoDir: string
): EpicFinding[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  const rawList = JSON.parse(trimmed) as RawEpicFinding[];
  if (!Array.isArray(rawList)) return [];

  return rawList.map((raw) => {
    const relFile = sanitizeRelativeFile(raw.location?.file ?? "unknown", repoDir);
    const line = typeof raw.location?.line === "number" ? raw.location.line : 0;
    const column = typeof raw.location?.column === "number" ? raw.location.column : 0;
    const message = sanitizeDeepText(raw.message ?? "EPIC security rule triggered", [repoDir]);
    const witnessPaths = extractWitnessPaths(raw, repoDir, relFile, line, message);

    return {
      ruleId: raw.rule_id ?? "EPIC-UNKNOWN",
      ruleName: raw.rule_name ?? null,
      severity: normalizeSeverity(raw.severity),
      message,
      location: {
        file: relFile,
        line,
        column,
      },
      witnessPaths,
    };
  });
}

function resolveEpicCliScript(): string {
  const require = createRequire(import.meta.url);
  const pkgPath = require.resolve("@solana-epic/cli/package.json");
  return path.join(path.dirname(pkgPath), "dist", "index.js");
}

function cloneShallowNoScripts(
  repoUrl: string,
  commit: string | null,
  destDir: string,
  timeoutMs = DEFAULT_DEEP_CLONE_TIMEOUT_MS
): void {
  execFileSync(
    "git",
    [
      "clone",
      "--depth",
      "1",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "protocol.file.allow=never",
      repoUrl,
      destDir,
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: timeoutMs,
    }
  );

  if (commit && /^[0-9a-fA-F]{7,64}$/.test(commit)) {
    try {
      execFileSync(
        "git",
        [
          "-C",
          destDir,
          "-c",
          "core.hooksPath=/dev/null",
          "fetch",
          "--depth",
          "1",
          "origin",
          commit,
        ],
        { stdio: ["ignore", "pipe", "pipe"], timeout: timeoutMs }
      );
      execFileSync(
        "git",
        ["-C", destDir, "-c", "core.hooksPath=/dev/null", "checkout", "--detach", commit],
        { stdio: ["ignore", "pipe", "pipe"], timeout: Math.min(timeoutMs, 15_000) }
      );
    } catch {
      // Keep default shallow HEAD if historical commit is not reachable via shallow fetch
    }
  }
}

export function summarizeFindingsBySeverity(
  findings: EpicFinding[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const f of findings) {
    counts[f.severity] = (counts[f.severity] ?? 0) + 1;
  }
  return counts;
}

export function formatDeepControlFlags(result: {
  status: DeepScanStatus;
  scannedDefaultBranch?: boolean;
  findings: EpicFinding[];
}): string[] {
  const flags: string[] = [];
  if (result.status === "unverified") {
    flags.push("transfer hook unverified");
  }
  if (result.scannedDefaultBranch) {
    flags.push("scanned default branch, commit unknown");
  }
  if (result.status === "verified_non_anchor") {
    flags.push("non-Anchor program (EPIC scan skipped)");
  }

  const bySeverity = new Map<string, Set<string>>();
  for (const f of result.findings) {
    if (!bySeverity.has(f.severity)) {
      bySeverity.set(f.severity, new Set());
    }
    bySeverity.get(f.severity)!.add(f.ruleId);
  }

  const order = ["CRITICAL", "HIGH", "MAJOR", "MEDIUM", "WARNING", "LOW"];
  const severities = [...bySeverity.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  for (const sev of severities) {
    const count = result.findings.filter((f) => f.severity === sev).length;
    const rules = [...bySeverity.get(sev)!].join(", ");
    flags.push(`EPIC ${sev} (${count}): ${rules}`);
  }

  return flags;
}

export interface DeepScanOptions {
  mint?: SolanaMintInfo | null;
  rpcUrl?: string;
  otterSecApiUrl?: string;
  rpcFetchFn?: typeof fetch;
  otterSecFetchFn?: typeof fetch;
  cache?: DiskCache | null;
  bypassCache?: boolean;
  cloneTimeoutMs?: number;
  maxRepoBytes?: number;
  cloneFn?: (
    repoUrl: string,
    commit: string | null,
    destDir: string,
    timeoutMs?: number
  ) => void;
  epicRunner?: (programDir: string, repoDir: string) => string;
}

/**
 * Runs a deep transfer-hook inspection for a Solana mint address:
 * 1. Enforces process-wide concurrency of 1, clone timeout (30s default), and max repo size (50 MB default).
 * 2. Reads mint account for a Transfer Hook program ID.
 * 3. Checks OtterSec verification API (`verify.osec.io/status/{programId}`).
 * 4. If verified, shallow-clones into a temp dir (no builds/scripts/installs),
 *    verifies size <= maxRepoBytes, locates Anchor program source(s), and runs `@solana-epic/cli` audit.
 * 5. Strips all temp paths and secrets before returning.
 */
export async function runDeepScan(
  mintAddress: string,
  options: DeepScanOptions = {}
): Promise<DeepScanResult> {
  return await withDeepScanConcurrencyOne(() => runDeepScanInternal(mintAddress, options));
}

async function runDeepScanInternal(
  mintAddress: string,
  options: DeepScanOptions = {}
): Promise<DeepScanResult> {
  const cache =
    options.cache !== undefined
      ? options.cache
      : options.rpcFetchFn || options.otterSecFetchFn
        ? null
        : new DiskCache();

  const mint =
    options.mint ??
    (await getSolanaMintAccount(mintAddress, {
      rpcUrl: options.rpcUrl,
      fetchFn: options.rpcFetchFn,
      cache,
      bypassCache: options.bypassCache,
    }));

  const programId = extractTransferHookProgramId(mint);
  if (!programId) {
    return {
      mintAddress: mint.mintAddress,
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

  const verification = await lookupOtterSecVerification(programId, {
    apiUrl: options.otterSecApiUrl,
    fetchFn: options.otterSecFetchFn,
    cache,
    bypassCache: options.bypassCache,
  });

  if (!verification.isVerified || !verification.repoUrl) {
    const unverifiedResult: DeepScanResult = {
      mintAddress: mint.mintAddress,
      status: "unverified",
      message: verification.isVerified
        ? "Program marked verified but no repository URL was provided"
        : `Transfer hook program ${programId} is not verified in OtterSec registry`,
      programId,
      verification,
      anchorPrograms: [],
      findings: [],
      findingsBySeverity: {},
      controlFlags: [],
    };
    unverifiedResult.controlFlags = formatDeepControlFlags(unverifiedResult);
    return unverifiedResult;
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tailwatch-deep-"));
  const repoDir = path.join(tmpRoot, "repo");
  const cloneTimeoutMs = resolveDeepCloneTimeoutMs(options.cloneTimeoutMs);
  const maxRepoBytes = resolveMaxRepoBytes(options.maxRepoBytes);

  try {
    const cloneFn = options.cloneFn ?? cloneShallowNoScripts;
    cloneFn(verification.repoUrl, verification.commit, repoDir, cloneTimeoutMs);
    const repoSizeBytes = computeDirectorySizeBytes(repoDir);
    if (repoSizeBytes > maxRepoBytes) {
      const actualMb = (repoSizeBytes / (1024 * 1024)).toFixed(1);
      const limitMb = (maxRepoBytes / (1024 * 1024)).toFixed(0);
      throw new Error(
        `Repository size (${actualMb} MB) exceeds max allowed size (${limitMb} MB)`
      );
    }
    const scannedDefaultBranch = verification.commit === null;

    const anchorDirs = findAnchorProgramDirs(repoDir);
    const relativePrograms = anchorDirs.map((d) =>
      sanitizeRelativeFile(d, repoDir) || "."
    );

    if (anchorDirs.length === 0) {
      const nonAnchorDirs = findNonAnchorProgramDirs(repoDir);
      const relativeNonAnchor = nonAnchorDirs.map((d) =>
        sanitizeRelativeFile(d, repoDir) || "."
      );
      const isNonAnchor = relativeNonAnchor.length > 0;
      const status: DeepScanStatus = isNonAnchor
        ? "verified_non_anchor"
        : "verified_no_anchor_source";
      const commitSuffix = scannedDefaultBranch
        ? "; scanned default branch, commit unknown"
        : "";
      const nonAnchorResult: DeepScanResult = {
        mintAddress: mint.mintAddress,
        status,
        message: isNonAnchor
          ? `Verified non-Anchor Solana program (${relativeNonAnchor.length} crate(s)); EPIC Anchor scan skipped${commitSuffix}`
          : `Verified repository cloned, but no Anchor or Solana Rust program source was found${commitSuffix}`,
        programId,
        programFramework: isNonAnchor ? "non-anchor" : null,
        scannedDefaultBranch,
        verification,
        anchorPrograms: [],
        nonAnchorPrograms: relativeNonAnchor,
        findings: [],
        findingsBySeverity: {},
        controlFlags: [],
      };
      nonAnchorResult.controlFlags = formatDeepControlFlags(nonAnchorResult);
      return nonAnchorResult;
    }

    const epicScript = options.epicRunner ? null : resolveEpicCliScript();
    const runEpic =
      options.epicRunner ??
      ((programDir: string, cwdDir: string) =>
        execFileSync(
          process.execPath,
          [epicScript!, "audit", programDir, "--format", "json", "--no-banner"],
          {
            cwd: cwdDir,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
            timeout: 60_000,
          }
        ));

    const allFindings: EpicFinding[] = [];
    const seenKeys = new Set<string>();

    for (const dir of anchorDirs) {
      const stdout = runEpic(dir, repoDir);
      const parsed = parseEpicAuditOutput(stdout, repoDir);
      for (const f of parsed) {
        const dedupKey = `${f.ruleId}:${f.location.file}:${f.location.line}`;
        if (!seenKeys.has(dedupKey)) {
          seenKeys.add(dedupKey);
          allFindings.push(f);
        }
      }
    }

    const findingsBySeverity = summarizeFindingsBySeverity(allFindings);
    const commitSuffix = scannedDefaultBranch
      ? "; scanned default branch, commit unknown"
      : "";
    const scannedResult: DeepScanResult = {
      mintAddress: mint.mintAddress,
      status: "verified_scanned",
      message:
        allFindings.length > 0
          ? `Scanned ${anchorDirs.length} Anchor program(s); found ${allFindings.length} EPIC finding(s)${commitSuffix}`
          : `Scanned ${anchorDirs.length} Anchor program(s); no EPIC findings${commitSuffix}`,
      programId,
      programFramework: "anchor",
      scannedDefaultBranch,
      verification,
      anchorPrograms: relativePrograms,
      findings: allFindings,
      findingsBySeverity,
      controlFlags: [],
    };
    scannedResult.controlFlags = formatDeepControlFlags(scannedResult);
    return scannedResult;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    return {
      mintAddress: mint.mintAddress,
      status: "scan_error",
      message: `Deep scan failed: ${sanitizeDeepText(rawMsg, [tmpRoot, repoDir])}`,
      programId,
      verification,
      anchorPrograms: [],
      findings: [],
      findingsBySeverity: {},
      controlFlags: [],
    };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}
