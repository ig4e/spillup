import { Button } from "../components/Button";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { Activity, AppWindow, ArrowRightLeft, Copy, Crown, FolderOpen, KeyRound, MonitorPlay, Plus, ShieldCheck, Smartphone, SquareTerminal, Tablet } from "lucide-react";
import { useOverview } from "../App";
import { useConfirm } from "../components/Confirm";
import { Dot, Group, GroupSkeleton, IconTile, LargeTitle, Row, holdName, osName } from "../components/ui";
import { copyText } from "../lib/clipboard";
import { useFleet } from "../lib/fleet";
import { mobilePeer, timeLeft } from "../lib/t3";
import { toast } from "../lib/toast";
import { OsTile } from "../components/brand";
import { Resources } from "../components/Resources";
import { HealthTimeline } from "../components/HealthTimeline";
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
      <LargeTitle title="Devices" actions={<Button icon={<Plus />} onPress={() => navigate("/t3?link=1")}>Link a Phone</Button>} />

      {machines.error || machines.data?.problem ? (
        <Group><Row title="Your machines didn’t answer" subtitle={machines.error?.message ?? machines.data?.problem} accessory={<Button variant="secondary" onPress={machines.reload}>Try Again</Button>} /></Group>
      ) : null}

      <Group
        footer={
          !machines.data || !overview.data ? undefined
            : overview.refreshError || machines.refreshError ? "Showing the last available machine list."
            : !canManage
            ? "The main machine can be changed while it, or a standby, is on."
            : holders.length < 2
              ? "To choose between machines, set up another one as a standby: install spillup there and it joins by itself."
              : "Standbys take over when the main machine goes offline."
        }
      >
        <Row
          icon={<IconTile icon={Crown} color="yellow" />}
          title="Main machine"
          accessory={holders.length ? <ChoiceMenu label="Main machine" value={main?.name ?? ""} disabled={!canManage || holders.length < 2} options={holders.map(m => ({ id: m.name, label: m.name }))}
            onChange={name => { const m = holders.find(h => h.name === name); if (m) makeMain(m); }} /> : undefined}
          busy={machines.loading}
        />
      </Group>

      {machines.data ? <Resources machines={all} /> : null}
      {machines.data ? (
        <Group>
          <Row icon={<IconTile icon={Activity} color="teal" />} title="Activity" subtitle="Every machine's CPU, memory, disk, network and programs, live" to="/activity" />
        </Group>
      ) : null}

      {machines.loading && !machines.data ? (
        <GroupSkeleton rows={4} />
      ) : machines.data ? (
        <Group title="Computers">
          {all.map((m) => (
            <DeviceRow key={m.name} m={m} canManage={canManage} onMakeMain={() => makeMain(m)} onMoveHere={() => moveHere(m)} />
          ))}
        </Group>
      ) : null}
      <Phones phones={phones} machines={all} loading={everything.loading} />
      <HealthTimeline />
      {dialog}
    </>
  );
}

function DeviceRow({ m, canManage, onMakeMain, onMoveHere }: { m: Machine; canManage: boolean; onMakeMain: () => void; onMoveHere: () => void }) {
  const canHold = m.hold === "hub" || m.hold === "standby";
  const on = m.online && !m.expired;
  const status = m.expired ? "Tailscale login expired" : m.online ? "Online" : `Offline · seen ${relative(m.last_seen)}`;
  const at = encodeURIComponent(m.name);
  const show = (path: string) => { setRemote(m.is_self ? null : m.name); navigate(path); };
  return (
    <Row
      icon={<OsTile os={m.os} dim={!m.online} />}
      title={<span className="flex flex-wrap items-center gap-x-2"><span className="min-w-0 break-all font-medium">{m.name}</span>{m.is_self ? <span className="text-xs text-muted">This machine</span> : null}</span>}
      subtitle={<span className="flex flex-wrap items-center gap-x-1.5"><Dot tone={m.expired ? "danger" : m.online ? "success" : "muted"} className="size-1.5" />{status} · {osName(m.os)}</span>}
      value={<span className="flex items-center gap-1.5">{m.leading ? <span className="flex items-center gap-1 text-success"><KeyRound className="size-3.5" /> Accounts</span> : null}{m.hold ? <span>{holdName[m.hold]}</span> : null}</span>}
      accessory={<ActionMenu label={`Actions for ${m.name}`} actions={[
        on && !m.is_self && { id: "desktop", label: "Remote Desktop", icon: <MonitorPlay />, onSelect: () => navigate(`/desktop?on=${at}`) },
        on && { id: "terminal", label: "Terminal", icon: <SquareTerminal />, onSelect: () => navigate(`/terminal?on=${at}`) },
        on && { id: "files", label: "Files", icon: <FolderOpen />, onSelect: () => navigate(`/files?on=${at}`) },
        on && { id: "home", label: "Its Home Page", icon: <AppWindow />, onSelect: () => show("/") },
        on && { id: "security", label: "Security", icon: <ShieldCheck />, onSelect: () => show("/security") },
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
    <Group title="Phones & tablets" footer="Install Tailscale on your phone and sign in with your account. It then appears here.">
      <Row icon={<IconTile icon={Smartphone} color="blue" />} title="Open spillup on your phone" tone="accent" to="/settings" />
    </Group>
  );
  return (
    <Group title="Phones & tablets">
      {phones.map(p => {
        const linked = links.rows.flatMap(r => {
          const best = r.data?.clients.filter(c => c.device === p.name).sort((a, b) => b.expires.localeCompare(a.expires))[0];
          return best ? [{ machine: r.machine.name, left: timeLeft(best.expires) }] : [];
        });
        const known = links.rows.some(r => r.data);
        const missing = linked.length < on.length;
        const worst = linked.find(l => l.left.tone !== "success");
        return <Row key={p.name} icon={<IconTile icon={/ipad/i.test(p.os ?? "") ? Tablet : Smartphone} color={p.online ? "blue" : "gray"} />} title={p.name}
          subtitle={<span className="flex flex-wrap items-center gap-x-1.5"><Dot tone={p.online ? "success" : "muted"} className="size-1.5" />{p.online ? "Online" : `Seen ${relative(p.last_seen)}`} · {osName(p.os)}</span>}
          value={!known ? undefined : linked.length ? `T3 Code on ${linked.length} of ${on.length}${worst ? ` · ${worst.machine}: ${worst.left.text}` : ""}` : "Not linked to T3 Code"}
          accessory={known && missing ? <Button variant="secondary" onPress={() => navigate("/t3?link=1")}>Link</Button> : undefined} />;
      })}
    </Group>
  );
}
