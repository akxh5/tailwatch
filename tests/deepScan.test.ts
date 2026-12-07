import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  DEFAULT_DEEP_CLONE_TIMEOUT_MS,
  DEFAULT_MAX_REPO_BYTES,
  extractTransferHookProgramId,
  lookupOtterSecVerification,
  parseRepoUrlAndCommit,
  resolveDeepCloneTimeoutMs,
  resolveEnableDeep,
  resolveMaxRepoBytes,
  runDeepScan,
  sanitizeDeepText,
} from "../src/deepScan.js";
import { scoreTokenAnalysis } from "../src/scorer.js";
import { SPL_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, type SolanaMintInfo } from "../src/solanaRpc.js";
import type { TokenAnalysisOutput } from "../src/types.js";

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeMint(overrides: Partial<SolanaMintInfo> = {}): SolanaMintInfo {
  return {
    mintAddress: "HookMint11111111111111111111111111111111111",
    program: "token-2022",
    programId: TOKEN_2022_PROGRAM_ID,
    mintAuthority: null,
    freezeAuthority: null,
    decimals: 6,
    supply: "1000000",
    isInitialized: true,
    extensions: [],
    ...overrides,
  };
}

function makeTokenAnalysis(overrides: Partial<TokenAnalysisOutput> = {}): TokenAnalysisOutput {
  return {
    tokenAddress: "HookMint11111111111111111111111111111111111",
    symbol: "HOOK",
    name: "Hook Token",
    priceUsd: 1.0,
    fdvUsd: 2_000_000,
    totalLiquidityUsd: 600_000,
    volume24hUsd: 300_000,
    numberOfPools: 5,
    poolsTruncated: false,
    oldestPoolCreatedAt: "2026-10-01T00:00:00.000Z",
    tokenAgeDays: 66,
    topPool: { address: "Pool1", name: "HOOK / USDC", liquidityUsd: 200_000 },
    topPoolLiquidityShare: 0.333333,
    topPoolLiquiditySharePercent: 33.33,
    largestSingleDayPriceMove7d: null,
    largestIntradayRange7d: {
      date: "2026-12-05",
      timestamp: 1796428800,
      rangeRatio: 0.05,
      rangePercent: 5,
      high: 1.05,
      low: 1.0,
    },
    dailyCandleCount7d: 7,
    shortHorizon: {
      priceChangeM5Pct: 0.1,
      priceChangeH1Pct: 0.5,
      volumeH1Usd: 5_000,
      txnsM5: { buys: 2, sells: 2, buyers: 2, sellers: 2, uniqueTraders: 4 },
      txnsH1: { buys: 20, sells: 18, buyers: 15, sellers: 14, uniqueTraders: 25 },
    },
    ...overrides,
  };
}

describe("deepScan helpers", () => {
  it("extracts transferHook programId only when non-null string", () => {
    assert.equal(extractTransferHookProgramId(makeMint()), null);
    assert.equal(
      extractTransferHookProgramId(
        makeMint({ extensions: [{ extension: "transferHook", state: { programId: null } }] })
      ),
      null
    );
    assert.equal(
      extractTransferHookProgramId(
        makeMint({
          extensions: [{ extension: "transferHook", state: { programId: "HookProg111" } }],
        })
      ),
      "HookProg111"
    );
  });

  it("parses OtterSec repo_url and commit formats safely", () => {
    assert.deepEqual(
      parseRepoUrlAndCommit("https://github.com/org/repo/commit/abc1234", "None"),
      { repoUrl: "https://github.com/org/repo", commit: "abc1234" }
    );
    assert.deepEqual(
      parseRepoUrlAndCommit("https://github.com/org/repo", "deadbeef"),
      { repoUrl: "https://github.com/org/repo", commit: "deadbeef" }
    );
    assert.deepEqual(
      parseRepoUrlAndCommit("ssh://git@github.com/org/repo", "abc"),
      { repoUrl: null, commit: "abc" }
    );
  });

  it("sanitizes temp paths and secret env vars", () => {
    const prevKey = process.env.COINGECKO_API_KEY;
    process.env.COINGECKO_API_KEY = "CG-secret-test-value-999";
    try {
      const cleaned = sanitizeDeepText(
        "Error in /var/folders/xx/tailwatch-deep-123/repo/src/lib.rs with CG-secret-test-value-999",
        ["/var/folders/xx/tailwatch-deep-123/repo"]
      );
      assert.ok(!cleaned.includes("/var/folders/"));
      assert.ok(!cleaned.includes("CG-secret-test-value-999"));
      assert.ok(cleaned.includes("[REDACTED]"));
    } finally {
      if (prevKey === undefined) delete process.env.COINGECKO_API_KEY;
      else process.env.COINGECKO_API_KEY = prevKey;
    }
  });
});

