import { ClipboardList, Folder, KeyRound, LayoutDashboard, MonitorPlay, ShieldCheck, SlidersHorizontal, SquareTerminal, UserX, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/Button";
import { capabilityName } from "../components/Approval";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { SSHGroup } from "../components/SSH";
import { KeysGroup } from "../components/Keys";
import { Group, GroupSkeleton, IconTile, LargeTitle, Row, type Tint } from "../components/ui";
import { api } from "../lib/api";
import { relative } from "../lib/format";
import { useAction, useQuery, useRemote } from "../lib/hooks";
import type { AccessMode, Capability } from "../lib/types";

const modes: { id: AccessMode; label: string }[] = [
  { id: "trust", label: "Always Allow" }, { id: "local", label: "On This Network" }, { id: "once", label: "Ask Once" }, { id: "always", label: "Ask Every Time" }, { id: "off", label: "Off" },
];
const meaning: Record<AccessMode, string> = {
  trust: "Any device on your Tailscale account",
  local: "Your devices on the same Wi-Fi or LAN; asks for the others",
  once: "Asks the first time, then remembers the device",
  always: "Asks on every visit, for as long as it’s used",
  off: "Nobody, not even here",
};
const things: { id: Capability; icon: LucideIcon; color: Tint; title: string; noOff?: boolean }[] = [
  { id: "dashboard", icon: LayoutDashboard, color: "blue", title: "See this dashboard" },
  { id: "control", icon: SlidersHorizontal, color: "gray", title: "Change settings" },
  { id: "terminal", icon: SquareTerminal, color: "graphite", title: "Open terminals" },
  { id: "files", icon: Folder, color: "blue", title: "Browse and send files" },
  { id: "desktop", icon: MonitorPlay, color: "indigo", title: "Control the screen" },
  { id: "clipboard", icon: ClipboardList, color: "orange", title: "Use the clipboard" },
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
      <LargeTitle title="Security" />
      {!state ? door.error ? <Group><Row title="Security settings didn’t open" subtitle={door.error.message} /></Group> : <GroupSkeleton rows={6} /> : <>
        {state.editable ? (
          <Group title="All at once" footer="Only devices signed in to your own Tailscale account ever get this far. When spillup asks, the question appears on this computer’s screen.">
            <Row icon={<IconTile icon={ShieldCheck} color="green" />} title="Your other devices" subtitle={same ? meaning[same] : "Each of these has its own setting"} busy={pending === "all"}
              accessory={<ChoiceMenu label="For everything" value={(same ?? "mixed") as AccessMode} disabled={!!pending} options={same ? modes.filter(m => m.id !== "off") : [...modes.filter(m => m.id !== "off"), { id: "mixed" as AccessMode, label: "Mixed" }]}
                onChange={m => { if (all[m]) void set(all[m], "all"); }} />} />
          </Group>
        ) : null}
        <Group title={`What they may do on ${state.machine || remote || "this machine"}`} footer={state.editable ? undefined : `Change these on ${state.machine} itself: a machine’s door opens only from inside.`}>
          {things.map(t => (
            <Row key={t.id} icon={<IconTile icon={t.icon} color={t.color} />} title={t.title} subtitle={meaning[state.modes[t.id]]} busy={pending === t.id}
              accessory={state.editable ? <ChoiceMenu label={t.title} value={state.modes[t.id]} disabled={!!pending} options={modes} onChange={m => { setShown(t.id); void set({ [t.id]: m }, t.id); }} />
                : <span className="text-[13px] text-muted">{modes.find(m => m.id === state.modes[t.id])?.label}</span>} />
          ))}
        </Group>
        {state.editable && shown === "dashboard" && state.modes.dashboard === "off" ? <p role="status" className="-mt-4 mb-7 px-4 text-[13px] text-muted lg:px-1">Your phone can’t open this dashboard any more. Turn it back on here.</p> : null}
        {state.editable ? (
          <Group title="Allowed devices" footer={devices.length ? undefined : "Devices you allow with Ask Once appear here."}>
            {devices.length ? devices.map(d => {
              const theirs = state.remembered.filter(r => r.device === d);
              return <Row key={d} icon={<IconTile icon={KeyRound} color="green" />} title={d} busy={pending === d}
                subtitle={`${theirs.map(r => capabilityName[r.capability]).join(", ")} · since ${relative(theirs[0].since)}`}
                accessory={<ActionMenu label={`Access of ${d}`} actions={[{ id: "forget", label: "Forget This Device", icon: <UserX />, destructive: true, onSelect: () => void run(d, () => api.forgetDevice(d), door.reload) }]} />} />;
            }) : <Row title={<span className="text-muted">None yet</span>} />}
          </Group>
        ) : null}
        <SSHGroup />
        {state.editable ? <KeysGroup /> : null}
        {door.refreshError ? <div className="flex justify-center"><Button variant="secondary" onPress={door.reload}>Check Again</Button></div> : null}
      </>}
    </>
  );
}
