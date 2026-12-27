import { Laptop } from "lucide-react";
import { useState } from "react";
import { ActivityHistory } from "../components/ActivityHistory";
import { HealthHistory } from "../components/HealthHistory";
import { ChoiceMenu } from "../components/Menu";
import { PageBar } from "../components/PageBar";
import { Sections } from "../components/Sections";
import { Group, GroupSkeleton, Row } from "../components/ui";
import { targetOf, useOnlineMachines } from "../lib/fleet";

/** What was done from dashboards on each machine, and when machines came and went. */
export function HistoryPage() {
  const fleet = useOnlineMachines();
  const [picked, setPicked] = useState("");
  const machine = fleet.machines.find(m => m.name === picked) ?? fleet.machines.find(m => m.is_self) ?? fleet.machines[0];
  return <>
    <PageBar title="History" actions={machine && fleet.machines.length > 1
      ? <ChoiceMenu label="Machine" icon={<Laptop />} value={machine.name} onChange={setPicked} options={fleet.machines.map(m => ({ id: m.name, label: m.name }))} /> : undefined} />
    <Sections page="history" items={[
      { id: "changes", title: "Changes", node: machine ? <ActivityHistory key={machine.name} machine={targetOf(machine)} /> : fleet.loading ? <GroupSkeleton rows={6} /> : <Group><Row title="No machine is on right now" /></Group> },
      { id: "machines", title: "Machines", node: <HealthHistory /> },
    ]} />
  </>;
}
