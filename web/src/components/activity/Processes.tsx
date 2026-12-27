import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { bytes } from "../../lib/format";
import { arrange, inOrderOf, pressColumn, type Order, type ProcessRow, type SortKey } from "../../lib/processes";
import type { Process, Stats } from "../../lib/types";
import { ChoiceMenu } from "../Menu";
import { LoadingRow } from "../Progress";
import { Row } from "../ui";
import type { Metric } from "./Metrics";
import { ProcessSheet } from "./ProcessSheet";

const FIRST = 25;
const columns: { id: SortKey; name: string }[] = [{ id: "name", name: "Program" }, { id: "cpu", name: "CPU" }, { id: "mem", name: "Memory" }, { id: "threads", name: "Threads" }, { id: "pid", name: "PID" }];
const views = [{ id: "each", label: "Every Program" }, { id: "grouped", label: "Grouped by Name" }] as const;

/** Every program of a machine: find it, sort it, look into it, end it. */
export function Processes({ stats, machine, target, metric, live }: { stats?: Stats; machine: string; target: string | null; metric: Metric; live: boolean }) {
  const [order, setOrder] = useState<Order>({ by: "cpu", down: true });
  const [wanted, setWanted] = useState("");
  const [view, setView] = useState<(typeof views)[number]["id"]>("each");
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<Process | null>(null);
  // The list holds still while a pointer is on it, so what is about to be pressed doesn't move away.
  const [held, setHeld] = useState(false);
  const last = useRef<ProcessRow[]>([]);
  useEffect(() => { if (metric === "cpu" || metric === "memory") setOrder({ by: metric === "cpu" ? "cpu" : "mem", down: true }); }, [metric]);

  const search = useDeferredValue(wanted);
  const rows = useMemo(() => {
    const fresh = arrange(stats?.processes ?? [], order, search, view === "grouped");
    return held && last.current.length ? inOrderOf(fresh, last.current) : fresh;
    // Letting go of the list sorts it again with the next reading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, order, search, view]);
  last.current = rows;
  const sort = (by: SortKey) => { last.current = []; setOrder(o => pressColumn(o, by)); };
  const press = (p: ProcessRow) => { if (p.count > 1) { setView("each"); setWanted(p.name); } else setOpen(p); };
  const shown = all ? rows : rows.slice(0, FIRST);

  return (
    <section className="group" aria-label={`Programs on ${machine}`}>
      <div className="processes-bar">
        <label className="processes-search"><Search aria-hidden /><input type="search" value={wanted} onChange={e => setWanted(e.target.value)} placeholder="Find a program" aria-label="Find a program" /></label>
        <ChoiceMenu label="Show" value={view} options={views} onChange={setView} />
      </div>
      <div className="group-list processes" onPointerEnter={e => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)}>
        <div className="processes-head" role="group" aria-label="Sort by">
          {columns.map(c => <button key={c.id} type="button" data-column={c.id} aria-pressed={order.by === c.id} onClick={() => sort(c.id)}>{c.name}{order.by === c.id ? order.down ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden /> : null}</button>)}
        </div>
        {!stats ? <LoadingRow>Reading the programs on {machine}…</LoadingRow> : null}
        {shown.map(p => (
          <button key={p.pid} type="button" className="process" onClick={() => press(p)}>
            <span data-column="name">{p.name}{p.count > 1 ? <em> × {p.count}</em> : null}</span>
            <span data-column="cpu">{p.cpu.toFixed(1)}%</span>
            <span data-column="mem">{bytes(p.mem)}</span>
            <span data-column="threads">{p.threads ?? "—"}</span>
            <span data-column="pid">{p.count > 1 ? "" : p.pid}</span>
          </button>
        ))}
        {stats && !rows.length ? <Row title={<span className="text-muted">{search ? "No program with that name" : "This machine doesn’t list its programs"}</span>} /> : null}
        {rows.length > FIRST ? <Row tone="accent" title={all ? "Show Fewer" : `Show All ${rows.length}`} onPress={() => setAll(a => !a)} /> : null}
      </div>
      {!live ? <footer>Showing the last reading. {machine} isn’t answering right now.</footer> : null}
      <ProcessSheet process={open} machine={machine} target={target} running={!!open && (stats?.processes.some(p => p.pid === open.pid && p.name === open.name) ?? false)} onClose={() => setOpen(null)} />
    </section>
  );
}
