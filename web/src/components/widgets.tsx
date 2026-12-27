import { BatteryMedium, Bot, Check, Cpu, Download, FolderOpen, HardDrive, Laptop, MemoryStick, MonitorPlay, Smartphone, SquareTerminal, TriangleAlert, Wrench, Zap } from "lucide-react";
import { memo, type ReactNode } from "react";
import { api } from "../lib/api";
import type { Size } from "../lib/board";
import { targetOf, useFleet, useOnlineMachines } from "../lib/fleet";
import { bytes, relative } from "../lib/format";
import { navigate, useQuery, useRemote } from "../lib/hooks";
import { providerLook } from "../lib/providers";
import { timeLeft } from "../lib/t3";
import type { Overview } from "../lib/types";
import { compact } from "../lib/usage";
import { useMachineStats } from "../lib/useMachineStats";
import { useUsage } from "../lib/useUsage";
import { WidgetHead } from "./Board";
import { BatteryOf } from "./Battery";
import { BrandTile, OsTile } from "./brand";
import { Graph } from "./Graph";
import { ActionMenu } from "./Menu";
import { Spinner } from "./Progress";
import { Gauge, levelColor, Ring } from "./Ring";
import { DailyChart, Ranking, seriesColor } from "./UsageCharts";
import { Dot, osName } from "./ui";

/** How many lines fit under a widget's title. */
const lines: Record<Size, number> = { s: 4, m: 4, l: 10, x: 10 };
const tallLines: Record<Size, number> = { s: 2, m: 2, l: 5, x: 5 };

const Quiet = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-muted">{children}</p>;
const Waiting = ({ children }: { children: ReactNode }) => <p role="status" className="waiting text-[13px]"><Spinner size={15} />{children}</p>;

/** What a small widget says: a mark at the top, and at its foot the answer and what it is about. */
function Glance({ mark, answer, about, figure }: { mark: ReactNode; answer: ReactNode; about: ReactNode; figure?: boolean }) {
  return <><div>{mark}</div><div className="widget-foot"><b className={figure ? "figure" : ""}>{answer}</b><small>{about}</small></div></>;
}

const accountState: Record<string, { text: string; tone: "success" | "warning" | "danger" | "muted" }> = {
  ready: { text: "Ready", tone: "success" }, limited: { text: "Limited", tone: "warning" }, "sign-in": { text: "Signed out", tone: "danger" }, disabled: { text: "Off", tone: "muted" },
};

export const AccountsWidget = memo(function AccountsWidget({ host, size }: { host: Overview; size: Size }) {
  const machines = useQuery(api.localManagedMachines, 15_000);
  const quotas = useQuery(api.sharedQuotas, 60_000);
  const s = host.service;
  const back = s?.recovering || s?.starting;
  const holder = s?.leading ? host.name : s?.leader;
  const os = machines.data?.machines.find(m => m.name === holder)?.os ?? (s?.leading ? host.os : undefined);
  const good = !!s && !back && (s.leading ? s.proxy_running : !!holder && !s.waiting);
  const accounts = quotas.data?.accounts ?? [];
  const glance = <Glance
    mark={<span className="flex items-start justify-between"><OsTile os={os} size="lg" dim={!holder} />{back ? <Spinner /> : <Dot tone={good ? "success" : "warning"} />}</span>}
    answer={back ? "Coming back" : holder ?? "Nobody"}
    about={back ? "Getting the accounts" : accounts.length ? `Holds ${accounts.length} accounts` : "Holds the accounts"} />;
  if (size === "s") return glance;
  return (
    <div className="flex h-full gap-5">
      <div className="flex w-[38%] shrink-0 flex-col">{glance}</div>
      <ul className="widget-list min-w-0 flex-1 justify-center">{accounts.slice(0, 5).map((a, i) => {
        const look = providerLook(a.provider), state = accountState[a.state];
        return <li key={i}><BrandTile brand={a.provider} icon={look.icon} color={look.color} size="sm" /><span>{look.name}</span>{state ? <><Dot tone={state.tone} /><em>{state.text}</em></> : null}</li>;
      })}</ul>
    </div>
  );
});

