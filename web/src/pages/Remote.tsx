import { PageBar } from "../components/PageBar";
import { Hash, Link2, MonitorSmartphone, Play, Wrench } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverDescription, GlassPopoverTitle, GlassPopoverTrigger } from "@/components/liquid-glass/glass-popover";
import { BatteryOf } from "../components/Battery";
import { Button } from "../components/Button";
import { OsTile } from "../components/brand";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { LoadingPane, Spinner } from "../components/Progress";
import { RemoteStream } from "../components/RemoteStream";
import { TaskLog } from "../components/TaskProgress";
import { Dot, IconTile, Problem, osName } from "../components/ui";
import { InBar } from "../lib/surface";
import { api, localDashboard } from "../lib/api";
import { targetOf } from "../lib/fleet";
import { navigate, useAction, useParam, useQuery, useTaskProgress } from "../lib/hooks";
import { holdPage } from "../lib/held";
import type { Machine, RemoteHost } from "../lib/types";

interface Streaming { host: RemoteHost; machine: string; target: string | null; appId: number; title: string }

/** Remote desktop to any of your machines, right here. While it streams, the screen fills the window. */
export function RemotePage() {
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  useEffect(() => { holdPage("stream", !!streaming); return () => holdPage("stream", false); }, [streaming]);
  if (streaming) return <><PageBar title={streaming.machine} /><RemoteStream hostId={streaming.host.id} appId={streaming.appId} machine={streaming.machine} target={streaming.target} title={streaming.title} onEnd={() => setStreaming(null)} /></>;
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
    <>
      <PageBar title="Remote" actions={st?.web_running ? <>
        {online.length ? <MoonlightPin machines={online} /> : null}
        <ActionMenu label="More" actions={[
          { id: "pair", label: "Find and Pair Machines", icon: <Link2 />, onSelect: () => void pair() },
          { id: "repair", label: "Repair Remote Desktop", icon: <Wrench />, onSelect: () => void setUp() },
        ]} />
      </> : undefined} />
        {progress ? <TaskLog progress={progress} connectionError={connectionError} hint="Approve the administrator prompt on this machine." onRetry={() => setProgress(null)} onDone={() => { setProgress(null); void remote.reload(); }} />
          : !st ? remote.error ? <Problem title="Remote desktop didn’t answer" action={<Button variant="secondary" onPress={remote.reload}>Try Again</Button>}>{remote.error.message}</Problem> : <LoadingPane>Looking for your desktops…</LoadingPane>
          : !st.web_running ? (
            <Empty icon={<IconTile icon={MonitorSmartphone} color="indigo" size="lg" />} title={st.web_installed ? "Remote desktop stopped" : "See your other screens here"}
              text={st.web_installed ? st.problem || "Repairing sets it up again." : "spillup installs Sunshine and Moonlight, and pairs your machines by itself."}
              action={localDashboard ? <Button size="lg" isPending={pending === "setup"} onPress={setUp}>{st.web_installed ? "Repair" : "Set Up"}</Button> : undefined} />
          ) : !hosts.length ? (
            <Empty icon={<IconTile icon={MonitorSmartphone} color="gray" size="lg" />} title="No other desktops yet" text="Set up remote desktop on another machine, and it appears here by itself."
              action={<Button size="lg" isPending={pending === "sync"} icon={<Link2 />} onPress={pair}>Look Now</Button>} />
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
              {hosts.map(h => {
                const machine = all.find(m => m.name === h.machine);
                return <HostCard key={h.id} host={h} machine={machine} pairing={pending === "sync"} onPair={pair}
                  onStart={(appId, title) => onStart({ host: h, machine: h.machine || h.name, target: machine?.is_self ? null : h.machine ?? null, appId, title })} />;
              })}
            </div>
          )}
    </>
  );
}

function Empty({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return <div className="pane min-h-[50dvh]">{icon}<h2 className="mt-1">{title}</h2><p>{text}</p>{action ? <div className="mt-2">{action}</div> : null}</div>;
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
        {machine && online ? <BatteryOf target={targetOf(machine)} /> : null}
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
          </> : apps.loading ? <span role="status" className="waiting text-[14px]"><Spinner size={16} />Reading its apps…</span> : <span className="text-[13px] text-muted">{apps.error ? "Its app list didn’t load. Trying again…" : "Sunshine publishes no apps there."}</span>}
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
      <GlassPopoverTrigger aria-label="Pair the Moonlight app" className="!h-11 w-11 !px-0 lg:!h-9 lg:w-9 [&_svg]:!size-[19px] lg:[&_svg]:!size-4"><Hash /></GlassPopoverTrigger>
      <GlassPopoverContent over="edge" align="end"><InBar.Provider value={false}>
        <GlassPopoverTitle>Pair the Moonlight app</GlassPopoverTitle>
        <GlassPopoverDescription>Type the four digits it shows.</GlassPopoverDescription>
        <div className="flex items-center justify-between gap-2 px-1 text-[13px]"><span>Machine</span>
          <ChoiceMenu label="Machine" value={machine.name} onChange={setName} options={machines.map(m => ({ id: m.name, label: m.name }))} /></div>
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={4} placeholder="0000" aria-label="Moonlight’s PIN" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ""))}
          onKeyDown={e => { if (e.key === "Enter" && pin.length === 4) void pair(); }} className="field text-center font-mono text-[20px] tracking-[0.4em]" />
        <div className="flex gap-2"><GlassPopoverClose>Cancel</GlassPopoverClose><Button size="md" className="flex-1" isDisabled={pin.length !== 4} isPending={pending === "pin"} onPress={pair}>Pair</Button></div>
      </InBar.Provider></GlassPopoverContent>
    </GlassPopover>
  );
}
