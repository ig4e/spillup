import { Sections } from "../components/Sections";
import { PageBar } from "../components/PageBar";
import { BatteryOf } from "../components/Battery";
import { Button } from "../components/Button";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { Activity, ArrowRightLeft, Copy, Crown, FolderOpen, History, KeyRound, MonitorPlay, ShieldCheck, Smartphone, SquareTerminal, Sun, Tablet } from "lucide-react";
import { useOverview } from "../lib/overview";
import { useConfirm } from "../components/Confirm";
import { Dot, Group, GroupSkeleton, IconTile, Problem, Row, osName } from "../components/ui";
import { copyText } from "../lib/clipboard";
import { targetOf, useFleet } from "../lib/fleet";
import { mobilePeer, timeLeft } from "../lib/t3";
import { toast } from "../lib/toast";
import { OsTile } from "../components/brand";
import { api, setRemote } from "../lib/api";
import { relative } from "../lib/format";
import { navigate, useAction, useQuery } from "../lib/hooks";
import type { Machine } from "../lib/types";

export function MachinesPage() {
  const machines = useQuery(api.localManagedMachines, 15000);
  const everything = useQuery(api.machines, 15000);
  const overview = useOverview();
  const { run } = useAction();
  const { ask, dialog } = useConfirm();

  const all = machines.data?.machines ?? [];
  // A machine that only uses the accounts asks one that may move them, instead of sending you there.
  const here = !!overview.data?.can_manage && !!overview.data.service;
  const helper = all.find(m => !m.is_self && m.online && !m.expired && (m.hold === "hub" || m.hold === "standby"));
  const via = here ? null : helper?.name ?? null;
  const canManage = (here || !!helper) && !machines.refreshError;
  const phones = (everything.data?.machines ?? []).filter(m => m.yours && mobilePeer(m));
  const holders = all.filter((m) => m.hold === "hub" || m.hold === "standby");
  const main = all.find((m) => m.hold === "hub");
  const refresh = () => Promise.all([machines.reload(), overview.reload()]);

  const makeMain = (m: Machine) =>
    ask({
      title: `Make “${m.name}” the main machine?`,
      status: "accent",
      confirm: "Make Main",
      body: (
        <>
          {m.name} will hold your accounts whenever it’s on.
          {main && main.name !== m.name ? ` ${main.name} becomes a standby and takes over only while ${m.name} is off.` : ""} The accounts
          move between requests, so nothing running is cut off and nobody is logged out.
        </>
      ),
      run: () => run("main", () => api.makeMain(m.name, via), refresh),
    });

  const moveHere = (m: Machine) =>
    ask({
      title: `Move the accounts to “${m.name}” now?`,
      status: "warning",
      confirm: "Move Accounts",
      body: (
        <>
          Running requests finish first, up to two minutes, then {m.name} takes over.
          {m.hold === "standby" && main?.online
            ? ` Because ${main.name} is still the main machine, the accounts return to it once ${m.name} is idle. To keep them on ${m.name}, make it the main machine.`
            : ""}
        </>
      ),
      run: () => run("handoff", () => api.handoff(m.name, via), refresh),
    });

  return (
    <>
      <PageBar title="Devices" actions={<Button variant="secondary" icon={<Smartphone />} onPress={() => navigate("/t3?link=1")}>Link a Phone</Button>} />

      {machines.error || machines.data?.problem ? (
        <Problem title="Your machines didn’t answer" action={<Button variant="secondary" onPress={machines.reload}>Try Again</Button>}>{machines.error?.message ?? machines.data?.problem}</Problem>
      ) : null}

      <Sections page="machines" items={[
        { id: "computers", title: "Computers", node: machines.loading && !machines.data ? (
        <GroupSkeleton rows={4} />
      ) : machines.data ? (
        <Group title="Computers">
          {all.map((m) => (
            <DeviceRow key={m.name} m={m} canManage={canManage} onMakeMain={() => makeMain(m)} onMoveHere={() => moveHere(m)} onWake={() => void run("wake", () => api.wake(m.name))} />
          ))}
        </Group>
      ) : null },
        { id: "phones", title: "Phones & Tablets", node: <Phones phones={phones} machines={all} loading={everything.loading} /> },
        { id: "accounts", title: "Accounts", node: <Group
        title="Accounts"
        footer={machines.data && overview.data && !canManage ? "Can be changed while the main machine or a standby is on." : undefined}
      >
        <Row
          icon={<IconTile icon={Crown} color="yellow" />}
          title="Main machine"
          accessory={holders.length ? <ChoiceMenu label="Main machine" value={main?.name ?? ""} disabled={!canManage || holders.length < 2} options={holders.map(m => ({ id: m.name, label: m.name }))}
            onChange={name => { const m = holders.find(h => h.name === name); if (m) makeMain(m); }} /> : undefined}
          busy={machines.loading}
        />
      </Group> },
        { id: "more", title: "Activity and History", node: <Group>
        <Row icon={<IconTile icon={Activity} color="teal" />} title="Activity" to="/activity" />
        <Row icon={<IconTile icon={History} color="indigo" />} title="History" to="/history" />
      </Group> },
      ]} />
      {dialog}
    </>
  );
}

