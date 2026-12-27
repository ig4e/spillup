import { Lock, Moon, Power, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useConfirm } from "../components/Confirm";
import { ActionMenu } from "../components/Menu";
import { MachineStrip } from "../components/activity/MachineStrip";
import { Metrics, type Metric } from "../components/activity/Metrics";
import { Processes } from "../components/activity/Processes";
import { Sections } from "../components/Sections";
import { PageBar } from "../components/PageBar";
import { Group, GroupSkeleton, Row } from "../components/ui";
import { api } from "../lib/api";
import { targetOf, useOnlineMachines } from "../lib/fleet";
import { useAction, useQuery } from "../lib/hooks";
import type { Machine, PowerAction } from "../lib/types";

/** What every machine is doing now, and the programs doing it. */
export function ActivityPage() {
  const fleet = useOnlineMachines();
  const [picked, setPicked] = useState("");
  const machine = fleet.machines.find(m => m.name === picked) ?? fleet.machines.find(m => m.is_self) ?? fleet.machines[0];
  return <>
    <PageBar title="Activity" actions={machine ? <PowerMenu machine={machine} /> : undefined} />
    {machine ? <>
      <MachineStrip machines={fleet.machines} picked={machine.name} onPick={setPicked} />
      <MachineActivity key={machine.name} machine={machine} />
    </> : fleet.loading ? <Waiting /> : <Group><Row title="No machine is on right now" subtitle={fleet.error?.message} /></Group>}
  </>;
}

/** The page's own shape while the machines are found, so nothing moves when they are. */
const Waiting = () => <>
  <div className="machine-strip" aria-hidden><div className="machine-card" /><div className="machine-card" /></div>
  <Metrics metric="cpu" onPick={() => {}} />
  <GroupSkeleton rows={10} />
</>;

function MachineActivity({ machine }: { machine: Machine }) {
  const target = targetOf(machine);
  const stats = useQuery(api.processesOf(target), 3000);
  const [metric, setMetric] = useState<Metric>("cpu");
  if (stats.error) return <Group><Row wrap title={`${machine.name} didn’t send its readings`} subtitle={stats.error.message} /></Group>;
  return <Sections page="activity" items={[
    { id: "load", title: "Load", node: <Metrics stats={stats.data} metric={metric} onPick={setMetric} /> },
    { id: "programs", title: "Programs", node: <Processes stats={stats.data} machine={machine.name} target={target} metric={metric} live={!stats.refreshError} /> },
  ]} />;
}

const questions: Record<Exclude<PowerAction, "lock">, { title: (name: string) => string; body: string; confirm: string }> = {
  sleep: { title: name => `Put ${name} to sleep?`, body: "It can’t be reached until someone wakes it there.", confirm: "Sleep" },
  restart: { title: name => `Restart ${name}?`, body: "Everything open on it closes, and unsaved work is lost. If it holds the accounts, a standby takes over until it’s back.", confirm: "Restart" },
  shutdown: { title: name => `Shut down ${name}?`, body: "Everything open on it closes, and unsaved work is lost. Someone has to turn it on again there.", confirm: "Shut Down" },
};

function PowerMenu({ machine }: { machine: Machine }) {
  const { run } = useAction();
  const { ask, dialog } = useConfirm();
  const does = (action: PowerAction) => run(action, () => api.power(targetOf(machine), action));
  const sure = (action: Exclude<PowerAction, "lock">) => () => {
    const q = questions[action];
    ask({ title: q.title(machine.name), body: q.body, confirm: q.confirm, run: () => does(action) });
  };
  return <>
    <ActionMenu label={`Power of ${machine.name}`} icon={<Power />} actions={[
      { id: "lock", label: "Lock Screen", icon: <Lock />, onSelect: () => void does("lock") },
      { id: "sleep", label: "Sleep…", icon: <Moon />, onSelect: sure("sleep") },
      { id: "restart", label: "Restart…", icon: <RotateCcw />, onSelect: sure("restart") },
      { id: "shutdown", label: "Shut Down…", icon: <Power />, destructive: true, onSelect: sure("shutdown") },
    ]} />
    {dialog}
  </>;
}
