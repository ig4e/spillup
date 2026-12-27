import type { Process } from "./types";

export type SortKey = "cpu" | "mem" | "threads" | "name" | "pid";
export interface Order { by: SortKey; down: boolean }
/** One line of the list: a program, or every program of one name together. */
export interface ProcessRow extends Process { count: number }

const upFirst = new Set<SortKey>(["name", "pid"]);
/** Pressing a column sorts by it, the largest first; pressing it again turns it round. */
export const pressColumn = (order: Order, by: SortKey): Order => order.by === by ? { by, down: !order.down } : { by, down: !upFirst.has(by) };

export function together(processes: Process[]): ProcessRow[] {
  const byName = new Map<string, ProcessRow>();
  for (const p of processes) {
    const row = byName.get(p.name);
    if (!row) { byName.set(p.name, { ...p, count: 1 }); continue; }
    row.cpu += p.cpu; row.mem += p.mem; row.count++;
    row.threads = (row.threads ?? 0) + (p.threads ?? 0);
  }
  return [...byName.values()];
}

export function arrange(processes: Process[], { by, down }: Order, wanted: string, grouped: boolean): ProcessRow[] {
  const text = wanted.trim().toLowerCase();
  const rows = grouped ? together(processes) : processes.map(p => ({ ...p, count: 1 }));
  const found = text ? rows.filter(p => p.name.toLowerCase().includes(text) || String(p.pid) === text) : rows;
  const compare = (a: ProcessRow, b: ProcessRow) => by === "name" ? a.name.localeCompare(b.name) : (a[by] ?? 0) - (b[by] ?? 0);
  return found.sort((a, b) => (down ? -1 : 1) * compare(a, b) || b.mem - a.mem || a.pid - b.pid);
}

/** The rows in the order they were in, with their new numbers, so a list being pointed at doesn't move. */
export function inOrderOf(rows: ProcessRow[], before: ProcessRow[]): ProcessRow[] {
  const at = new Map(before.map((r, i) => [r.pid, i]));
  return [...rows].sort((a, b) => (at.get(a.pid) ?? Infinity) - (at.get(b.pid) ?? Infinity) || 0);
}
