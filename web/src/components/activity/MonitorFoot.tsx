import { useState, type ReactNode } from "react";
import { bytes, rate } from "../../lib/format";
import type { Stats } from "../../lib/types";
import { Graph, type Series } from "../Graph";
import { levelColor } from "../Ring";
import type { Tab } from "./ProcessTable";

type Fact = [name: string, value: ReactNode, color?: string];

const RED = "var(--danger)", BLUE = "var(--series-1)";
const percent = (n: number) => `${n.toFixed(2)}%`;
const count = (n?: number) => n === undefined ? "—" : n.toLocaleString();
const known = (n: number | undefined, say: (n: number) => string) => n === undefined ? "—" : say(n);

/** The three joined boxes under the list: totals, a live graph, and more totals. */
export function MonitorFoot({ tab, stats }: { tab: Tab; stats?: Stats }) {
  const [cores, setCores] = useState(false);
  if (!stats) return <div className="monitor-foot" aria-hidden><Facts of={[]} /><div className="monitor-graph" /><Facts of={[]} /></div>;
  const { now, specs, history } = stats;
  const past = (pick: (s: Stats["now"]) => number | undefined) => history.map(s => pick(s) ?? 0);
  const graph = (title: string, series: Series[], format: (n: number) => string, max?: number) => (
    <div className="monitor-graph"><h3>{title}</h3><Graph label={title} series={series} times={history.map(s => s.at)} max={max} format={format} /></div>
  );
  if (tab === "cpu") {
    const system = now.cpu_system ?? 0, user = now.cpu_user ?? now.cpu;
    return (
      <div className="monitor-foot">
        <Facts of={[["System:", percent(system), RED], ["User:", percent(user), BLUE], ["Idle:", percent(Math.max(0, 100 - now.cpu))]]} />
        <div className="monitor-graph">
          <h3><button type="button" disabled={!stats.cores?.length} aria-label={cores ? "Show the load over time" : "Show each core"} onClick={() => setCores(c => !c)}>{cores ? "CPU CORES" : "CPU LOAD"}</button></h3>
          {cores && stats.cores ? <div className="cores">{stats.cores.map((load, i) => <span key={i} title={`Core ${i + 1}: ${Math.round(load)}%`}><i style={{ transform: `scaleY(${Math.max(0.03, load / 100)})`, background: levelColor(load / 100) }} /></span>)}</div>
            : <Graph label="CPU load" times={history.map(s => s.at)} max={100} format={percent} series={[{ name: "User", color: BLUE, values: past(s => s.cpu), told: past(s => s.cpu_user ?? s.cpu) }, { name: "System", color: RED, values: past(s => s.cpu_system) }]} />}
        </div>
        <Facts of={[["Threads:", count(stats.threads)], ["Processes:", count(stats.process_count)], ...(now.temp ? [["Temperature:", `${Math.round(now.temp)} °C`] as Fact] : []), ...(stats.battery ? [["Battery:", `${Math.round(stats.battery.percent)}%${stats.battery.charging ? ", charging" : ""}`] as Fact] : [])]} />
      </div>
    );
  }
  if (tab === "memory") return (
    <div className="monitor-foot">
      <div className="monitor-graph"><h3>MEMORY USED</h3><Graph label="Memory used" times={history.map(s => s.at)} max={specs.mem_total} format={bytes} series={[{ name: "Used", color: levelColor(specs.mem_total ? now.mem_used / specs.mem_total : 0), values: past(s => s.mem_used) }]} /></div>
      <Facts of={[["Physical Memory:", bytes(specs.mem_total, 2)], ["Memory Used:", bytes(now.mem_used, 2)], ["Cached Files:", known(now.cached, n => bytes(n, 2))], ["Swap Used:", known(now.swap_used, n => bytes(n, 2))]]} />
      <Facts of={[["Available:", bytes(specs.mem_total - now.mem_used, 2)], ["Swap Size:", known(specs.swap_total, n => bytes(n, 2))]]} />
    </div>
  );
  if (tab === "disk") return (
    <div className="monitor-foot">
      <Facts of={[["Data read:", known(now.disk_read, bytes)], ["Data written:", known(now.disk_written, bytes)], ...(stats.volumes ?? []).slice(0, 2).map((v): Fact => [`Free on ${v.name}`, bytes(v.total - v.used, 0)])]} />
      {graph("IO", [{ name: "Read", color: BLUE, values: past(s => s.read_rate) }, { name: "Written", color: RED, values: past(s => s.write_rate) }], rate)}
      <Facts of={[["Data read/sec:", known(now.read_rate, rate), BLUE], ["Data written/sec:", known(now.write_rate, rate), RED]]} />
    </div>
  );
  return (
    <div className="monitor-foot">
      <Facts of={[["Packets in:", count(now.packets_in)], ["Packets out:", count(now.packets_out)]]} />
      {graph("DATA", [{ name: "Received", color: BLUE, values: past(s => s.rx_rate) }, { name: "Sent", color: RED, values: past(s => s.tx_rate) }], rate)}
      <Facts of={[["Data received:", bytes(now.rx_total)], ["Data sent:", bytes(now.tx_total)], ["Data received/sec:", rate(now.rx_rate), BLUE], ["Data sent/sec:", rate(now.tx_rate), RED]]} />
    </div>
  );
}

function Facts({ of }: { of: Fact[] }) {
  return <dl className="monitor-facts">{of.map(([name, value, color]) => <div key={name}><dt>{name}</dt><dd style={{ color }}>{value}</dd></div>)}</dl>;
}
