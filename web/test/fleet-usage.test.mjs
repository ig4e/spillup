import assert from "node:assert/strict";
import test from "node:test";
import { move, sane } from "../src/lib/board.ts";
import { lastDays, mergeTools, mergeUsage } from "../src/lib/usage.ts";
import { pairingLink, timeLeft } from "../src/lib/t3.ts";

const bucket = (day, provider, model, output) => ({ day, provider, model, input: 1, cached: 10, written: 0, output, cost_usd: 1, sessions: 1, requests: 2 });

test("machines add up, but a folder two of them read counts once", () => {
  const desk = { sources: ["desk|claude|C:/c|1"], buckets: [bucket("2026-12-27", "claude", "opus", 5)] };
  const wsl = { sources: ["desk|claude|C:/c|1", "wsl|codex|/x|2"], buckets: [bucket("2026-12-27", "claude", "opus", 5), bucket("2026-12-27", "codex", "sol", 7), bucket("2026-01-01", "codex", "sol", 99)] };
  const all = mergeUsage([desk, wsl], ["2026-12-26", "2026-12-27"]);
  assert.equal(all.output, 12);
  assert.equal(all.cost, 2);
  assert.deepEqual(all.days.map(d => d.tokens), [0, 34]);
  assert.deepEqual(all.models.map(m => m.name), ["sol", "opus"]);
});

test("MCP tools are counted under their server, not among the tools", () => {
  const machine = { days: { "2026-12-27": { tools: { Bash: 3, mcp__plane__page: 4 }, servers: { plane: 4 } }, "2020-01-01": { tools: { Bash: 9 }, servers: {} } } };
  assert.deepEqual(mergeTools([machine, machine], "tools", ["2026-12-27"]), [{ name: "Bash", tokens: 6 }]);
  assert.deepEqual(mergeTools([machine], "servers", ["2026-12-27"]), [{ name: "plane", tokens: 4 }]);
});

test("days follow the calendar across a year's end", () => {
  assert.deepEqual(lastDays(3, new Date(2027, 0, 1, 0, 30)), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});

test("a saved board survives widgets that came and went", () => {
  const known = { a: ["s", "m"], b: ["l"] };
  const fallback = [{ id: "b", size: "l" }];
  assert.deepEqual(sane([{ id: "a", size: "l" }, { id: "gone", size: "s" }, { id: "a", size: "s" }, null], known, fallback), [{ id: "a", size: "s" }]);
  assert.deepEqual(sane("damaged", known, fallback), fallback);
  assert.deepEqual(sane([], known, fallback), []);
  const layout = [{ id: "a", size: "s" }, { id: "b", size: "l" }, { id: "c", size: "s" }];
  assert.deepEqual(move(layout, "a", 2).map(p => p.id), ["b", "c", "a"]);
  assert.equal(move(layout, "a", -4), layout);
});

test("links say how long they last, and pair links keep their code out of the request", () => {
  const now = Date.parse("2026-12-27T12:00:00Z");
  assert.deepEqual(timeLeft("2027-01-26T12:00:00Z", now), { text: "30 days left", tone: "success" });
  assert.equal(timeLeft("2026-12-30T12:00:00Z", now).tone, "warning");
  assert.equal(timeLeft("2026-12-27T11:00:00Z", now).tone, "danger");
  const link = new URL(pairingLink("http://desk.tail.ts.net:3773/", "A&B"));
  assert.equal(link.search, "");
  assert.equal(new URLSearchParams(link.hash.slice(1)).get("token"), "A&B");
});