describe("runDeepScan & score integration", () => {
  it("reports 'no custom program to scan' when transferHook has no programId", async () => {
    const mint = makeMint({
      program: "spl-token",
      programId: SPL_TOKEN_PROGRAM_ID,
      extensions: [],
    });
    const res = await runDeepScan(mint.mintAddress, { mint });
    assert.equal(res.status, "no_custom_program");
    assert.equal(res.message, "no custom program to scan");
    assert.equal(res.programId, null);
    assert.deepEqual(res.controlFlags, []);
  });

  it("flags unverified transferHook programs via OtterSec API", async () => {
    const mint = makeMint({
      extensions: [{ extension: "transferHook", state: { programId: "UnverifiedHook111" } }],
    });

    const verification = await lookupOtterSecVerification("UnverifiedHook111", {
      fetchFn: async () =>
        makeJsonResponse(200, {
          is_verified: false,
          message: "On chain program not verified",
          repo_url: "",
          commit: "",
        }),
    });
    assert.equal(verification.isVerified, false);

    const deep = await runDeepScan(mint.mintAddress, {
      mint,
      otterSecFetchFn: async () =>
        makeJsonResponse(200, {
          is_verified: false,
          message: "On chain program not verified",
          repo_url: "",
          commit: "",
        }),
    });

    assert.equal(deep.status, "unverified");
    assert.deepEqual(deep.controlFlags, ["transfer hook unverified"]);

    const scored = scoreTokenAnalysis(makeTokenAnalysis(), { mint, deepScan: deep });
    assert.ok(scored.controlFlags.includes("transfer hook unverified"));
    assert.equal(scored.deepScan?.status, "unverified");
    assert.ok(scored.controlsBump >= 22);
  });

  it("clones verified repo into temp dir, runs @solana-epic/cli, strips temp paths, and adds findings to score", async () => {
    const prevKey = process.env.COINGECKO_API_KEY;
    process.env.COINGECKO_API_KEY = "CG-secret-never-leak-123";
    let capturedRepoDir = "";

    try {
      const mint = makeMint({
        extensions: [{ extension: "transferHook", state: { programId: "VerifiedHook111" } }],
      });

      const deep = await runDeepScan(mint.mintAddress, {
        mint,
        otterSecFetchFn: async () =>
          makeJsonResponse(200, {
            is_verified: true,
            message: "On chain program verified",
            on_chain_hash: "aaaa",
            executable_hash: "aaaa",
            repo_url: "https://github.com/example/hook-program",
            commit: "1234567890abcdef",
          }),
        cloneFn: (_repoUrl, _commit, destDir) => {
          capturedRepoDir = destDir;
          const progDir = path.join(destDir, "programs", "hook", "src");
          fs.mkdirSync(progDir, { recursive: true });
          fs.writeFileSync(
            path.join(destDir, "Anchor.toml"),
            '[programs.localnet]\nhook = "11111111111111111111111111111111"\n'
          );
          fs.writeFileSync(
            path.join(destDir, "programs", "hook", "Cargo.toml"),
            '[package]\nname = "hook"\n[dependencies]\nanchor-lang = "0.30.1"\n'
          );
          fs.writeFileSync(
            path.join(progDir, "lib.rs"),
            `use anchor_lang::prelude::*;
#[program]
pub mod hook {
    use super::*;
    pub fn execute(ctx: Context<Execute>) -> Result<()> {
        let authority = &ctx.accounts.authority;
        let state = &mut ctx.accounts.state;
        state.owner = authority.key();
        Ok(())
    }
}
#[derive(Accounts)]
pub struct Execute<'info> {
    pub authority: AccountInfo<'info>,
    #[account(mut)]
    pub state: Account<'info, HookState>,
}
#[account]
pub struct HookState {
    pub owner: Pubkey,
}
`
          );
        },
      });

      // Temp clone directory must be cleaned up
      assert.ok(capturedRepoDir.length > 0);
      assert.equal(fs.existsSync(capturedRepoDir), false);

      assert.equal(deep.status, "verified_scanned");
      assert.equal(deep.verification?.repoUrl, "https://github.com/example/hook-program");
      assert.equal(deep.verification?.commit, "1234567890abcdef");
      assert.deepEqual(deep.anchorPrograms, ["programs/hook"]);
      assert.ok(deep.findings.length >= 1);
      assert.equal(deep.findings[0].severity, "CRITICAL");
      assert.equal(deep.findings[0].location.file, "programs/hook/src/lib.rs");
      assert.ok(deep.findings[0].witnessPaths.length >= 1);
      assert.ok(deep.controlFlags.some((f) => f.startsWith("EPIC CRITICAL")));

      const serialized = JSON.stringify(deep);
      assert.ok(!serialized.includes(capturedRepoDir));
      assert.ok(!serialized.includes("/var/folders/"));
      assert.ok(!serialized.includes("/tmp/tailwatch-deep-"));
      assert.ok(!serialized.includes("CG-secret-never-leak-123"));

      const scored = scoreTokenAnalysis(makeTokenAnalysis(), { mint, deepScan: deep });
      assert.equal(scored.deepScan?.status, "verified_scanned");
      assert.ok(scored.controlFlags.some((f) => f.startsWith("EPIC CRITICAL")));
      assert.ok(scored.controlsBump >= 25);
    } finally {
      if (prevKey === undefined) delete process.env.COINGECKO_API_KEY;
      else process.env.COINGECKO_API_KEY = prevKey;
    }
  });

  it("handles verified non-Anchor programs gracefully and flags null commit as scanned default branch", async () => {
    const mint = makeMint({
      extensions: [{ extension: "transferHook", state: { programId: "NativeProg111" } }],
    });

    const deep = await runDeepScan(mint.mintAddress, {
      mint,
      otterSecFetchFn: async () =>
        makeJsonResponse(200, {
          is_verified: true,
          message: "On chain program verified",
          repo_url: "https://github.com/example/native-solana-prog",
          commit: "None",
        }),
      cloneFn: (_repoUrl, commit, destDir) => {
        assert.equal(commit, null);
        const srcDir = path.join(destDir, "program", "src");
        fs.mkdirSync(srcDir, { recursive: true });
        fs.writeFileSync(
          path.join(destDir, "program", "Cargo.toml"),
          '[package]\nname = "native-hook"\n[dependencies]\nsolana-program = "2.0.0"\n'
        );
        fs.writeFileSync(path.join(srcDir, "lib.rs"), "pub fn process() {}\n");
      },
    });

    assert.equal(deep.status, "verified_non_anchor");
    assert.equal(deep.programFramework, "non-anchor");
    assert.equal(deep.scannedDefaultBranch, true);
    assert.deepEqual(deep.nonAnchorPrograms, ["program"]);
    assert.deepEqual(deep.anchorPrograms, []);
    assert.deepEqual(deep.findings, []);
    assert.ok(deep.controlFlags.includes("scanned default branch, commit unknown"));
    assert.ok(deep.controlFlags.includes("non-Anchor program (EPIC scan skipped)"));
    assert.ok(deep.message.includes("scanned default branch, commit unknown"));
  });

  it("enforces ENABLE_DEEP production default false, 30s clone timeout default, 50 MB repo cap, and concurrency of 1", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevEnableDeep = process.env.ENABLE_DEEP;
    try {
      delete process.env.ENABLE_DEEP;
      process.env.NODE_ENV = "production";
      assert.equal(resolveEnableDeep(), false);
      process.env.ENABLE_DEEP = "true";
      assert.equal(resolveEnableDeep(), true);
      process.env.ENABLE_DEEP = "false";
      process.env.NODE_ENV = "development";
      assert.equal(resolveEnableDeep(), false);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevEnableDeep === undefined) delete process.env.ENABLE_DEEP;
      else process.env.ENABLE_DEEP = prevEnableDeep;
    }

    assert.equal(DEFAULT_DEEP_CLONE_TIMEOUT_MS, 30_000);
    assert.equal(resolveDeepCloneTimeoutMs(), 30_000);
    assert.equal(DEFAULT_MAX_REPO_BYTES, 50 * 1024 * 1024);
    assert.equal(resolveMaxRepoBytes(), 50 * 1024 * 1024);

    // 1. Repo size limit enforcement aborts before EPIC runs
    const mint = makeMint({
      extensions: [{ extension: "transferHook", state: { programId: "HugeRepo111" } }],
    });
    let epicInvoked = false;
    const bigResult = await runDeepScan(mint.mintAddress, {
      mint,
      maxRepoBytes: 512,
      otterSecFetchFn: async () =>
        makeJsonResponse(200, {
          is_verified: true,
          repo_url: "https://github.com/example/huge",
          commit: "abcdef1234567",
        }),
      cloneFn: (_repoUrl, _commit, destDir, timeoutMs) => {
        assert.equal(timeoutMs, 30_000);
        fs.mkdirSync(destDir, { recursive: true });
        fs.writeFileSync(path.join(destDir, "blob.bin"), Buffer.alloc(1024, 1));
      },
      epicRunner: () => {
        epicInvoked = true;
        return "[]";
      },
    });
    assert.equal(epicInvoked, false);
    assert.equal(bigResult.status, "scan_error");
    assert.ok(bigResult.message.includes("exceeds max allowed size"));

    // 2. Process-wide concurrency=1 serialization
    let active = 0;
    let maxObserved = 0;
    const makeDelayScan = (id: string) =>
      runDeepScan(mint.mintAddress, {
        mint,
        otterSecFetchFn: async () => {
          active++;
          maxObserved = Math.max(maxObserved, active);
          await new Promise((r) => setTimeout(r, 30));
          active--;
          return makeJsonResponse(200, {
            is_verified: false,
            message: `unverified-${id}`,
          });
        },
      });

    const [r1, r2, r3] = await Promise.all([
      makeDelayScan("1"),
      makeDelayScan("2"),
      makeDelayScan("3"),
    ]);
    assert.equal(maxObserved, 1);
    assert.equal(r1.status, "unverified");
    assert.equal(r2.status, "unverified");
    assert.equal(r3.status, "unverified");
  });
});
