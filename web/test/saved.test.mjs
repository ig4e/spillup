import assert from "node:assert/strict";
import test from "node:test";
import { createDashboardClient, clearDeniedData, dashboardKey } from "../src/lib/query-cache.ts";
import { keep, mayKeep, restore } from "../src/lib/saved.ts";

class Store {
  constructor(items = {}) { Object.assign(this, items); }
  getItem(k) { return this[k] ?? null; }
  setItem(k, v) { this[k] = v; }
  removeItem(k) { delete this[k]; }
}

test("nothing that can hold a key is kept", () => {
  for (const path of ["keys", "access", "own", "mcp", "remote/desktop/keys", "activity", "processes/detail?pid=1", "files?path=x"]) assert.equal(mayKeep(path), false, path);
  for (const path of ["overview", "remote/desktop/overview", "machines/managed", "t3/usage?days=7"]) assert.equal(mayKeep(path), true, path);
});

test("kept data comes back as old, and goes when it is too old", () => {
  const client = createDashboardClient(), now = 1e12;
  const store = new Store({ "saved:overview": JSON.stringify({ at: now - 1000, data: { name: "a" } }), "saved:doctor": JSON.stringify({ at: 1, data: {} }), theme: "dark" });
  restore(client, store, now);
  assert.deepEqual(client.getQueryData(dashboardKey("overview")), { name: "a" });
  assert.equal(client.getQueryState(dashboardKey("overview")).dataUpdatedAt, 1);
  assert.equal(client.getQueryData(dashboardKey("doctor")), undefined);
  assert.deepEqual(Object.keys(store), ["saved:overview", "theme"]);
  client.clear();
});

test("an answer is kept, and forgotten once the machine refuses", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createDashboardClient(), store = new Store();
  const stop = keep(client, store);
  client.setQueryData(dashboardKey("overview"), { name: "a" });
  client.setQueryData(dashboardKey("keys"), { api_key: "secret" });
  t.mock.timers.tick(2000);
  assert.deepEqual(Object.keys(store), ["saved:overview"]);
  clearDeniedData(client, "overview", Object.assign(new Error("no"), { status: 403 }));
  assert.deepEqual(Object.keys(store), []);
  stop();
  client.clear();
});
