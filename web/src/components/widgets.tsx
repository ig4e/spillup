import { Spinner } from "@heroui/react";
import { Bot, ChevronRight, CircleAlert, CircleCheck, CircleX, Download, FolderOpen, MonitorPlay, Smartphone, SquareTerminal } from "lucide-react";
import type { ReactNode } from "react";
import { api } from "../lib/api";
import { targetOf, useFleet, useOnlineMachines } from "../lib/fleet";
import { relative } from "../lib/format";
import { navigate, useQuery } from "../lib/hooks";
import { providerLook } from "../lib/providers";
import { timeLeft } from "../lib/t3";
import { compact } from "../lib/usage";
import { useUsage } from "../lib/useUsage";
import type { Overview } from "../lib/types";
import { WidgetTitle } from "./Board";
import { OsTile, BrandTile } from "./brand";
import { ActionMenu } from "./Menu";
import { ProgressLine } from "./Progress";
import { bytes } from "./Resources";
import { DailyChart, Ranking } from "./UsageCharts";
import { Dot, openPage, osName, pageHref } from "./ui";

const Open = ({ to, children }: { to: string; children: ReactNode }) => (
  <a href={pageHref(to)} onClick={e => openPage(e, to)} className="inline-flex items-center gap-0.5 text-accent outline-none focus-visible:underline">{children}<ChevronRight className="size-3.5" aria-hidden /></a>
);
const Waiting = ({ children }: { children: ReactNode }) => <p role="status" className="flex items-center gap-2 py-3 text-[13px] text-muted"><Spinner size="sm" color="current" />{children}</p>;
const Quiet = ({ children }: { children: ReactNode }) => <p className="py-3 text-[13px] text-muted">{children}</p>;

export function AccountsWidget({ host }: { host: Overview }) {
  const s = host.service;
  const back = s?.recovering || s?.starting;
  const holder = s?.leading ? host.name : s?.leader;
  const good = !!s && !back && (s.leading ? s.proxy_running : !!holder && !s.waiting);
  return <>
    <WidgetTitle detail={<Open to="/accounts">Accounts</Open>}>Accounts</WidgetTitle>
    <div className="flex items-center gap-2.5">
      {back ? <Spinner size="sm" /> : <Dot tone={good ? "success" : "warning"} className="size-2.5" />}
      <span className="min-w-0 truncate text-[20px] font-semibold">{back ? "Coming back" : holder ? `On ${holder}` : "Nobody holds them"}</span>
    </div>
    <p className="mt-1 text-[13px] text-muted">{host.service_problem || s?.waiting || [s?.leading && `${s.accounts?.length ?? 0} logins`, s?.in_flight ? `${s.in_flight} requests now` : "", !s?.leading && good && "This machine uses them from there"].filter(Boolean).join(" · ") || "Working"}</p>
    {back ? <div className="mt-3"><ProgressLine label="Bringing the accounts back" /></div> : null}
  </>;
}

export function ChecksWidget() {
  const doctor = useQuery(api.doctor, 5 * 60_000);
  const all = doctor.data?.sections.flatMap(s => s.checks) ?? [];
  const bad = all.filter(c => c.level === "fail"), look = all.filter(c => c.level === "warn");
  const Icon = bad.length ? CircleX : look.length ? CircleAlert : CircleCheck;
  return <>
    <WidgetTitle detail={<Open to="/doctor">Doctor</Open>}>This machine’s health</WidgetTitle>
    {!doctor.data ? doctor.error ? <Quiet>{doctor.error.message}</Quiet> : <Waiting>Checking…</Waiting> : <>
      <div className="flex items-center gap-2.5"><Icon className={`size-6 shrink-0 text-surface ${bad.length ? "fill-danger" : look.length ? "fill-warning" : "fill-success"}`} /><span className="text-[20px] font-semibold">{bad.length ? `${bad.length} to fix` : look.length ? "Working" : "All good"}</span></div>
      <p className="mt-1 line-clamp-2 text-[13px] text-muted">{(bad[0] ?? look[0])?.label ?? `${all.length} checks passed`}</p>
    </>}
  </>;
}

export function MachinesWidget() {
  const machines = useQuery(api.localManagedMachines, 15_000);
  const all = machines.data?.machines ?? [];
  return <>
    <WidgetTitle detail={<Open to="/machines">Devices</Open>}>Machines</WidgetTitle>
    {all.length ? <ul className="flex flex-col">{all.map(m => {
      const on = m.online && !m.expired;
      const at = encodeURIComponent(m.name);
      return <li key={m.name} className="flex min-h-12 items-center gap-3 border-t border-separator py-1.5 first:border-0">
        <OsTile os={m.os} dim={!on} />
        <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-medium">{m.name}</span><span className="flex items-center gap-1.5 text-[12px] text-muted"><Dot tone={on ? "success" : "muted"} className="size-1.5" />{on ? osName(m.os) : "Offline"}{m.leading ? " · holds the accounts" : ""}</span></span>
        {on ? <ActionMenu label={`Open on ${m.name}`} actions={[
          !m.is_self && { id: "desktop", label: "Remote Desktop", icon: <MonitorPlay />, onSelect: () => navigate(`/desktop?on=${at}`) },
          { id: "terminal", label: "Terminal", icon: <SquareTerminal />, onSelect: () => navigate(`/terminal?on=${at}`) },
          { id: "files", label: "Files", icon: <FolderOpen />, onSelect: () => navigate(`/files?on=${at}`) },
        ]} /> : null}
      </li>;
    })}</ul> : machines.loading ? <Waiting>Finding your machines…</Waiting> : <Quiet>{machines.error?.message ?? "No machines yet"}</Quiet>}
  </>;
}

