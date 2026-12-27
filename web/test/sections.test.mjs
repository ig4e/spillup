import assert from "node:assert/strict";
import test from "node:test";
import { arranged, readArrangement, shift, toggle, untouched } from "../src/lib/sections.ts";

const ids = ["a", "b", "c"];

test("sections keep their order until someone moves one", () => {
  assert.deepEqual(arranged(ids, untouched), ids);
  const moved = shift(ids, untouched, "c", -1);
  assert.deepEqual(arranged(ids, moved), ["a", "c", "b"]);
  assert.equal(shift(ids, untouched, "a", -1), untouched);
});

test("a new section lands next to its default neighbour, and one that is away keeps its place", () => {
  const moved = shift(ids, untouched, "a", 1);
  assert.deepEqual(arranged(["a", "a2", "b", "c"], moved), ["b", "a", "a2", "c"]);
  assert.deepEqual(arranged(["a", "c"], moved), ["a", "c"]);
  assert.deepEqual(shift(["a", "c"], moved, "a", 1).order, ["c", "a", "b"]);
});

test("putting away and bringing back", () => {
  const hidden = toggle(untouched, "b", false);
  assert.deepEqual(hidden.hidden, ["b"]);
  assert.deepEqual(toggle(hidden, "b", true).hidden, []);
});

test("a broken save counts as none", () => {
  for (const saved of [null, 3, "x", { order: 1, hidden: {} }]) assert.deepEqual(readArrangement(saved), untouched);
  assert.deepEqual(readArrangement({ order: ["a", "a", 2], hidden: ["b"] }), { order: ["a"], hidden: ["b"] });
});
