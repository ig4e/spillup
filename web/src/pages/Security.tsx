import { PageBar } from "../components/PageBar";
import { Sections } from "../components/Sections";
import { ClipboardList, Folder, KeyRound, LayoutDashboard, MonitorPlay, ShieldCheck, SlidersHorizontal, SquareTerminal, UserX, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/Button";
import { capabilityName } from "../components/Approval";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { SSHGroup } from "../components/SSH";
import { KeysGroup } from "../components/Keys";
import { Group, GroupSkeleton, IconTile, Row, type Tint } from "../components/ui";
import { api } from "../lib/api";
import { relative } from "../lib/format";
import { useAction, useQuery, useRemote } from "../lib/hooks";
import type { AccessMode, Capability } from "../lib/types";

const modes: { id: AccessMode; label: string }[] = [
  { id: "trust", label: "Always Allow" }, { id: "local", label: "On This Network" }, { id: "once", label: "Ask Once" }, { id: "always", label: "Ask Every Time" }, { id: "off", label: "Off" },
];
const things: { id: Capability; icon: LucideIcon; color: Tint; title: string; noOff?: boolean }[] = [
  { id: "dashboard", icon: LayoutDashboard, color: "blue", title: "Dashboard" },
  { id: "control", icon: SlidersHorizontal, color: "gray", title: "Settings" },
  { id: "terminal", icon: SquareTerminal, color: "graphite", title: "Terminal" },
  { id: "files", icon: Folder, color: "blue", title: "Files" },
  { id: "desktop", icon: MonitorPlay, color: "indigo", title: "Screen" },
  { id: "clipboard", icon: ClipboardList, color: "orange", title: "Clipboard" },
];
const all: Record<AccessMode, Record<Capability, AccessMode>> = Object.fromEntries(
  modes.map(m => [m.id, Object.fromEntries(things.map(t => [t.id, m.id]))])) as never;

/** What your other devices may do on this machine, and who was let in. */
export function SecurityPage() {
  const door = useQuery(api.access, 5000);
  const remote = useRemote();
  const { pending, run } = useAction();
  const [shown, setShown] = useState<Capability | null>(null);
  const state = door.data;
  const set = (change: Partial<Record<Capability, AccessMode>>, key: string) => run(key, () => api.setAccessModes(change), door.reload);
  const devices = [...new Set((state?.remembered ?? []).map(r => r.device))];
  const same = state && things.every(t => state.modes[t.id] === state.modes.dashboard) ? state.modes.dashboard : undefined;

  return (
    <>
      <PageBar title="Security" />
      {!state ? door.error ? <Group><Row wrap title="Security settings didn’t open" subtitle={door.error.message} /></Group> : <GroupSkeleton rows={6} /> : <>
        <Sections page="security" items={[
          state.editable && { id: "all", title: "All Access", node: <Group footer="Questions appear on this computer’s screen.">
            <Row icon={<IconTile icon={ShieldCheck} color="green" />} title="All Access" busy={pending === "all"}
              accessory={<ChoiceMenu label="For everything" value={(same ?? "mixed") as AccessMode} disabled={!!pending} options={same ? modes.filter(m => m.id !== "off") : [...modes.filter(m => m.id !== "off"), { id: "mixed" as AccessMode, label: "Mixed" }]}
                onChange={m => { if (all[m]) void set(all[m], "all"); }} />} />
          </Group> },
          { id: "each", title: "Your Devices Can Use", node: <><Group title="Your Devices Can Use" footer={state.editable ? undefined : `Change these on ${state.machine || remote} itself.`}>
          {things.map(t => (
            <Row key={t.id} icon={<IconTile icon={t.icon} color={t.color} />} title={t.title} busy={pending === t.id}
              accessory={state.editable ? <ChoiceMenu label={t.title} value={state.modes[t.id]} disabled={!!pending} options={modes} onChange={m => { setShown(t.id); void set({ [t.id]: m }, t.id); }} />
                : <span className="text-[13px] text-muted">{modes.find(m => m.id === state.modes[t.id])?.label}</span>} />
          ))}
        </Group>{state.editable && shown === "dashboard" && state.modes.dashboard === "off" ? <p role="status" className="-mt-4 mb-7 px-4 text-[13px] text-muted lg:px-1">Your phone can’t open this dashboard any more. Turn it back on here.</p> : null}</> },
          state.editable && { id: "allowed", title: "Allowed Devices", node: <Group title="Allowed Devices">
            {devices.length ? devices.map(d => {
              const theirs = state.remembered.filter(r => r.device === d);
              return <Row key={d} icon={<IconTile icon={KeyRound} color="green" />} title={d} busy={pending === d}
                subtitle={`${theirs.map(r => capabilityName[r.capability]).join(", ")} · since ${relative(theirs[0].since)}`}
                accessory={<ActionMenu label={`Access of ${d}`} actions={[{ id: "forget", label: "Forget This Device", icon: <UserX />, destructive: true, onSelect: () => void run(d, () => api.forgetDevice(d), door.reload) }]} />} />;
            }) : <Row title={<span className="text-muted">None yet</span>} />}
          </Group> },
          { id: "ssh", title: "SSH", node: <SSHGroup /> },
          state.editable && { id: "keys", title: "Keys", node: <KeysGroup /> },
        ]} />
        {door.refreshError ? <div className="flex justify-center"><Button variant="secondary" onPress={door.reload}>Check Again</Button></div> : null}
      </>}
    </>
  );
}