function DeviceRow({ m, canManage, onMakeMain, onMoveHere, onWake }: { m: Machine; canManage: boolean; onWake: () => void; onMakeMain: () => void; onMoveHere: () => void }) {
  const canHold = m.hold === "hub" || m.hold === "standby";
  const on = m.online && !m.expired;
  const status = m.expired ? "Login expired" : m.online ? "Online" : `Seen ${relative(m.last_seen)}`;
  const at = encodeURIComponent(m.name);
  const show = (path: string) => { setRemote(m.is_self ? null : m.name); navigate(path); };
  return (
    <Row
      icon={<OsTile os={m.os} dim={!m.online} />}
      title={<>{m.name}{m.is_self ? <span className="ml-2 text-[13px] text-muted lg:text-[12px]">This machine</span> : null}</>}
      subtitle={<><Dot tone={m.expired ? "danger" : m.online ? "success" : "muted"} className="mr-1.5 !size-[7px] align-[1px]" />{[status, osName(m.os), m.hold === "hub" ? "Main" : m.hold === "standby" ? "Standby" : ""].filter(Boolean).join(" · ")}</>}
      value={on ? <span className="flex items-center gap-3">{m.leading ? <KeyRound className="size-4" aria-label="Holds the accounts" /> : null}<BatteryOf target={targetOf(m)} /></span> : undefined}
      accessory={<ActionMenu label={`Actions for ${m.name}`} actions={[
        on && !m.is_self && { id: "desktop", label: "Remote Desktop", icon: <MonitorPlay />, onSelect: () => navigate(`/desktop?on=${at}`) },
        on && { id: "terminal", label: "Terminal", icon: <SquareTerminal />, onSelect: () => navigate(`/terminal?on=${at}`) },
        on && { id: "files", label: "Files", icon: <FolderOpen />, onSelect: () => navigate(`/files?on=${at}`) },
        on && { id: "activity", label: "Activity", icon: <Activity />, onSelect: () => navigate(`/activity?on=${at}`) },
        on && { id: "security", label: "Security", icon: <ShieldCheck />, onSelect: () => show("/security") },
        !!m.can_wake && { id: "wake", label: "Wake", icon: <Sun />, onSelect: onWake },
        !!m.ip && { id: "copy", label: "Copy Address", icon: <Copy />, onSelect: () => void copyText(m.ip!).then(ok => ok && toast.success(`Copied ${m.ip}.`)) },
        !!m.expired && { id: "login", label: "Renew Tailscale Login", icon: <KeyRound />, onSelect: () => window.open(`https://login.tailscale.com/admin/machines/${m.ip}`, "_blank", "noopener") },
        canManage && canHold && m.hold !== "hub" && { id: "main", label: "Make Main Machine", icon: <Crown />, onSelect: onMakeMain },
        canManage && canHold && !m.leading && on && { id: "move", label: "Move Accounts Here", icon: <ArrowRightLeft />, onSelect: onMoveHere },
      ]} />}
    />
  );
}

/** Your phones and tablets: devices of the fleet in their own right, with what each one reaches. */
function Phones({ phones, machines, loading }: { phones: Machine[]; machines: Machine[]; loading: boolean }) {
  const on = machines.filter(m => m.online && !m.expired);
  const links = useFleet(on, api.t3LinksOf, 60_000);
  if (!phones.length) return loading ? <GroupSkeleton rows={1} /> : (
    <Group title="Phones & Tablets" footer="Sign in to Tailscale on your phone to see it here.">
      <Row icon={<IconTile icon={Smartphone} color="blue" />} title="Open spillup on your phone" tone="accent" to="/settings" />
    </Group>
  );
  return (
    <Group title="Phones & Tablets">
      {phones.map(p => {
        const linked = links.rows.flatMap(r => {
          const best = r.data?.clients.filter(c => c.device === p.name).sort((a, b) => b.expires.localeCompare(a.expires))[0];
          return best ? [{ machine: r.machine.name, left: timeLeft(best.expires) }] : [];
        });
        const known = links.rows.some(r => r.data);
        const missing = linked.length < on.length;
        const worst = linked.find(l => l.left.tone !== "success");
        return <Row key={p.name} icon={<IconTile icon={/ipad/i.test(p.os ?? "") ? Tablet : Smartphone} color={p.online ? "blue" : "gray"} />} title={p.name}
          subtitle={<><Dot tone={p.online ? "success" : "muted"} className="mr-1.5 !size-[7px] align-[1px]" />{[p.online ? "Online" : `Seen ${relative(p.last_seen)}`, known && (linked.length ? `T3 on ${linked.length} of ${on.length}` : "Not in T3")].filter(Boolean).join(" · ")}</>}
          value={worst ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Dot tone={worst.left.tone} />{worst.left.text.replace(/ left$/, "")}</span> : undefined}
          accessory={known && missing ? <Button variant="secondary" onPress={() => navigate("/t3?link=1")}>Link</Button> : undefined} />;
      })}
    </Group>
  );
}
