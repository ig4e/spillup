import type { QueryClient } from "@tanstack/react-query";

/** What a page shows first. Kept in this browser so it's there before the machine answers; nothing here holds a key. */
const kept = /^(remote\/[^/]+\/)?(overview|machines\/managed|doctor|skills|accounts\/quotas|t3|t3\/links|t3\/usage\?.*|tools\/usage\?.*|files\?path=Downloads)$/;

const STORE = "saved:";
const MAX_AGE = 24 * 3600_000;
const MAX_SIZE = 400_000;
const PAUSE = 1500;

export const mayKeep = (path: string) => kept.test(path);

/** Puts what was kept back as old data: shown at once, and asked for again. */
export function restore(client: QueryClient, store: Storage, now = Date.now()) {
  for (const key of Object.keys(store)) {
    if (!key.startsWith(STORE)) continue;
    const path = key.slice(STORE.length);
    try {
      const { at, data } = JSON.parse(store.getItem(key)!) as { at: number; data: unknown };
      if (!mayKeep(path) || now - at > MAX_AGE) throw new Error("too old");
      client.setQueryData(["dashboard", path], data, { updatedAt: 1 });
    } catch { store.removeItem(key); }
  }
}

/** Keeps each answer worth keeping, and forgets one the machine no longer gives. */
export function keep(client: QueryClient, store: Storage) {
  const waiting = new Map<string, unknown>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    timer = undefined;
    for (const [path, data] of waiting) {
      const text = JSON.stringify({ at: Date.now(), data });
      try { if (text.length < MAX_SIZE) store.setItem(STORE + path, text); } catch { /* Full or closed: pages just load as usual. */ }
    }
    waiting.clear();
  };
  return client.getQueryCache().subscribe(event => {
    const path = String(event.query.queryKey[1] ?? "");
    if (event.type !== "updated" || !mayKeep(path)) return;
    const { data, status, dataUpdatedAt } = event.query.state;
    if (data === undefined && status === "error") { waiting.delete(path); store.removeItem(STORE + path); return; }
    if (event.action.type !== "success" || dataUpdatedAt <= 1) return;
    waiting.set(path, data);
    timer ??= setTimeout(write, PAUSE);
  });
}
