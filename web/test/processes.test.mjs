import assert from "node:assert/strict";
import test from "node:test";
import { arrange, inOrderOf, pressColumn, together } from "../src/lib/processes.ts";

const list = [
  { pid: 1, name: "node", cpu: 5, mem: 10, threads: 4 },
  { pid: 2, name: "chrome", cpu: 9, mem: 30, threads: 8 },
  { pid: 3, name: "node", cpu: 7, mem: 20, threads: 2 },
];

test("programs of one name add up", () => {
  assert.deepEqual(together(list).find(p => p.name === "node"), { pid: 1, name: "node", cpu: 12, mem: 30, threads: 6, count: 2 });
});

test("a list is sorted, searched by name or number, and grouped", () => {
  const cpu = { by: "cpu", down: true };
  assert.deepEqual(arrange(list, cpu, "", false).map(p => p.pid), [2, 3, 1]);
  assert.deepEqual(arrange(list, cpu, "NODE", false).map(p => p.pid), [3, 1]);
  assert.deepEqual(arrange(list, cpu, "2", false).map(p => p.pid), [2]);
  assert.deepEqual(arrange(list, cpu, "", true).map(p => p.name), ["node", "chrome"]);
});

test("pressing a column twice turns it round", () => {
  const first = pressColumn({ by: "cpu", down: true }, "name");
  assert.deepEqual(first, { by: "name", down: false });
  assert.deepEqual(pressColumn(first, "name"), { by: "name", down: true });
});

test("a held list keeps its order and puts newcomers last", () => {
  const before = arrange(list, { by: "pid", down: false }, "", false);
  const now = arrange([{ pid: 9, name: "new", cpu: 99, mem: 1 }, ...list], { by: "cpu", down: true }, "", false);
  assert.deepEqual(inOrderOf(now, before).map(p => p.pid), [1, 2, 3, 9]);
});
