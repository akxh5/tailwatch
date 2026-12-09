import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeWilson95Interval } from "./stats";

describe("computeWilson95Interval", () => {
  it("computes exact Wilson 95% confidence interval from failed and n", () => {
    const ci = computeWilson95Interval(151, 160);
    assert.ok(ci !== null);
    assert.equal(Math.round(ci.percent), 94);
    assert.ok(ci.lowerPercent > 89 && ci.lowerPercent < 91);
    assert.ok(ci.upperPercent > 96.5 && ci.upperPercent < 98);
  });

  it("handles 0% and 100% boundary counts cleanly without NaN or out-of-bounds", () => {
    const zero = computeWilson95Interval(0, 10);
    assert.ok(zero !== null);
    assert.equal(zero.percent, 0);
    assert.equal(zero.lowerPercent, 0);
    assert.ok(zero.upperPercent > 20 && zero.upperPercent < 35);

    const all = computeWilson95Interval(10, 10);
    assert.ok(all !== null);
    assert.equal(all.percent, 100);
    assert.equal(all.upperPercent, 100);
    assert.ok(all.lowerPercent > 65 && all.lowerPercent < 80);
  });

  it("returns null on invalid or zero sample sizes", () => {
    assert.equal(computeWilson95Interval(0, 0), null);
    assert.equal(computeWilson95Interval(5, 3), null);
    assert.equal(computeWilson95Interval(-1, 10), null);
  });
});
