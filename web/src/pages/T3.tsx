import { Bot, Laptop, Link2, LogOut, MonitorPlay, Power, RefreshCw, Share2, Smartphone, Tablet, Unlink, Wrench, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useConfirm } from "../components/Confirm";
import { BrandTile, OsTile } from "../components/brand";
import { Button } from "../components/Button";
import { LinkPhone, type Linkable } from "../components/LinkPhone";
import { LinkTree } from "../components/LinkTree";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { LoadingRow } from "../components/Progress";
import { Dot, Group, GroupSkeleton, IconTile, LargeTitle, Row } from "../components/ui";
import { api, localDashboard } from "../lib/api";
import { targetOf, useFleet, useOnlineMachines, type OnMachine } from "../lib/fleet";
import { relative } from "../lib/format";
import { navigate, useAction, useParam } from "../lib/hooks";
import { timeLeft } from "../lib/t3";
import type { T3Client, T3Links, T3Startup, T3State } from "../lib/types";

const kinds: Record<T3Client["kind"], { icon: LucideIcon; name: string }> = {
  phone: { icon: Smartphone, name: "Phone" }, tablet: { icon: Tablet, name: "Tablet" }, desktop: { icon: Laptop, name: "Desktop app" }, agents: { icon: Bot, name: "Agents" },
};

const startups: { id: T3Startup; label: string }[] = [
  { id: "service", label: "In the Background" }, { id: "app", label: "Open the App" }, { id: "off", label: "Only by Hand" },
];

/** T3 Code on every machine at once: who is linked, until when, and how each one starts. */
export function T3Page() {
  const fleet = useOnlineMachines();
  const states = useFleet(fleet.machines, api.t3Of, 20_000);
  const links = useFleet(fleet.machines, api.t3LinksOf, 30_000);
  const { pending, run } = useAction();
  const { ask, dialog } = useConfirm();
  const wanted = useParam("link");
  const [linking, setLinking] = useState(false);
  useEffect(() => { if (wanted) { setLinking(true); navigate("/t3"); } }, [wanted]);
  const reload = async () => { await Promise.all([states.reload(), links.reload()]); };

  const linkable: Linkable[] = states.rows.flatMap(({ machine, data }) => data?.installed && data.address ? [{ machine, address: data.address }] : []);
  const reading = fleet.loading || links.rows.some(r => r.loading);
  const known = links.rows.filter(r => r.data);
  const ending = known.flatMap(r => r.data!.clients.filter(c => c.kind !== "agents" && timeLeft(c.expires).tone !== "success"));

  return (
    <>
      <LargeTitle title="T3 Code" actions={<Button isDisabled={!linkable.length} icon={<Smartphone />} onPress={() => setLinking(true)}>Link a Phone</Button>} />
      <LinkPhone open={linking && linkable.length > 0} machines={linkable} onClose={() => { setLinking(false); void reload(); }} onLinked={() => void links.reload()} />

      <Group title="Links" footer={ending.length ? "Orange links end soon. Opening T3 Code on that device starts their 30 days again." : "Each link lasts 30 days, and starts again whenever it’s used."}>
        {known.length ? <LinkTree rows={known} /> : reading ? <LoadingRow>Asking every machine who is linked…</LoadingRow> : <Row title="No links yet" />}
        <Row icon={<IconTile icon={Link2} color="blue" />} title="Link every machine’s agents" subtitle="spillup also does this by itself every few minutes" tone="accent" busy={pending === "sync"}
          onPress={pending ? undefined : () => run("sync", api.t3Sync, reload)} />
      </Group>

      {fleet.loading ? <GroupSkeleton rows={3} /> : states.rows.map((row, i) => (
        <MachineGroup key={row.machine.name} state={row} links={links.rows[i]} reload={reload}
          confirmStop={(title, body, confirm, change) => ask({ title, body, confirm, run: change })} />
      ))}
      {dialog}
    </>
  );
}