/** What every machine's checks found. */
export const ChecksWidget = memo(function ChecksWidget({ size }: { size: Size }) {
  const fleet = useOnlineMachines();
  const doctors = useFleet(fleet.machines, api.doctorOf, 5 * 60_000);
  const answered = doctors.rows.filter(r => r.data);
  const all = answered.flatMap(r => r.data!.sections.flatMap(s => s.checks.map(c => ({ ...c, machine: r.machine.name }))));
  const bad = all.filter(c => c.level === "fail"), look = all.filter(c => c.level === "warn"), found = [...bad, ...look];
  const color = bad.length ? "var(--danger)" : look.length ? "var(--warning)" : "var(--success)";
  const Icon = bad.length ? Wrench : look.length ? TriangleAlert : Check;
  const asking = !answered.length && (fleet.loading || doctors.rows.some(r => r.loading));
  const glance = <Glance
    mark={<Ring size={48} label="Checks passed" color={color} value={all.length ? (all.length - found.length) / all.length : 0}>{asking ? <Spinner size={16} /> : <Icon strokeWidth={2.4} aria-hidden />}</Ring>}
    answer={asking ? "Checking" : !answered.length ? "No answer" : bad.length ? `${bad.length} to fix` : look.length ? `${look.length} to look at` : "All good"}
    about={answered.length > 1 ? `${answered.length} machines` : answered[0]?.machine.name ?? "Every machine"} />;
  if (size === "s") return glance;
  return (
    <div className="flex h-full gap-5">
      <div className="flex w-[38%] shrink-0 flex-col">{glance}</div>
      <ul className="widget-list min-w-0 flex-1 justify-center">
        {found.slice(0, size === "l" ? 11 : 5).map(c => <li key={c.machine + c.label}><Dot tone={c.level === "fail" ? "danger" : "warning"} /><span title={c.label}>{c.label}</span><em>{c.machine}</em></li>)}
        {found.length ? null : answered.map(r => <li key={r.machine.name}><OsTile os={r.machine.os} size="sm" /><span>{r.machine.name}</span><Check aria-hidden /></li>)}
      </ul>
    </div>
  );
});

const share = (used?: number, of?: number) => used !== undefined && of ? used / of : undefined;

/** How busy every machine is: one line each, and in the larger sizes their processors over the last minutes. */
export const FleetLoadWidget = memo(function FleetLoadWidget({ size }: { size: Size }) {
  const fleet = useOnlineMachines();
  const stats = useFleet(fleet.machines, api.statsOf, 3000);
  const big = size === "l" || size === "x";
  const rows = stats.rows.slice(0, big ? 6 : 3);
  const cell = (value: number | undefined, name: string) => <span className="load-cell"><Ring size={big ? 30 : 26} label={name} value={value} color={levelColor(value ?? 0)} />{value === undefined ? "—" : `${Math.round(value * 100)}%`}</span>;
  if (!rows.length) return <><WidgetHead>Load</WidgetHead>{fleet.loading ? <Waiting>Finding your machines…</Waiting> : <Quiet>No machine is on</Quiet>}</>;
  const drawn = rows.filter(r => r.data?.history.length);
  const length = Math.min(...drawn.map(r => r.data!.history.length));
  const last = (r: (typeof drawn)[number]) => r.data!.history.slice(-length);
  return <>
    <div className="load-row load-row--head"><span>Load</span><span>CPU</span><span>Memory</span><span>Disk</span></div>
    {rows.map(({ machine, data }, i) => (
      <div key={machine.name} className="load-row">
        <span className="flex min-w-0 items-center gap-2.5">
          <OsTile os={machine.os} size="sm" />
          <span className="min-w-0"><span className="block truncate">{machine.name}</span>{big ? <small className="block truncate text-[12px] text-muted">{drawn.length > 1 ? <i className="load-key" style={{ background: seriesColor(i) }} /> : null}{[data && `${data.specs.cores} cores`, data?.now.temp && `${Math.round(data.now.temp)} °C`, data?.battery && `${Math.round(data.battery.percent)}% battery`].filter(Boolean).join(" · ")}</small> : null}</span>
        </span>
        {cell(data && data.now.cpu / 100, `CPU of ${machine.name}`)}
        {cell(share(data?.now.mem_used, data?.specs.mem_total), `Memory of ${machine.name}`)}
        {cell(share(data?.now.disk_used, data?.specs.disk_total), `Disk of ${machine.name}`)}
      </div>
    ))}
    {big && drawn.length ? <div className="mt-3 flex min-h-0 flex-1 flex-col"><Graph label="Processors over the last minutes" max={100} times={last(drawn[0]).map(h => h.at)} format={n => `${Math.round(n)}%`}
      series={drawn.map(r => ({ name: r.machine.name, color: seriesColor(rows.indexOf(r)), values: last(r).map(h => h.cpu) }))} /></div> : null}
  </>;
});