export function UsageWidget() {
  const { use, loading, answered } = useUsage(7);
  return <>
    <WidgetTitle detail={<Open to="/usage">This week</Open>}>AI Usage</WidgetTitle>
    {loading ? <Waiting>Asking T3 Code on every machine…</Waiting> : !answered ? <Quiet>T3 Code isn’t running on any machine now.</Quiet> : <>
      <div className="mb-2 text-[20px] font-semibold tabular-nums">{compact(use.tokens)} <span className="text-[13px] font-normal text-muted">tokens</span></div>
      <DailyChart use={use} height={84} />
    </>}
  </>;
}

export function ToolsWidget() {
  const { tools, loading } = useUsage(7);
  return <><WidgetTitle detail={<Open to="/usage">This week</Open>}>Most Used Tools</WidgetTitle>{loading ? <Waiting>Counting…</Waiting> : <Ranking rows={tools} limit={5} unit="times" />}</>;
}

export function LimitsWidget() {
  const quotas = useQuery(api.sharedQuotas, 60_000);
  const rows = (quotas.data?.accounts ?? []).flatMap((a, i) => {
    const worst = [...(a.windows ?? []), ...(a.models ?? [])].sort((x, y) => y.used_percent - x.used_percent)[0];
    return worst ? [{ key: `${a.provider}${i}`, brand: a.provider, look: providerLook(a.provider), worst }] : [];
  }).sort((a, b) => b.worst.used_percent - a.worst.used_percent).slice(0, 4);
  return <>
    <WidgetTitle detail={<Open to="/accounts">Accounts</Open>}>Limits</WidgetTitle>
    {!quotas.data ? quotas.error ? <Quiet>{quotas.error.message}</Quiet> : <Waiting>Asking the account holder…</Waiting> : rows.length ? (
      <ul className="flex flex-col gap-3">{rows.map(({ key, brand, look, worst }) => (
        <li key={key} className="flex items-center gap-2.5"><BrandTile brand={brand} icon={look.icon} color={look.color} size="sm" />
          <div className="min-w-0 flex-1"><div className="mb-1 flex justify-between gap-2 text-[13px]"><span className="truncate">{worst.label}</span><span className="shrink-0 tabular-nums text-muted">{Math.round(worst.used_percent)}% used</span></div>
            <ProgressLine label={`${worst.label} used`} value={worst.used_percent / 100} tone={worst.used_percent >= 90 ? "danger" : "accent"} /></div></li>
      ))}</ul>
    ) : <Quiet>No limits reported</Quiet>}
  </>;
}

export function LinksWidget() {
  const fleet = useOnlineMachines();
  const links = useFleet(fleet.machines, api.t3LinksOf, 60_000);
  const known = links.rows.filter(r => r.data);
  const ends = known.flatMap(r => [
    ...r.data!.clients.filter(c => c.kind !== "agents").map(c => ({ name: `${c.device ?? c.label ?? "A device"} on ${r.machine.name}`, expires: c.expires, icon: Smartphone })),
    ...r.data!.links.map(l => ({ name: `${r.machine.name} to ${l.device ?? l.label}`, expires: l.expires, icon: Bot })),
  ]).sort((a, b) => a.expires.localeCompare(b.expires)).slice(0, 3);
  return <>
    <WidgetTitle detail={<Open to="/t3">T3 Code</Open>}>Links that end first</WidgetTitle>
    {!known.length ? links.rows.some(r => r.loading) || fleet.loading ? <Waiting>Asking your machines…</Waiting> : <Quiet>T3 Code isn’t linked yet</Quiet> : ends.length ? (
      <ul className="flex flex-col gap-2">{ends.map(e => { const left = timeLeft(e.expires); return <li key={e.name + e.expires} className="flex items-center gap-2 text-[13px]"><e.icon className="size-4 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{e.name}</span><span className="flex shrink-0 items-center gap-1.5 text-muted"><Dot tone={left.tone} />{left.text}</span></li>; })}</ul>
    ) : <Quiet>No links yet</Quiet>}
  </>;
}

export function DownloadsWidget() {
  const fleet = useOnlineMachines();
  const lists = useFleet(fleet.machines, m => api.filesOf(m, "Downloads"), 60_000);
  const newest = lists.rows.flatMap(r => (r.data?.entries ?? []).filter(e => !e.folder).map(e => ({ ...e, machine: r.machine }))).sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 4);
  return <>
    <WidgetTitle detail={<Open to="/files">Files</Open>}>Newest Downloads</WidgetTitle>
    {newest.length ? <ul className="flex flex-col gap-1.5">{newest.map(f => (
      <li key={f.machine.name + f.name}><a href={api.downloadURL(targetOf(f.machine), `Downloads/${f.name}`)} download={f.name} className="flex items-center gap-2 rounded-lg py-1 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
        <Download className="size-4 shrink-0 text-accent" aria-hidden /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{f.name}</span><span className="block truncate text-[12px] text-muted">{f.machine.name} · {bytes(f.size ?? 0)} · {relative(f.modified)}</span></span></a></li>
    ))}</ul> : lists.rows.some(r => r.loading) || fleet.loading ? <Waiting>Looking on your machines…</Waiting> : <Quiet>Nothing in Downloads</Quiet>}
  </>;
}
