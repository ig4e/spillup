import { Hash, Link2, MonitorSmartphone, Play, Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverDescription, GlassPopoverTitle, GlassPopoverTrigger } from "@/components/liquid-glass/glass-popover";
import { Button } from "../components/Button";
import { OsTile } from "../components/brand";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { LoadingPane, LoadingRow } from "../components/Progress";
import { RemoteStream } from "../components/RemoteStream";
import { TaskLog } from "../components/TaskProgress";
import { Dot, Group, IconTile, LargeTitle, Row, osName } from "../components/ui";
import { api, localDashboard } from "../lib/api";
import { navigate, useAction, useParam, useQuery, useTaskProgress } from "../lib/hooks";
import type { Machine, RemoteHost } from "../lib/types";

interface Streaming { host: RemoteHost; machine: string; target: string | null; appId: number; title: string }

/** Remote desktop to any of your machines, right here. */
export function RemotePage() {
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  if (streaming) return <RemoteStream hostId={streaming.host.id} appId={streaming.appId} machine={streaming.machine} target={streaming.target} title={streaming.title} onEnd={() => setStreaming(null)} />;
  return <Desktops onStart={setStreaming} />;
}

function Desktops({ onStart }: { onStart: (s: Streaming) => void }) {
  const remote = useQuery(api.remote, 6000);
  const machines = useQuery(api.localManagedMachines, 15_000);
  const { pending, run } = useAction();
  const { progress, setProgress, connectionError } = useTaskProgress("remote");
  const wanted = useParam("on");
  const st = remote.data;
  const all = machines.data?.machines ?? [];
  // At the machine itself, its own screen would only show itself.
  const hosts = useMemo(() => (st?.hosts ?? []).filter(h => !(localDashboard && all.some(m => m.is_self && m.name === h.machine)))
    .sort((a, b) => Number(b.machine === wanted) - Number(a.machine === wanted) || (a.machine || a.name).localeCompare(b.machine || b.name)), [st, all, wanted]);
  const online = all.filter(m => m.online && !m.expired);
  const setUp = async () => { if (await run("setup", api.remoteSetup)) setProgress({ running: true, done: false, log: [] }); };
  const pair = () => run("sync", api.remoteSync, remote.reload);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <LargeTitle bleed title="Remote" actions={st?.web_running ? <>
        {online.length ? <MoonlightPin machines={online} /> : null}
        <ActionMenu label="More" actions={[
          { id: "pair", label: "Find and Pair Machines", icon: <Link2 />, onSelect: () => void pair() },
          { id: "repair", label: "Repair Remote Desktop", icon: <Wrench />, onSelect: () => void setUp() },
        ]} />
      </> : undefined} />
      <div className="mx-auto w-full min-w-0 max-w-[860px] flex-1 overflow-y-auto px-1 pb-4">
        {progress ? <TaskLog progress={progress} connectionError={connectionError} hint="Approve the administrator prompt on this machine." onRetry={() => setProgress(null)} onDone={() => { setProgress(null); void remote.reload(); }} />
          : !st ? remote.error ? <Group><Row title="Remote desktop didn’t answer" subtitle={remote.error.message} accessory={<Button variant="secondary" onPress={remote.reload}>Try Again</Button>} /></Group> : <LoadingPane>Looking for your desktops…</LoadingPane>
          : !st.web_running ? (
            <Empty icon={<IconTile icon={MonitorSmartphone} color="indigo" size="lg" />} title={st.web_installed ? "Remote desktop stopped" : "See your other screens here"}
              text={st.web_installed ? st.problem || "Repairing sets it up again." : "spillup installs Sunshine and Moonlight, and pairs your machines by itself."}
              action={localDashboard ? <Button size="lg" isPending={pending === "setup"} onPress={setUp}>{st.web_installed ? "Repair" : "Set Up"}</Button> : undefined} />
          ) : !hosts.length ? (
            <Empty icon={<IconTile icon={MonitorSmartphone} color="gray" size="lg" />} title="No other desktops yet" text="Set up remote desktop on another machine, and it appears here by itself."
              action={<Button size="lg" isPending={pending === "sync"} icon={<Link2 />} onPress={pair}>Look Now</Button>} />
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              {hosts.map(h => {
                const machine = all.find(m => m.name === h.machine);
                return <HostCard key={h.id} host={h} machine={machine} pairing={pending === "sync"} onPair={pair}
                  onStart={(appId, title) => onStart({ host: h, machine: h.machine || h.name, target: machine?.is_self ? null : h.machine ?? null, appId, title })} />;
              })}
            </div>
          )}
      </div>
    </div>
  );
}