/** One machine's load; without a `target`, the one the page is about. */
export const LoadWidget = memo(function LoadWidget({ name, size, target }: { name: string; size: Size; target?: string | null }) {
  const shown = useRemote();
  const { data } = useMachineStats(target === undefined ? shown : target);
  const now = data?.now, specs = data?.specs;
  const cpu = now ? now.cpu / 100 : undefined, memory = share(now?.mem_used, specs?.mem_total), disk = share(now?.disk_used, specs?.disk_total);
  const ring = (label: string, icon: ReactNode, value?: number) => <Gauge name={label} icon={icon} value={value} color={levelColor(value ?? 0)} size={size === "l" ? 68 : 60} />;
  const gauges = <div className="gauges">{ring("CPU", <Cpu aria-hidden />, cpu)}{ring("Memory", <MemoryStick aria-hidden />, memory)}{ring("Disk", <HardDrive aria-hidden />, disk)}{data?.battery ? <Gauge name={data.battery.charging ? "Charging" : "Battery"} icon={data.battery.charging ? <Zap aria-hidden /> : <BatteryMedium aria-hidden />} value={data.battery.percent / 100} color={data.battery.percent <= 20 && !data.battery.charging ? "var(--danger)" : "var(--success)"} size={size === "l" ? 68 : 60} /> : null}</div>;
  if (size !== "l") return target === undefined ? gauges : <><WidgetHead>{name}</WidgetHead>{gauges}</>;
  const history = data?.history ?? [];
  return <>
    <WidgetHead detail={now?.temp ? `${Math.round(now.temp)} °C` : specs ? `${specs.cores} cores` : undefined}>{name}</WidgetHead>
    <div className="mb-3 flex flex-none">{gauges}</div>
    <div className="flex min-h-0 flex-1 flex-col"><Graph label="CPU over the last minutes" max={100} times={history.map(h => h.at)} series={[{ name: "CPU", color: "var(--accent)", values: history.map(h => h.cpu) }]} format={n => `${Math.round(n)}%`} /></div>
  </>;
});

export const MachinesWidget = memo(function MachinesWidget({ size }: { size: Size }) {
  const machines = useQuery(api.localManagedMachines, 15_000);
  const all = machines.data?.machines ?? [];
  const on = all.filter(m => m.online && !m.expired);
  return <>
    <WidgetHead detail={all.length ? `${on.length} of ${all.length} on` : undefined}>Machines</WidgetHead>
    {all.length ? <ul className="widget-list widget-list--tall">{[...on, ...all.filter(m => !on.includes(m))].slice(0, tallLines[size]).map(m => {
      const up = on.includes(m), at = encodeURIComponent(m.name);
      return <li key={m.name}>
        <OsTile os={m.os} dim={!up} />
        <span>{m.name}<small>{up ? osName(m.os) : "Offline"}{m.leading ? " · Holds the accounts" : ""}</small></span>
        {up ? <BatteryOf target={targetOf(m)} /> : null}
        {up ? <ActionMenu label={`Open on ${m.name}`} actions={[
          !m.is_self && { id: "desktop", label: "Remote Desktop", icon: <MonitorPlay />, onSelect: () => navigate(`/desktop?on=${at}`) },
          { id: "terminal", label: "Terminal", icon: <SquareTerminal />, onSelect: () => navigate(`/terminal?on=${at}`) },
          { id: "files", label: "Files", icon: <FolderOpen />, onSelect: () => navigate(`/files?on=${at}`) },
        ]} /> : null}
      </li>;
    })}</ul> : machines.loading ? <Waiting>Finding your machines…</Waiting> : <Quiet>{machines.error?.message ?? "No machines yet"}</Quiet>}
  </>;
});

