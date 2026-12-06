import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  getSolanaMintAccount,
  getSolanaTopHolders,
} from "../src/solanaRpc.js";

function makeRpcResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("getSolanaMintAccount", () => {
  it("parses an SPL Token mint with revoked authorities and no extensions", async () => {
    const mockFetch: typeof fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.method, "getAccountInfo");
      assert.equal(payload.params[1].encoding, "jsonParsed");
      return makeRpcResponse({
        jsonrpc: "2.0",
        id: 1,
        result: {
          value: {
            owner: SPL_TOKEN_PROGRAM_ID,
            data: {
              program: "spl-token",
              parsed: {
                type: "mint",
                info: {
                  decimals: 6,
                  freezeAuthority: null,
                  isInitialized: true,
                  mintAuthority: null,
                  supply: "6861485378160141",
                },
              },
            },
          },
        },
      });
    };

    const mint = await getSolanaMintAccount("JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", {
      rpcUrl: "https://rpc.example.com",
      fetchFn: mockFetch,
    });

    assert.equal(mint.program, "spl-token");
    assert.equal(mint.mintAuthority, null);
    assert.equal(mint.freezeAuthority, null);
    assert.equal(mint.decimals, 6);
    assert.deepEqual(mint.extensions, []);
  });

  it("parses a Token-2022 mint with authorities and extensions", async () => {
    const mockFetch: typeof fetch = async () =>
      makeRpcResponse({
        jsonrpc: "2.0",
        id: 1,
        result: {
          value: {
            owner: TOKEN_2022_PROGRAM_ID,
            data: {
              program: "spl-token-2022",
              parsed: {
                type: "mint",
                info: {
                  decimals: 6,
                  mintAuthority: "MintAuth1111111111111111111111111111111111",
                  freezeAuthority: "FreezeAuth11111111111111111111111111111111",
                  isInitialized: true,
                  supply: "1000000",
                  extensions: [
                    {
                      extension: "transferFeeConfig",
                      state: { newerTransferFee: { transferFeeBasisPoints: 100 } },
                    },
                    {
                      extension: "permanentDelegate",
                      state: { delegate: "Delegate11111111111111111111111111111111" },
                    },
                  ],
                },
              },
            },
          },
        },
      });

    const mint = await getSolanaMintAccount("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", {
      fetchFn: mockFetch,
    });

    assert.equal(mint.program, "token-2022");
    assert.equal(mint.mintAuthority, "MintAuth1111111111111111111111111111111111");
    assert.equal(mint.freezeAuthority, "FreezeAuth11111111111111111111111111111111");
    assert.equal(mint.extensions.length, 2);
    assert.equal(mint.extensions[0].extension, "transferFeeConfig");
    assert.equal(mint.extensions[1].extension, "permanentDelegate");
  });

  it("throws when mint account does not exist or RPC returns an error", async () => {
    await assert.rejects(
      () =>
        getSolanaMintAccount("MissingMint111111111111111111111111111111", {
          fetchFn: async () =>
            makeRpcResponse({ jsonrpc: "2.0", id: 1, result: { value: null } }),
        }),
      /not found/
    );

    await assert.rejects(
      () =>
        getSolanaMintAccount("BadMint", {
          fetchFn: async () =>
            makeRpcResponse({
              jsonrpc: "2.0",
              id: 1,
              error: { code: -32602, message: "Invalid param: not base58" },
            }),
        }),
      /Invalid param/
    );
  });
});

describe("getSolanaTopHolders", () => {
  it("excludes LP/curve program-owned and known pool accounts when computing concentration", async () => {
    const mockFetch: typeof fetch = async (_url, init) => {
      const payload = JSON.parse(String(init?.body));
      if (payload.method === "getTokenLargestAccounts") {
        return makeRpcResponse({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: [
              // Bonding curve / LP vault (50% of supply) -> should be excluded!
              { address: "VaultAcct1", amount: "500000", decimals: 6, uiAmount: 0.5 },
              // Known CoinGecko pool address (20% of supply) -> should be excluded!
              { address: "KnownPoolAcct", amount: "200000", decimals: 6, uiAmount: 0.2 },
              // Real whale wallet (10% of supply)
              { address: "WhaleAcct1", amount: "100000", decimals: 6, uiAmount: 0.1 },
              // Smaller user wallet (5% of supply)
              { address: "UserAcct2", amount: "50000", decimals: 6, uiAmount: 0.05 },
            ],
          },
        });
      }
      if (payload.method === "getMultipleAccounts") {
        const encoding = payload.params[1].encoding;
        if (encoding === "jsonParsed") {
          return makeRpcResponse({
            jsonrpc: "2.0",
            id: 1,
            result: {
              value: [
                { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { info: { owner: "CurveAuthorityPDA" } } } },
                { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { info: { owner: "KnownPoolOwner" } } } },
                { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { info: { owner: "UserWallet1" } } } },
                { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { info: { owner: "UserWallet2" } } } },
              ],
            },
          });
        }
        // base64 owner check
        return makeRpcResponse({
          jsonrpc: "2.0",
          id: 1,
          result: {
            value: [
              // Program-owned PDA (Pump.fun program)
              { owner: "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", data: ["", "base64"] },
              { owner: SYSTEM_PROGRAM_ID, data: ["", "base64"] },
              { owner: SYSTEM_PROGRAM_ID, data: ["", "base64"] },
              { owner: SYSTEM_PROGRAM_ID, data: ["", "base64"] },
            ],
          },
        });
      }
      throw new Error(`Unexpected RPC method: ${payload.method}`);
    };

    const holders = await getSolanaTopHolders("MINT_ADDR", {
      totalSupplyRaw: "1000000",
      knownPoolAddresses: ["KnownPoolAcct"],
      fetchFn: mockFetch,
    });

    assert.equal(holders.excludedLpOrCurveAccounts, 2);
    assert.equal(holders.analyzedNonLpAccounts, 2);
    assert.equal(holders.top1Share, 0.1);
    assert.equal(holders.top1SharePercent, 10);
    assert.equal(holders.top10Share, 0.15);
    assert.equal(holders.top10SharePercent, 15);
    assert.equal(holders.holders[0].account, "WhaleAcct1");
  });
});
