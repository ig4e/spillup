import { useCallback, useRef, useState } from "react";
import { api } from "./api";

export interface Upload {
  id: number;
  name: string;
  size: number;
  sent: number;
  state: "waiting" | "sending" | "done" | "failed";
  problem?: string;
}

export interface Uploads {
  items: Upload[];
  add: (files: File[]) => void;
  cancel: (id: number) => void;
  retry: (id: number) => void;
  clear: () => void;
}

/** Sends files one after another, each with its own progress, so a big one doesn't slow the rest to a crawl. */
export function useUploads(target: string | null, folder: string, onDone?: () => void): Uploads {
  const [items, setItems] = useState<Upload[]>([]);
  const files = useRef(new Map<number, { file: File; stop: AbortController }>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const next = useRef(1);
  const patch = (id: number, change: Partial<Upload>) => setItems(all => all.map(u => (u.id === id ? { ...u, ...change } : u)));

  const start = useCallback((id: number) => {
    queue.current = queue.current.then(async () => {
      const job = files.current.get(id);
      if (!job || job.stop.signal.aborted) return;
      patch(id, { state: "sending", sent: 0, problem: undefined });
      try {
        await api.askAccess(target, "files");
        await api.upload(target, folder, job.file, job.stop.signal, sent => patch(id, { sent }));
        patch(id, { state: "done", sent: job.file.size });
        onDone?.();
        setTimeout(() => setItems(all => all.filter(u => u.id !== id)), 4000);
      } catch (e) {
        if (!job.stop.signal.aborted) patch(id, { state: "failed", problem: (e as Error).message });
      }
    });
  }, [target, folder, onDone]);

  return {
    items,
    add: list => {
      const added = list.map(file => ({ id: next.current++, file }));
      for (const { id, file } of added) files.current.set(id, { file, stop: new AbortController() });
      setItems(all => [...all, ...added.map(({ id, file }): Upload => ({ id, name: file.name, size: file.size, sent: 0, state: "waiting" }))]);
      added.forEach(({ id }) => start(id));
    },
    cancel: id => { files.current.get(id)?.stop.abort(); files.current.delete(id); setItems(all => all.filter(u => u.id !== id)); },
    retry: id => { const job = files.current.get(id); if (job) { job.stop = new AbortController(); patch(id, { state: "waiting" }); start(id); } },
    clear: () => { for (const { stop } of files.current.values()) stop.abort(); files.current.clear(); setItems([]); },
  };
}