export const UsageWidget = memo(function UsageWidget({ size }: { size: Size }) {
  const { use, loading, answered } = useUsage(7);
  return <>
    <WidgetHead detail={answered ? `${compact(use.tokens)} tokens` : undefined}>AI This Week</WidgetHead>
    {loading ? <Waiting>Asking T3 Code…</Waiting> : answered ? <DailyChart use={use} legend={size === "l" || size === "x"} /> : <Quiet>T3 Code isn’t running on any machine</Quiet>}
  </>;
});

export const ToolsWidget = memo(function ToolsWidget({ size }: { size: Size }) {
  const { tools, loading } = useUsage(7);
  return <><WidgetHead detail="This week">Most Used Tools</WidgetHead>{loading ? <Waiting>Counting…</Waiting> : <Ranking rows={tools} limit={lines[size]} unit="times" />}</>;
});

/** How full each account's tightest limit is, as the Batteries widget shows devices. */
export const LimitsWidget = memo(function LimitsWidget({ size }: { size: Size }) {
  const quotas = useQuery(api.sharedQuotas, 60_000);
  const rows = (quotas.data?.accounts ?? []).flatMap((a, i) => {
    const worst = [...(a.windows ?? []), ...(a.models ?? [])].sort((x, y) => y.used_percent - x.used_percent)[0];
    return worst ? [{ key: `${a.provider}${i}`, brand: a.provider, look: providerLook(a.provider), used: worst.used_percent / 100, label: worst.label }] : [];
  }).sort((a, b) => b.used - a.used).slice(0, size === "l" ? 8 : 4);
  if (!quotas.data) return <><WidgetHead>Limits Used</WidgetHead>{quotas.error ? <Quiet>{quotas.error.message}</Quiet> : <Waiting>Asking the account holder…</Waiting>}</>;
  if (!rows.length) return <><WidgetHead>Limits Used</WidgetHead><Quiet>No limits reported</Quiet></>;
  return <><WidgetHead>Limits Used</WidgetHead><div className={`gauges ${size === "l" ? "gauges--grid" : ""}`}>
    {rows.map(r => <Gauge key={r.key} name={r.label} value={r.used} color={levelColor(r.used)} size={52} icon={<BrandTile brand={r.brand} icon={r.look.icon} color={r.look.color} size="sm" />} />)}
  </div></>;
});

export const LinksWidget = memo(function LinksWidget({ size }: { size: Size }) {
  const fleet = useOnlineMachines();
  const links = useFleet(fleet.machines, api.t3LinksOf, 60_000);
  const known = links.rows.filter(r => r.data);
  const ends = known.flatMap(r => [
    ...r.data!.clients.filter(c => c.kind !== "agents").map(c => ({ name: `${c.device ?? c.label ?? "A device"} on ${r.machine.name}`, expires: c.expires, icon: c.kind === "desktop" ? Laptop : Smartphone })),
    ...r.data!.links.map(l => ({ name: `${r.machine.name} to ${l.device ?? l.label}`, expires: l.expires, icon: Bot })),
  ]).sort((a, b) => b.expires.localeCompare(a.expires))
    // A device that signed in twice is as good as its longest sign-in.
    .filter((e, i, all) => all.findIndex(x => x.name === e.name) === i).reverse().slice(0, lines[size]);
  return <>
    <WidgetHead detail="Ends in">T3 Code Links</WidgetHead>
    {ends.length ? <ul className="widget-list">{ends.map(e => {
      const left = timeLeft(e.expires);
      return <li key={e.name + e.expires}><e.icon aria-hidden /><span>{e.name}</span>{left.tone === "success" ? null : <Dot tone={left.tone} />}<em>{left.text.replace(/ left$/, "")}</em></li>;
    })}</ul> : !known.length && (fleet.loading || links.rows.some(r => r.loading)) ? <Waiting>Asking your machines…</Waiting> : <Quiet>No links yet</Quiet>}
  </>;
});

