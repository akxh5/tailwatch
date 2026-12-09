import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  ApiClientError,
  COLD_START_RETRY_WINDOW_MS,
  fetchHealth,
  fetchTokenScore,
  resetApiWakeStateForTests,
} from "./api";

describe("API cold-start waking banner & 90s retry", () => {
  beforeEach(() => {
    resetApiWakeStateForTests();
  });

  it("shows waking notice when first request is slow and suppresses it after server wakes", async () => {
    const wakingStates: boolean[] = [];

    const health = await fetchHealth({
      slowThresholdMs: 15,
      onWakingChange: (val) => wakingStates.push(val),
      fetchFn: async () => {
        await new Promise((r) => setTimeout(r, 40));
        return new Response(JSON.stringify({ status: "ok", timestamp: "2026-12-09T00:00:00Z" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    assert.equal(health.status, "ok");
    assert.deepEqual(wakingStates, [true, false]);

    // Subsequent slow request once server has woken should NOT show waking notice
    const warmWakingStates: boolean[] = [];
    await fetchHealth({
      slowThresholdMs: 10,
      onWakingChange: (val) => warmWakingStates.push(val),
      fetchFn: async () => {
        await new Promise((r) => setTimeout(r, 25));
        return new Response(JSON.stringify({ status: "ok", timestamp: "2026-12-09T00:00:01Z" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    assert.deepEqual(warmWakingStates, []);
  });

  it("retries cold-start 502/network failures until server responds within 90s window", async () => {
    let fakeNow = 0;
    let attempts = 0;
    const wakingStates: boolean[] = [];

    const health = await fetchHealth({
      nowFn: () => fakeNow,
      sleepFn: async (ms) => {
        fakeNow += ms;
      },
      retryDelayMs: 5_000,
      slowThresholdMs: 60_000,
      onWakingChange: (val) => wakingStates.push(val),
      fetchFn: async () => {
        attempts++;
        if (attempts === 1) {
          return new Response("Bad Gateway", { status: 502 });
        }
        if (attempts === 2) {
          throw new TypeError("Failed to fetch");
        }
        return new Response(JSON.stringify({ status: "ok", timestamp: "2026-12-09T00:00:10Z" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });

    assert.equal(attempts, 3);
    assert.equal(fakeNow, 10_000);
    assert.equal(health.status, "ok");
    assert.deepEqual(wakingStates, [true, false]);
  });

  it("stops retrying after 90s window and throws before showing an error", async () => {
    let fakeNow = 0;
    let attempts = 0;
    const wakingStates: boolean[] = [];

    await assert.rejects(
      () =>
        fetchHealth({
          nowFn: () => fakeNow,
          sleepFn: async (ms) => {
            fakeNow += ms;
          },
          retryDelayMs: 30_000,
          slowThresholdMs: 60_000,
          maxRetryMs: COLD_START_RETRY_WINDOW_MS,
          onWakingChange: (val) => wakingStates.push(val),
          fetchFn: async () => {
            attempts++;
            return new Response("Service Unavailable", { status: 503 });
          },
        }),
      (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.match(err.message, /90 seconds/);
        return true;
      }
    );

    assert.equal(attempts, 3);
    assert.equal(fakeNow, 90_000);
    assert.deepEqual(wakingStates, [true, false]);
  });

  it("does not retry explicit Tailwatch application JSON errors (e.g. BUDGET_EXHAUSTED)", async () => {
    let attempts = 0;

    await assert.rejects(
      () =>
        fetchTokenScore("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", {
          sleepFn: async () => {},
          fetchFn: async () => {
            attempts++;
            return new Response(
              JSON.stringify({
                error: "BUDGET_EXHAUSTED",
                message: "Daily CoinGecko call budget reached.",
              }),
              {
                status: 503,
                headers: { "Content-Type": "application/json" },
              }
            );
          },
        }),
      (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.equal(err.code, "BUDGET_EXHAUSTED");
        return true;
      }
    );

    assert.equal(attempts, 1);
  });
});
