import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildTokenShareUrl, SHARE_CARD_HEIGHT, SHARE_CARD_WIDTH } from "./shareCard";

describe("shareCard helpers", () => {
  it("uses X 16:9 card dimensions (1200x675) and builds permalink with mint query param", () => {
    assert.equal(SHARE_CARD_WIDTH, 1200);
    assert.equal(SHARE_CARD_HEIGHT, 675);

    const url = buildTokenShareUrl(
      "  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v  ",
      "https://tailwatch-five.vercel.app/"
    );
    assert.equal(
      url,
      "https://tailwatch-five.vercel.app/?mint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v#scan"
    );
  });
});
