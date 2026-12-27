import { Download, FileText, FolderOpen, Laptop, MonitorPlay, RotateCw, ShieldCheck, Smartphone, SquareTerminal, Stethoscope } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { GlassSearch, type GlassSearchLayer } from "@/components/liquid-glass/glass-search";
import { api, setRemote } from "../lib/api";
import { navigate, useAction, useQuery } from "../lib/hooks";
import { hubs } from "../lib/nav";
import type { Machine } from "../lib/types";
import { BrandTile } from "./brand";

const INBOX = "Downloads";

let openSpotlight = () => {};
export const spotlight = { open: () => openSpotlight() };

/** ⌘K: one field that goes to any page, machine, file or action. */
export function Spotlight() {
  const [open, setOpen] = useState(false);
  openSpotlight = () => setOpen(true);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && !document.querySelector(".remote-player, .xterm:focus-within")) {
        e.preventDefault();
        setOpen(o => !o);
      } else if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  if (!open) return null;
  return (
    <div className="spotlight" onPointerDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
      <SpotlightField onDone={() => setOpen(false)} />
    </div>
  );
}

function SpotlightField({ onDone }: { onDone: () => void }) {
  const machines = useQuery(api.localManagedMachines, 15_000);
  const { run } = useAction();
  const all = machines.data?.machines ?? [];
  const names = all.filter(m => m.online && !m.expired).map(m => m.name + (m.is_self ? "*" : "")).join();
  const go = (path: string, machine?: Machine) => () => { if (machine) setRemote(machine.is_self ? null : machine.name); navigate(path); };

  const actions: Record<string, () => unknown> = {
    "link-phone": go("/t3?link=1"),
    "check": go("/doctor"),
    "security": go("/security"),
    "t3-sync": () => run("t3-sync", api.t3Sync),
    "pair-remote": () => run("pair-remote", api.remoteSync),
    "update": go("/updates"),
    "restart": () => run("restart", api.restart),
  };
  const layers = useMemo<GlassSearchLayer[]>(() => {
    const online = (machines.data?.machines ?? []).filter(m => m.online && !m.expired);
    return [
      { value: "pages", label: "Pages", icon: <FileText />, items: hubs.flatMap(h => h.views.map(v => ({
        value: `page:${v.path}`, label: h.views.length > 1 && v.label !== h.label ? `${h.label} · ${v.label}` : h.label,
        icon: <BrandTile brand={h.brand} icon={h.icon} color={h.color} size="sm" />,
      }))) },
      { value: "machines", label: "Machines", icon: <Laptop />, items: online.flatMap(m => [
        { value: `terminal:${m.name}`, label: `Terminal on ${m.name}`, icon: <SquareTerminal /> },
        { value: `files:${m.name}`, label: `Files on ${m.name}`, icon: <FolderOpen /> },
        ...(m.is_self ? [] : [{ value: `desktop:${m.name}`, label: `Remote desktop to ${m.name}`, icon: <MonitorPlay /> }]),
      ]) },
      { value: "actions", label: "Actions", icon: <RotateCw />, items: [
        { value: "do:link-phone", label: "Link a phone to T3 Code", icon: <Smartphone /> },
        { value: "do:check", label: "Check this machine", icon: <Stethoscope /> },
        { value: "do:security", label: "Choose what devices may do", icon: <ShieldCheck /> },
        { value: "do:t3-sync", label: "Link T3 Code on every machine", icon: <RotateCw /> },
        { value: "do:pair-remote", label: "Pair machines for remote desktop", icon: <MonitorPlay /> },
        { value: "do:update", label: "Update spillup", icon: <Download /> },
        { value: "do:restart", label: "Restart spillup", icon: <RotateCw /> },
      ] },
      { value: "files", label: "Files", icon: <FolderOpen />, search: async query => {
        const wanted = query.trim().toLowerCase();
        if (wanted.length < 2) return [];
        const found = await Promise.allSettled(online.map(async m => {
          const list = await api.filesOf(m.is_self ? null : m.name, INBOX)();
          return list.entries.filter(e => !e.folder && e.name.toLowerCase().includes(wanted)).slice(0, 6)
            .map(e => ({ value: `file:${m.is_self ? "" : m.name}:${e.name}`, label: e.name, description: `${INBOX} on ${m.name}`, icon: <FileText /> }));
        }));
        return found.flatMap(r => r.status === "fulfilled" ? r.value : []);
      } },
    ];
    // The list changes only when machines come and go.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names]);

  const act = (value: string) => {
    const [kind, ...rest] = value.split(":");
    const target = rest.join(":");
    const machine = all.find(m => m.name === target);
    if (kind === "page") navigate(target);
    else if (kind === "do") void actions[target]?.();
    else if (kind === "file") {
      const at = target.indexOf(":");
      window.location.assign(api.downloadURL(target.slice(0, at) || null, `${INBOX}/${target.slice(at + 1)}`));
    } else if (machine) navigate(`/${kind}?on=${encodeURIComponent(machine.name)}`);
    onDone();
  };
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => { field.current?.querySelector("input")?.focus(); }, []);
  return <div ref={field}><GlassSearch arrive tempo="quick" label="Search spillup" placeholder="Search pages, machines, files and actions" layers={layers}
    onAction={item => act(item.value)} className="w-[min(36rem,calc(100vw-2rem))]" /></div>;
}
