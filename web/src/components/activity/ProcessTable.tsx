import { ChevronDown, ChevronUp } from "lucide-react";
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { bytes } from "../../lib/format";
import { arrange, clock, inOrderOf, pressColumn, type Order, type ProcessRow, type SortKey, type View } from "../../lib/processes";
import type { Process } from "../../lib/types";
import { LoadingPane } from "../Progress";
import { ProcessIcon } from "./ProcessIcon";

export type Tab = "cpu" | "memory" | "disk" | "network";

interface Column { id: SortKey; name: string; width: number; text: (p: ProcessRow) => string }

const column = (id: SortKey, name: string, width: number, text: Column["text"]): Column => ({ id, name, width, text });
const cpu = column("cpu", "% CPU", 84, p => p.cpu.toFixed(1));
const mem = column("mem", "Memory", 100, p => bytes(p.mem));
const threads = column("threads", "Threads", 84, p => String(p.threads ?? "—"));
const pid = column("pid", "PID", 84, p => p.count > 1 ? `× ${p.count}` : String(p.pid));
const user = column("user", "User", 132, p => p.user || "—");
const time = column("time", "CPU Time", 116, p => p.time === undefined ? "—" : clock(p.time));
const written = column("written", "Bytes Written", 122, p => p.written === undefined ? "—" : bytes(p.written));
const read = column("read", "Bytes Read", 112, p => p.read === undefined ? "—" : bytes(p.read));

/** What each tab lists, the first being what it is about: a phone shows only that one. */
const columns: Record<Exclude<Tab, "network">, Column[]> = { cpu: [cpu, time, threads, pid, user], memory: [mem, threads, pid, user], disk: [written, read, pid, user] };

interface Props {
  tab: Exclude<Tab, "network">;
  processes?: Process[];
  me?: string;
  view: View;
  wanted: string;
  chosen: ProcessRow | null;
  onChoose: (p: ProcessRow | null) => void;
  onOpen: (p: ProcessRow) => void;
}

/** Activity Monitor's list: every program on one line, sorted by the column you press. */
export function ProcessTable({ tab, processes, me, view, wanted, chosen, onChoose, onOpen }: Props) {
  const shownColumns = columns[tab];
  const [order, setOrder] = useState<Order>({ by: shownColumns[0].id, down: true });
  useEffect(() => { last.current = []; setOrder({ by: columns[tab][0].id, down: true }); }, [tab]);
  // The list holds still while a pointer is on it, so what is about to be pressed doesn't move away.
  const [held, setHeld] = useState(false);
  const last = useRef<ProcessRow[]>([]);
  const search = useDeferredValue(wanted);
  const rows = useMemo(() => {
    const fresh = arrange(processes ?? [], order, search, view, me);
    return held && last.current.length ? inOrderOf(fresh, last.current) : fresh;
    // Letting go of the list sorts it again with the next reading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processes, order, search, view, me]);
  last.current = rows;
  const body = useRef<HTMLDivElement>(null);
  const sort = (by: SortKey) => { last.current = []; setOrder(o => pressColumn(o, by)); };
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const at = rows.findIndex(r => r.pid === chosen?.pid);
    if (by && rows.length) {
      e.preventDefault();
      const next = Math.max(0, Math.min(rows.length - 1, at + by));
      onChoose(rows[next]);
      body.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter" && at >= 0) onOpen(rows[at]);
    else if (e.key === "Escape") onChoose(null);
  };
  const layout = { "--columns": `minmax(0, 1fr) ${shownColumns.map(c => `${c.width}px`).join(" ")}` } as CSSProperties;
  return (
    <div className="monitor-table" style={layout} onPointerEnter={e => { if (e.pointerType === "mouse") setHeld(true); }} onPointerLeave={() => setHeld(false)}>
      <div className="monitor-head" role="group" aria-label="Sort by">
        <Head id="name" name="Process Name" order={order} onSort={sort} />
        {shownColumns.map((c, i) => <Head key={c.id} id={c.id} name={c.name} order={order} onSort={sort} extra={i > 0} />)}
      </div>
      {processes ? (
        <div ref={body} className="monitor-rows" role="listbox" aria-label="Programs" tabIndex={0} onKeyDown={keys}>
          {rows.map((p, i) => <Line key={p.pid} name={p.name} cells={shownColumns.map(c => c.text(p)).join("\t")} detail={p.count > 1 ? `${p.count} programs` : p.user} odd={i % 2 === 0} on={p.pid === chosen?.pid}
            onChoose={() => onChoose(p)} onOpen={() => onOpen(p)} />)}
          {rows.length ? null : <p className="monitor-none">{search ? "No program with that name" : view === "all" ? "This machine doesn’t list its programs" : "None right now"}</p>}
        </div>
      ) : <LoadingPane>Reading the programs…</LoadingPane>}
    </div>
  );
}

function Head({ id, name, order, onSort, extra }: { id: SortKey; name: string; order: Order; onSort: (id: SortKey) => void; extra?: boolean }) {
  const on = order.by === id;
  return <button type="button" aria-pressed={on} data-name={id === "name" || undefined} data-extra={extra || undefined} onClick={() => onSort(id)}><span>{name}</span>{on ? order.down ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden /> : null}</button>;
}

interface LineProps { name: string; cells: string; detail?: string; odd: boolean; on: boolean; onChoose: () => void; onOpen: () => void }

/** Drawn again only when its own words change: there are hundreds, every few seconds. */
const Line = memo(function Line({ name, cells, detail, odd, on, onChoose, onOpen }: LineProps) {
  return (
    <div role="option" aria-selected={on} className="monitor-row" data-odd={odd || undefined}
      onClick={() => matchMedia("(pointer: coarse)").matches ? onOpen() : onChoose()} onDoubleClick={onOpen}>
      <span data-name><ProcessIcon name={name} /><span>{name}<small>{detail}</small></span></span>
      {cells.split("\t").map((text, i) => <span key={i} data-extra={i > 0 || undefined}>{text}</span>)}
    </div>
  );
}, (a, b) => a.name === b.name && a.cells === b.cells && a.detail === b.detail && a.odd === b.odd && a.on === b.on);
