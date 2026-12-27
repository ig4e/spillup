import { ArrowDownUp, Cpu, HardDrive, MemoryStick, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { bytes, duration, rate } from "../../lib/format";
import type { Stats } from "../../lib/types";
import { Graph, type Series } from "../Graph";
import { ProgressLine } from "../Progress";
import { levelColor } from "../Ring";
import { Group } from "../ui";

export type Metric = "cpu" | "memory" | "disk" | "network";

const whole = (n: number) => `${Math.round(n)}%`;
const share = (used?: number, of?: number) => used !== undefined && of ? used / of * 100 : 0;

interface Reading { id: Metric; name: string; icon: LucideIcon; figure: string; detail: string; series: Series[]; max?: number; format: (n: number) => string }

function readings(stats: Stats): Reading[] {
  const { specs, now, history } = stats;
  const past = (pick: (s: Stats["now"]) => number | undefined) => history.map(s => pick(s) ?? 0);
  const diskMoves = history.some(s => s.read_rate !== undefined || s.write_rate !== undefined);
  return [
    { id: "cpu", name: "CPU", icon: Cpu, figure: whole(now.cpu), detail: now.temp ? `${specs.cores} cores · ${Math.round(now.temp)} °C` : `${specs.cores} cores`, max: 100, format: whole, series: [{ name: "CPU", color: "var(--series-1)", values: past(s => s.cpu) }] },
    { id: "memory", name: "Memory", icon: MemoryStick, figure: whole(share(now.mem_used, specs.mem_total)), detail: `${bytes(now.mem_used)} of ${bytes(specs.mem_total, 0)}`, max: specs.mem_total, format: bytes, series: [{ name: "Used", color: "var(--series-2)", values: past(s => s.mem_used) }] },
    { id: "disk", name: "Disk", icon: HardDrive, figure: whole(share(now.disk_used, specs.disk_total)), detail: specs.disk_total ? `${bytes(specs.disk_total - (now.disk_used ?? 0), 0)} free` : "Not known",
      ...(diskMoves ? { format: rate, series: [{ name: "Read", color: "var(--series-3)", values: past(s => s.read_rate) }, { name: "Written", color: "var(--series-2)", values: past(s => s.write_rate) }] }
        : { max: specs.disk_total, format: bytes, series: [{ name: "Used", color: "var(--series-3)", values: past(s => s.disk_used) }] }) },
    { id: "network", name: "Network", icon: ArrowDownUp, figure: rate(now.rx_rate), detail: `${rate(now.tx_rate)} sent`, format: rate, series: [{ name: "Received", color: "var(--series-1)", values: past(s => s.rx_rate) }, { name: "Sent", color: "var(--series-2)", values: past(s => s.tx_rate) }] },
  ];
}

const blank: { id: Metric; name: string; icon: LucideIcon }[] = [
  { id: "cpu", name: "CPU", icon: Cpu }, { id: "memory", name: "Memory", icon: MemoryStick }, { id: "disk", name: "Disk", icon: HardDrive }, { id: "network", name: "Network", icon: ArrowDownUp },
];

/** Four live graphs; the pressed one tells more below, and sorts the programs. */
export function Metrics({ stats, metric, onPick }: { stats?: Stats; metric: Metric; onPick: (m: Metric) => void }) {
  const shown = stats ? readings(stats) : undefined;
  const times = stats?.history.map(s => s.at) ?? [];
  return <>
    <div className="metrics">
      {blank.map((b, i) => {
        const r = shown?.[i];
        return (
          <section key={b.id} className="metric" data-on={metric === b.id || undefined}>
            <button type="button" aria-pressed={metric === b.id} onClick={() => onPick(b.id)}><b.icon aria-hidden /><span>{b.name}</span></button>
            <b>{r?.figure ?? "—"}</b>
            <small>{r?.detail ?? " "}</small>
            <div className="metric-graph">{r ? <Graph label={`${b.name} over the last minutes`} series={r.series} times={times} max={r.max} format={r.format} /> : null}</div>
          </section>
        );
      })}
    </div>
    <Details stats={stats} metric={metric} />
  </>;
}

function Details({ stats, metric }: { stats?: Stats; metric: Metric }) {
  if (!stats) return <Group><div className="facts" aria-hidden /></Group>;
  const { specs, now } = stats;
  const facts: Record<Metric, [string, ReactNode][]> = {
    cpu: [["Processor", specs.cpu_model ?? specs.arch], ["Load, 1 minute", now.load1 ? now.load1.toFixed(2) : "—"], ["Programs", stats.process_count], ["On for", duration(now.uptime)]],
    memory: [["Used", bytes(now.mem_used)], ["Available", bytes(specs.mem_total - now.mem_used)], ["Installed", bytes(specs.mem_total, 0)], ["Swap", specs.swap_total ? `${bytes(now.swap_used ?? 0)} of ${bytes(specs.swap_total, 0)}` : "None"]],
    disk: [["Reading", now.read_rate !== undefined ? rate(now.read_rate) : "—"], ["Writing", now.write_rate !== undefined ? rate(now.write_rate) : "—"]],
    network: [["Receiving", rate(now.rx_rate)], ["Sending", rate(now.tx_rate)], ["Received in all", bytes(now.rx_total)], ["Sent in all", bytes(now.tx_total)]],
  };
  const battery = stats.battery;
  if (metric === "cpu" && battery) facts.cpu.push(["Battery", `${Math.round(battery.percent)}%${battery.charging ? ", charging" : ""}`]);
  return (
    <Group>
      <dl className="facts">{facts[metric].map(([name, value]) => <div key={name}><dt>{name}</dt><dd title={typeof value === "string" ? value : undefined}>{value}</dd></div>)}</dl>
      {metric === "cpu" && stats.cores?.length ? (
        <div className="cores" role="img" aria-label={`Load of each of ${stats.cores.length} cores`}>
          {stats.cores.map((load, i) => <span key={i} title={`Core ${i + 1}: ${whole(load)}`}><i style={{ transform: `scaleY(${Math.max(0.03, load / 100)})`, background: levelColor(load / 100) }} /></span>)}
        </div>
      ) : null}
      {metric === "disk" ? stats.volumes?.map(v => (
        <div key={v.name} className="volume"><span>{v.name}</span><small>{bytes(v.total - v.used, 0)} free of {bytes(v.total, 0)}</small><ProgressLine label={`${v.name} used`} value={v.used / v.total} tone={v.used / v.total >= 0.9 ? "danger" : "accent"} /></div>
      )) : null}
    </Group>
  );
}
