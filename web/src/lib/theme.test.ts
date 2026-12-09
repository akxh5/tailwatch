import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { persistTheme, readStoredTheme, resolveInitialTheme } from "./theme";

describe("theme helpers", () => {
  it("handles missing browser storage safely with try/catch", () => {
    assert.equal(readStoredTheme(), null);
    assert.equal(resolveInitialTheme(), "dark");
    assert.doesNotThrow(() => persistTheme("light"));
  });
});
