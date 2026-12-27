import assert from "node:assert/strict";
import test from "node:test";
import { fit, pack, rowsOf, settle } from "../src/lib/board.ts";

const home = [{ id: "a", size: "s" }, { id: "b", size: "s" }, { id: "c", size: "m" }, { id: "d", size: "l" }, { id: "e", size: "m" }];

test("widgets fill the first gap they fit in and never overlap", () => {
  const spots = pack(home, 4);
  assert.deepEqual(spots.map(s => [s.x, s.y]), [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1]]);
  assert.equal(rowsOf(spots), 3);
  for (const columns of [2, 4]) {
    const cells = pack([...home, { id: "f", size: "x" }], columns).flatMap(s => Array.from({ length: s.w * s.h }, (_, i) => `${s.x + i % s.w},${s.y + Math.floor(i / s.w)}`));
    assert.equal(new Set(cells).size, cells.length);
    assert.ok(cells.every(c => +c.split(",")[0] < columns));
  }
});

test("a held widget lands nearest to where it is held", () => {
  assert.deepEqual(settle(home, "a", 4, { x: 1.4, y: 0.5 }).map(p => p.id).slice(0, 2), ["b", "a"]);
  const at = { x: 2.5, y: 2.2 }, far = layout => { const s = pack(layout, 4)[layout.findIndex(p => p.id === "a")]; return Math.hypot(s.x + s.w / 2 - at.x, s.y + s.h / 2 - at.y); };
  const rest = home.filter(p => p.id !== "a"), chosen = far(settle(home, "a", 4, at));
  for (let i = 0; i <= rest.length; i++) assert.ok(chosen <= far([...rest.slice(0, i), home[0], ...rest.slice(i)]) + 0.001);
});

test("resting in one place never swaps back and forth", () => {
  for (let x = 0.5; x < 4; x += 0.37) for (let y = 0.5; y < 3; y += 0.41) {
    const once = settle(home, "c", 4, { x, y });
    assert.deepEqual(settle(once, "c", 4, { x, y }), once);
  }
});

test("a dragged corner picks the nearest size it can have", () => {
  assert.equal(fit(["s", "m", "l"], 4, 1.2, 1.1), "s");
  assert.equal(fit(["s", "m", "l"], 4, 1.8, 1.2), "m");
  assert.equal(fit(["s", "m", "l"], 4, 2.1, 1.8), "l");
  assert.equal(fit(["m", "l"], 4, 0.3, 0.2), "m");
  assert.equal(fit(["l", "x"], 2, 4, 2), "l");
});
