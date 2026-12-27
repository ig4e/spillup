import { Check, CircleX, Info, Laptop, Search } from "lucide-react";
import { useState } from "react";
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass/glass-button-group";
import { LinkTable } from "../components/activity/LinkTable";
import { MonitorFoot } from "../components/activity/MonitorFoot";
import { usePowerActions } from "../components/activity/PowerActions";
import { ProcessSheet } from "../components/activity/ProcessSheet";
import { ProcessTable, type Tab } from "../components/activity/ProcessTable";
import { ActionMenu, ChoiceMenu } from "../components/Menu";
import { PageBar } from "../components/PageBar";
import { LoadingPane } from "../components/Progress";
import { Swap } from "../components/Swap";
import { Segmented } from "../components/Segmented";
import { Problem } from "../components/ui";
import { api } from "../lib/api";
import { targetOf, useOnlineMachines } from "../lib/fleet";
import { useDesktop, useParam, useQuery } from "../lib/hooks";
import type { ProcessRow, View } from "../lib/processes";

const tabs: { id: Tab; label: string }[] = [{ id: "cpu", label: "CPU" }, { id: "memory", label: "Memory" }, { id: "disk", label: "Disk" }, { id: "network", label: "Network" }];
const views: { id: View; label: string }[] = [{ id: "all", label: "All Processes" }, { id: "mine", label: "My Processes" }, { id: "active", label: "Active Processes" }, { id: "grouped", label: "Grouped by Name" }];

/** Activity Monitor for any of your machines. */
export function ActivityPage() {
  const desktop = useDesktop();
  const fleet = useOnlineMachines();
  const [picked, setPicked] = useState(useParam("on") ?? "");
  const machine = fleet.machines.find(m => m.name === picked) ?? fleet.machines.find(m => m.is_self) ?? fleet.machines[0];
  const target = machine ? targetOf(machine) : null;
  const stats = useQuery(api.processesOf(target), 3000);
  const [tab, setTab] = useState<Tab>("cpu");
  const [view, setView] = useState<View>("all");
  const [wanted, setWanted] = useState("");
  const [chosen, setChosen] = useState<ProcessRow | null>(null);
  const [open, setOpen] = useState<ProcessRow | null>(null);
  const power = usePowerActions(machine);
  const data = stats.data;
  const running = (p: ProcessRow | null) => !!p && (data?.processes.some(x => x.pid === p.pid && x.name === p.name) ?? false);
  const single = chosen && chosen.count === 1 && running(chosen) ? chosen : null;

  const choose = (name: string) => { setPicked(name); setChosen(null); };
  // A group opens into its programs; one program opens into what is known of it.
  const look = (p: ProcessRow) => { if (p.count > 1) { setView("all"); setWanted(p.name); } else { setChosen(p); setOpen(p); } };
  const search = <label className="monitor-search"><Search aria-hidden /><input type="search" value={wanted} onChange={e => setWanted(e.target.value)} placeholder="Search" aria-label="Find a program" /></label>;
  const listed = tab !== "network";

  return <>
    <PageBar title="Activity" note={listed ? views.find(v => v.id === view)!.label : "Connections"}
      tabs={<Segmented label="What to show" value={tab} onChange={setTab} options={tabs} />}
      tools={<GlassButtonGroup size="sm" aria-label="The chosen program">
        <GlassButtonGroupItem aria-label="Quit the chosen program" title="Quit" disabled={!single} className="!px-2" onClick={() => single && setOpen(single)}><CircleX /></GlassButtonGroupItem>
        <GlassButtonGroupItem aria-label="About the chosen program" title="Information" disabled={!single} className="!px-2" onClick={() => single && setOpen(single)}><Info /></GlassButtonGroupItem>
      </GlassButtonGroup>}
      actions={<>
        {machine && fleet.machines.length > 1 ? <ChoiceMenu label="Machine" icon={<Laptop />} value={machine.name} onChange={choose} options={fleet.machines.map(m => ({ id: m.name, label: m.name }))} /> : null}
        {machine ? <ActionMenu label={`More for ${machine.name}`} actions={[
          ...views.map(v => ({ id: v.id, label: v.label, icon: <Check className={v.id === view ? "" : "invisible"} />, onSelect: () => { setView(v.id); setChosen(null); } })),
          ...power.actions,
        ]} /> : null}
        {desktop && listed ? search : null}
      </>} />
    {power.dialog}
    {!machine ? fleet.loading ? <LoadingPane>Finding your machines…</LoadingPane> : <Problem title="No machine is on right now">{fleet.error?.message}</Problem>
      : stats.error ? <Problem title={`${machine.name} didn’t send its readings`}>{stats.error.message}</Problem> : (
        <Swap on={tab} at={tabs.findIndex(t => t.id === tab)} className="monitor">
          {!desktop && listed ? search : null}
          {tab === "network" ? <LinkTable links={data?.links ?? (data ? [] : undefined)} />
            : <ProcessTable key={machine.name} tab={tab} processes={data?.processes} me={data?.specs.user} view={view} wanted={wanted} chosen={chosen} onChoose={setChosen} onOpen={look} />}
          <MonitorFoot tab={tab} stats={data} />
        </Swap>
      )}
    <ProcessSheet process={open} machine={machine?.name ?? ""} target={target} running={running(open)} onClose={() => setOpen(null)} />
  </>;
}
