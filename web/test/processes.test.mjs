import assert from "node:assert/strict";
import test from "node:test";
import { arrange, clock, inOrderOf, pressColumn, together } from "../src/lib/processes.ts";

const list = [
  { pid: 1, name: "node", cpu: 5, mem: 10, threads: 4 },
  { pid: 2, name: "chrome", cpu: 9, mem: 30, threads: 8 },
  { pid: 3, name: "node", cpu: 7, mem: 20, threads: 2 },
];

test("programs of one name add up", () => {
  assert.deepEqual(together(list).find(p => p.name === "node"), { pid: 1, name: "node", cpu: 12, mem: 30, threads: 6, time: 0, read: 0, written: 0, count: 2 });
});

test("a list is sorted, searched by name or number, and grouped", () => {
  const cpu = { by: "cpu", down: true };
  assert.deepEqual(arrange(list, cpu, "", "all").map(p => p.pid), [2, 3, 1]);
  assert.deepEqual(arrange(list, cpu, "NODE", "all").map(p => p.pid), [3, 1]);
  assert.deepEqual(arrange(list, cpu, "2", "all").map(p => p.pid), [2]);
  assert.deepEqual(arrange(list, cpu, "", "grouped").map(p => p.name), ["node", "chrome"]);
});

test("pressing a column twice turns it round", () => {
  const first = pressColumn({ by: "cpu", down: true }, "name");
  assert.deepEqual(first, { by: "name", down: false });
  assert.deepEqual(pressColumn(first, "name"), { by: "name", down: true });
});

test("a held list keeps its order and puts newcomers last", () => {
  const before = arrange(list, { by: "pid", down: false }, "", "all");
  const now = arrange([{ pid: 9, name: "new", cpu: 99, mem: 1 }, ...list], { by: "cpu", down: true }, "", "all");
  assert.deepEqual(inOrderOf(now, before).map(p => p.pid), [1, 2, 3, 9]);
});

test("views tell mine and active from the rest", () => {
  const cpu = { by: "cpu", down: true };
  const owned = [{ pid: 1, name: "a", cpu: 0, mem: 1, user: "me" }, { pid: 2, name: "b", cpu: 3, mem: 1, user: "root" }];
  assert.deepEqual(arrange(owned, cpu, "", "mine", "me").map(p => p.pid), [1]);
  assert.deepEqual(arrange(owned, cpu, "", "active", "me").map(p => p.pid), [2]);
  assert.deepEqual(arrange(owned, { by: "user", down: false }, "", "all").map(p => p.pid), [1, 2]);
});

test("processor time reads like a clock", () => {
  assert.equal(clock(1471.08), "24:31.08");
  assert.equal(clock(4364.51), "1:12:44.51");
  assert.equal(clock(0), "0:00.00");
});
