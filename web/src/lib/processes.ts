import type { Process } from "./types";

export type SortKey = "name" | "cpu" | "time" | "threads" | "mem" | "read" | "written" | "pid" | "user";
export interface Order { by: SortKey; down: boolean }
/** One line of the list: a program, or every program of one name together. */
export interface ProcessRow extends Process { count: number }

/** Which programs are listed, as in Activity Monitor's View menu. */
export type View = "all" | "mine" | "active" | "grouped";
const ACTIVE = 0.1;

const upFirst = new Set<SortKey>(["name", "pid", "user"]);
/** Pressing a column sorts by it, the largest first; pressing it again turns it round. */
export const pressColumn = (order: Order, by: SortKey): Order => order.by === by ? { by, down: !order.down } : { by, down: !upFirst.has(by) };

export function together(processes: Process[]): ProcessRow[] {
  const byName = new Map<string, ProcessRow>();
  for (const p of processes) {
    const row = byName.get(p.name);
    if (!row) { byName.set(p.name, { ...p, count: 1 }); continue; }
    row.cpu += p.cpu; row.mem += p.mem; row.count++;
    for (const key of ["threads", "time", "read", "written"] as const) row[key] = (row[key] ?? 0) + (p[key] ?? 0);
  }
  return [...byName.values()];
}

function listed(processes: Process[], view: View, me?: string): ProcessRow[] {
  if (view === "grouped") return together(processes);
  const shown = view === "mine" ? processes.filter(p => p.user === me) : view === "active" ? processes.filter(p => p.cpu >= ACTIVE) : processes;
  return shown.map(p => ({ ...p, count: 1 }));
}

export function arrange(processes: Process[], { by, down }: Order, wanted: string, view: View, me?: string): ProcessRow[] {
  const text = wanted.trim().toLowerCase();
  const rows = listed(processes, view, me);
  const found = text ? rows.filter(p => p.name.toLowerCase().includes(text) || String(p.pid) === text) : rows;
  const compare = (a: ProcessRow, b: ProcessRow) => {
    const x = a[by] ?? "", y = b[by] ?? "";
    return typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y)) : x - y;
  };
  return found.sort((a, b) => (down ? -1 : 1) * compare(a, b) || b.mem - a.mem || a.pid - b.pid);
}

/** The rows in the order they were in, with their new numbers, so a list being pointed at doesn't move. */
export function inOrderOf(rows: ProcessRow[], before: ProcessRow[]): ProcessRow[] {
  const at = new Map(before.map((r, i) => [r.pid, i]));
  return [...rows].sort((a, b) => (at.get(a.pid) ?? Infinity) - (at.get(b.pid) ?? Infinity) || 0);
}

/** Processor time as Activity Monitor writes it: 24:31.08, or 1:12:44.51 after an hour. */
export function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = (seconds % 60).toFixed(2).padStart(5, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}