export const DownloadsWidget = memo(function DownloadsWidget({ size }: { size: Size }) {
  const fleet = useOnlineMachines();
  const lists = useFleet(fleet.machines, m => api.filesOf(m, "Downloads"), 60_000);
  const newest = lists.rows.flatMap(r => (r.data?.entries ?? []).filter(e => !e.folder).map(e => ({ ...e, machine: r.machine })))
    .sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, tallLines[size]);
  return <>
    <WidgetHead>Newest Downloads</WidgetHead>
    {newest.length ? <ul className="widget-list widget-list--tall">{newest.map(f => (
      <li key={f.machine.name + f.name}><span>{f.name}<small>{f.machine.name} · {bytes(f.size ?? 0)} · {relative(f.modified)}</small></span>
        <a className="round-icon" aria-label={`Download ${f.name}`} href={api.downloadURL(targetOf(f.machine), `Downloads/${f.name}`)} download={f.name}><Download className="!text-accent" /></a></li>
    ))}</ul> : lists.rows.some(r => r.loading) || fleet.loading ? <Waiting>Looking on your machines…</Waiting> : <Quiet>Nothing in Downloads</Quiet>}
  </>;
});

/** Every machine that has a battery, as Apple's own Batteries widget. */
export const BatteriesWidget = memo(function BatteriesWidget() {
  const fleet = useOnlineMachines();
  const stats = useFleet(fleet.machines, api.statsOf, 20_000);
  const found = stats.rows.flatMap(r => r.data?.battery ? [{ machine: r.machine, battery: r.data.battery }] : []).slice(0, 4);
  if (found.length) return <div className="gauges">{found.map(({ machine, battery }) => (
    <Gauge key={machine.name} name={machine.name} value={battery.percent / 100} color={battery.percent <= 20 && !battery.charging ? "var(--danger)" : "var(--success)"}
      icon={battery.charging ? <Zap aria-hidden /> : <Laptop aria-hidden />} />
  ))}</div>;
  return <><WidgetHead>Batteries</WidgetHead>{fleet.loading || stats.rows.some(r => r.loading) ? <Waiting>Asking your machines…</Waiting> : <Quiet>No machine has one</Quiet>}</>;
});

/** Four presses away from nothing: the screen, a terminal and the files of the first machine that isn't this one, and a phone to link. */
export const ShortcutsWidget = memo(function ShortcutsWidget() {
  const { machines } = useOnlineMachines();
  const other = machines.find(m => !m.is_self) ?? machines[0];
  const at = other ? `?on=${encodeURIComponent(other.name)}` : "";
  const all = [
    { name: other && !other.is_self ? other.name : "Desktop", icon: MonitorPlay, color: "#5e5ce6", to: `/desktop${at}` }, { name: "Terminal", icon: SquareTerminal, color: "#48484a", to: `/terminal${at}` },
    { name: "Files", icon: FolderOpen, color: "#0a84ff", to: `/files${at}` }, { name: "Link a Phone", icon: Smartphone, color: "#28a745", to: "/t3?link=1" },
  ];
  return <div className="shortcuts">{all.map(s => <button key={s.to} type="button" style={{ background: s.color }} onClick={() => navigate(s.to)}><s.icon aria-hidden /><span>{s.name}</span></button>)}</div>;
});
