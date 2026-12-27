import { memo } from "react";
import { targetOf } from "../../lib/fleet";
import type { Machine } from "../../lib/types";
import { useMachineStats } from "../../lib/useMachineStats";
import { Battery } from "../Battery";
import { OsTile } from "../brand";
import { levelColor, Ring } from "../Ring";

/** Every machine side by side with how busy it is; pressing one shows its programs. */
export function MachineStrip({ machines, picked, onPick }: { machines: Machine[]; picked: string; onPick: (name: string) => void }) {
  if (machines.length < 2) return null;
  return <div className="machine-strip" role="group" aria-label="Machine">{machines.map(m => <MachineCard key={m.name} machine={m} on={m.name === picked} onPick={onPick} />)}</div>;
}

const MachineCard = memo(function MachineCard({ machine, on, onPick }: { machine: Machine; on: boolean; onPick: (name: string) => void }) {
  const { data } = useMachineStats(targetOf(machine));
  const cpu = data ? data.now.cpu / 100 : undefined;
  const memory = data?.specs.mem_total ? data.now.mem_used / data.specs.mem_total : undefined;
  const percent = (n?: number) => n === undefined ? "—" : `${Math.round(n * 100)}%`;
  return (
    <button type="button" className="machine-card" aria-pressed={on} onClick={() => onPick(machine.name)}>
      <Ring size={44} value={cpu} color={levelColor(cpu ?? 0)} label={`CPU of ${machine.name}`}><OsTile os={machine.os} size="sm" /></Ring>
      <span className="min-w-0 flex-1"><b>{machine.name}</b><small>{percent(cpu)} · {percent(memory)} memory</small></span>
      {data?.battery ? <Battery battery={data.battery} /> : null}
    </button>
  );
});