function Empty({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">{icon}<h2 className="mt-1 text-[19px] font-semibold">{title}</h2><p className="max-w-sm text-[14px] text-muted">{text}</p>{action ? <div className="mt-2">{action}</div> : null}</div>;
}

function HostCard({ host, machine, pairing, onPair, onStart }: { host: RemoteHost; machine?: Machine; pairing: boolean; onPair: () => void; onStart: (appId: number, title: string) => void }) {
  const online = machine?.online ?? host.state !== "Offline";
  const apps = useQuery(() => (host.paired && online ? api.remoteApps(host.id) : Promise.resolve([])), 20_000, JSON.stringify(["remoteApps", host.id, host.paired, online]));
  const list = apps.data ?? [];
  const desktop = list.find(a => a.title.toLowerCase() === "desktop") ?? list[0];
  const others = list.filter(a => a !== desktop);
  const name = host.machine || host.name;
  return (
    <section className="host-card" aria-label={name}>
      <div className="flex min-w-0 items-center gap-3">
        <OsTile os={machine?.os} dim={!online} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[17px] font-semibold leading-tight">{name}</h2>
          <div className="mt-1 flex items-center gap-1.5 text-[13px] text-muted"><Dot tone={online ? "success" : "muted"} />{online ? osName(machine?.os) : "Offline"}{host.state === "Busy" ? " · in use" : ""}</div>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-2">
        {!online ? <span className="text-[13px] text-muted">It opens here once it’s on.</span>
          : !host.paired ? <Button size="md" className="flex-1" isPending={pairing} icon={<Link2 />} onPress={onPair}>Pair</Button>
          : desktop ? <>
            <Button size="md" className="flex-1" icon={<Play />} onPress={() => onStart(desktop.app_id, desktop.title)}>Connect</Button>
            <ActionMenu label={`Open on ${name}`} actions={[
              ...others.map(a => ({ id: String(a.app_id), label: a.title, icon: <Play />, onSelect: () => onStart(a.app_id, a.title) })),
              { id: "terminal", label: "Terminal", onSelect: () => navigate(`/terminal?on=${encodeURIComponent(name)}`) },
              { id: "files", label: "Files", onSelect: () => navigate(`/files?on=${encodeURIComponent(name)}`) },
            ]} />
          </> : apps.loading ? <LoadingRow>Reading its apps…</LoadingRow> : <span className="text-[13px] text-muted">{apps.error ? "Its app list didn’t load. Trying again…" : "Sunshine publishes no apps there."}</span>}
      </div>
    </section>
  );
}

/** For the Moonlight app: the PIN it shows, confirmed on the machine it is pairing with. */
function MoonlightPin({ machines }: { machines: Machine[] }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [name, setName] = useState(machines[0].name);
  const { pending, run } = useAction();
  const machine = machines.find(m => m.name === name) ?? machines[0];
  useEffect(() => { if (!open) setPin(""); }, [open]);
  const pair = async () => { if (await run("pin", () => api.sunshinePin(machine.is_self ? null : machine.name, pin))) setOpen(false); };
  return (
    <GlassPopover open={open} onOpenChange={setOpen} tempo="quick">
      <GlassPopoverTrigger className="!h-10 !px-4 !text-[14px] lg:!h-8 lg:!px-3.5 lg:!text-[13px]"><Hash />Moonlight PIN</GlassPopoverTrigger>
      <GlassPopoverContent over="edge" align="end">
        <GlassPopoverTitle>Pair the Moonlight app</GlassPopoverTitle>
        <GlassPopoverDescription>Type the four digits it shows.</GlassPopoverDescription>
        <div className="flex items-center justify-between gap-2 px-1 text-[13px]"><span>Machine</span>
          <ChoiceMenu label="Machine" value={machine.name} onChange={setName} options={machines.map(m => ({ id: m.name, label: m.name }))} /></div>
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={4} placeholder="0000" aria-label="Moonlight’s PIN" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ""))}
          onKeyDown={e => { if (e.key === "Enter" && pin.length === 4) void pair(); }} className="field text-center font-mono text-[20px] tracking-[0.4em]" />
        <div className="flex gap-2"><GlassPopoverClose>Cancel</GlassPopoverClose><Button size="md" className="flex-1" isDisabled={pin.length !== 4} isPending={pending === "pin"} onPress={pair}>Pair</Button></div>
      </GlassPopoverContent>
    </GlassPopover>
  );
}
