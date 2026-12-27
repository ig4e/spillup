import assert from "node:assert/strict";
import test from "node:test";
import { FIRST_WAIT, SLOW_WAIT, patience } from "../src/lib/glass-patience.ts";

test("the first time gets a moment, once", () => {
  assert.equal(patience(undefined, false), FIRST_WAIT);
  assert.equal(patience(undefined, true), SLOW_WAIT);
});

test("a phone gets the time it took before, and a computer isn't kept waiting", () => {
  assert.ok(patience({ ms: 1300, known: true }, true) > 1300);
  assert.ok(patience({ ms: 80, known: true }, true) < 1000);
});

test("compiling for minutes says nothing of the next time, but a store that doesn't help does", () => {
  assert.equal(patience({ ms: 90_000, known: false }, true), FIRST_WAIT);
  assert.equal(patience({ ms: 9000, known: true }, true), SLOW_WAIT);
});