function MachineGroup({ state, links, reload, confirmStop }: {
  state: OnMachine<T3State>; links: OnMachine<T3Links>; reload: () => Promise<void>;
  confirmStop: (title: string, body: string, confirm: string, change: () => Promise<unknown>) => void;
}) {
  const { machine, data } = state;
  const target = targetOf(machine);
  const { pending, run } = useAction();
  const setUp = () => run("setup", () => api.t3SetupOn(target), reload);
  const changeStart = (to: T3Startup) => {
    const change = () => run("startup", () => api.t3StartupOn(target, to), reload);
    if (data?.startup === "service" && to !== "service") confirmStop(`Stop T3 Code in the background on ${machine.name}?`, "Agents running there now are stopped. Your projects and threads stay.", "Stop It", change);
    else void change();
  };
  const connectDesktop = () => run("desktop", async () => {
    const { link } = await api.t3Desktop(machine.name);
    if (!link.startsWith("t3code://pair?")) throw new Error("That machine returned a link T3 Code can’t open.");
    window.location.assign(link);
    return { message: `Confirm ${machine.name} in T3 Code to add it to your machine picker.` };
  });

  return (
    <Group title={<span className="flex items-center gap-2"><OsTile os={machine.os} size="sm" /> {machine.name}{machine.is_self ? <span className="font-normal text-muted">This machine</span> : null}</span>}>
      {!data ? state.error ? <Row title="T3 Code didn’t answer" subtitle={state.error.message} /> : <LoadingRow>Asking {machine.name}…</LoadingRow>
        : !data.installed ? (
          <Row icon={<BrandTile brand="t3" icon={Share2} dim />} title={pending === "setup" ? "Setting up T3 Code…" : "Set Up T3 Code"} subtitle="Installs its command line and links it to your other machines" tone="accent" busy={pending === "setup"} onPress={pending ? undefined : setUp} />
        ) : <>
          {data.network_access === false || data.awaits_restart ? (
            <Row icon={<IconTile icon={Wrench} color="orange" />} title={data.awaits_restart ? "Reopen T3 Code to finish" : "Other machines can’t reach it"}
              subtitle={data.awaits_restart ? "Network access is on and starts with the app" : "Its app answers only this machine"}
              accessory={data.awaits_restart ? undefined : <Button isPending={pending === "setup"} onPress={setUp}>Fix</Button>} />
          ) : null}
          <Row icon={<IconTile icon={Power} color="green" />} title="Starts" accessory={data.startup ? (<span className="flex items-center gap-2">
            <ChoiceMenu label={`How T3 Code starts on ${machine.name}`} value={data.startup} disabled={!!pending} onChange={changeStart}
              options={data.has_app ? startups : startups.filter(s => s.id !== "app")} />
            <ActionMenu label={`More for ${machine.name}`} actions={[{ id: "setup", label: "Set Up Again", icon: <RefreshCw />, onSelect: () => void setUp() }]} /></span>) : undefined} busy={pending === "startup"} />
          {localDashboard && target ? <Row icon={<IconTile icon={MonitorPlay} color="indigo" />} title="Add to this computer’s T3 Code" tone="accent" busy={pending === "desktop"} onPress={pending ? undefined : connectDesktop} /> : null}
          <Clients links={links} target={target} reload={reload} />
        </>}
    </Group>
  );
}

function Clients({ links, target, reload }: { links: OnMachine<T3Links>; target: string | null; reload: () => Promise<void> }) {
  const { pending, run } = useAction();
  if (!links.data) return links.error ? <Row title="Links unavailable" subtitle={links.error.message} /> : <LoadingRow>Reading links…</LoadingRow>;
  const { clients, links: outgoing, codes } = links.data;
  return <>
    {outgoing.map(l => {
      const left = l.status === "expired" ? { text: "Ended", tone: "danger" as const } : timeLeft(l.expires);
      return <Row key={l.environment_id} icon={<IconTile icon={Bot} color="purple" />} title={`Agents work on ${l.device ?? l.label}`}
        subtitle={l.last_used ? `Last used ${relative(l.last_used)}` : undefined}
        value={<Left {...left} />} busy={pending === l.environment_id}
        accessory={<ActionMenu label={`Link to ${l.device ?? l.label}`} actions={[
          { id: "unlink", label: "Unlink", icon: <Unlink />, destructive: true, onSelect: () => void run(l.environment_id, () => api.t3Unlink(target, l.environment_id), reload) }]} />} />;
    })}
    {clients.map(c => {
      const kind = kinds[c.kind];
      return <Row key={c.id} icon={<IconTile icon={kind.icon} color="blue" />} title={c.device ?? c.label ?? kind.name}
        subtitle={[kind.name, c.connected ? "connected now" : c.last_used ? `last used ${relative(c.last_used)}` : `since ${relative(c.since)}`].join(" · ")}
        value={<Left {...timeLeft(c.expires)} />} busy={pending === c.id}
        accessory={<ActionMenu label={`Access of ${c.device ?? c.label ?? kind.name}`} actions={[
          { id: "out", label: "Sign Out", icon: <LogOut />, destructive: true, onSelect: () => void run(c.id, () => api.t3Revoke(target, c.id), reload) }]} />} />;
    })}
    {codes.length ? <Row title={`${codes.length} unused pairing code${codes.length === 1 ? "" : "s"}`} subtitle="They stop working by themselves" value={<Left {...timeLeft(codes[0].expires)} />} /> : null}
    {!clients.length && !outgoing.length ? <Row title={<span className="text-muted">Nothing is linked to it yet</span>} /> : null}
  </>;
}

const Left = ({ text, tone }: { text: string; tone: "success" | "warning" | "danger" }) => <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums"><Dot tone={tone} />{text}</span>;
