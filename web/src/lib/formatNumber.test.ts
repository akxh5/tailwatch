import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatNumber } from "./formatNumber.ts";

describe("formatNumber (Number Formatting Spec v1.0)", () => {
  it("handles null, NaN, Infinity, zero, and signed zero cleanly", () => {
    assert.equal(formatNumber(null, { type: "fiat_value" }).display, "--");
    assert.equal(formatNumber(NaN, { type: "percent" }).display, "--");
    assert.equal(formatNumber(Infinity, { type: "ratio" }).display, "--");
    assert.equal(formatNumber(-0, { type: "fiat_value" }).display, "$0.00");
    assert.equal(formatNumber(0, { type: "percent" }).display, "0.00%");
    assert.equal(formatNumber(0, { type: "ratio" }).display, "0x");
  });

  it("formats fiat values without scientific notation and respects compact vs detailed", () => {
    assert.equal(formatNumber(0.004, { type: "fiat_value", context: "compact" }).display, "<$0.01");
    assert.equal(formatNumber(1234.5, { type: "fiat_value", context: "compact" }).display, "$1.2K");
    assert.equal(formatNumber(1234.5, { type: "fiat_value", context: "detailed" }).display, "$1,234.50");
    assert.equal(formatNumber(1.52e12, { type: "fiat_value", context: "compact" }).display, "$1.5T");
    assert.equal(formatNumber(1.52e12, { type: "fiat_value", context: "detailed" }).display, "$1,520,000,000,000.00");
  });

  it("formats token_price with zero-subscript and ariaLabel", () => {
    const bonkCompact = formatNumber(0.00005835, { type: "token_price", context: "compact" });
    assert.equal(bonkCompact.display, "$0.0\u208458");
    assert.equal(bonkCompact.isSubscript, true);
    assert.equal(bonkCompact.ariaLabel, "$0.000058");
    assert.equal(bonkCompact.raw, "0.00005835");

    const bonkDetailed = formatNumber(0.00005835, { type: "token_price", context: "detailed" });
    assert.equal(bonkDetailed.display, "$0.0\u20845835");
    assert.equal(bonkDetailed.ariaLabel, "$0.00005835");
  });

  it("formats percent and ratio according to spec rules", () => {
    assert.equal(formatNumber(0.004, { type: "percent" }).display, "<0.01%");
    assert.equal(formatNumber(12.345, { type: "percent" }).display, "12.35%");
    assert.equal(formatNumber(123.456, { type: "percent" }).display, "123.5%");
    assert.equal(formatNumber(10250.4, { type: "percent", context: "compact" }).display, "10,250%");
    assert.equal(formatNumber(2.567, { type: "ratio" }).display, "2.57x");
    assert.equal(formatNumber(0.004, { type: "ratio" }).display, "<0.01x");
  });
});
