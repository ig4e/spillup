import { useState } from "react";
import { api } from "../lib/api";
import { relative } from "../lib/format";
import { useQuery } from "../lib/hooks";
import { ChoiceMenu } from "./Menu";
import { Dot, Group, GroupSkeleton, Problem, Row } from "./ui";

const EVERY = "", PAGE = 10;
const good = /^(online|ok|connected|reachable|running|answering)/i;

/** When each machine's checks changed, newest first. */
export function HealthHistory() {
  const history = useQuery(api.healthHistory, 30_000);
  const [machine, setMachine] = useState(EVERY);
  const [limit, setLimit] = useState(PAGE);
  if (history.error) return <Problem title="Couldn’t read when machines came and went">{history.error.message}</Problem>;
  if (!history.data) return <GroupSkeleton rows={4} title="Machines" />;
  const names = [...new Set(history.data.map(e => e.machine))].sort();
  const events = machine ? history.data.filter(e => e.machine === machine) : history.data;
  return (
    <Group title="Machines">
      {names.length > 1 ? <Row title="Machine" accessory={<ChoiceMenu label="Machine" value={machine} onChange={m => { setMachine(m); setLimit(PAGE); }} options={[{ id: EVERY, label: "All" }, ...names.map(id => ({ id, label: id }))]} />} /> : null}
      {events.slice(0, limit).map(e => (
        <Row key={e.since + e.machine + e.check} title={`${e.machine} · ${e.check}`} subtitle={<time dateTime={e.since} title={new Date(e.since).toLocaleString()}>{relative(e.since)}</time>}
          value={<span className="inline-flex items-center gap-1.5"><Dot tone={good.test(e.state) ? "success" : "warning"} />{e.state}</span>} />
      ))}
      {events.length ? null : <Row title={<span className="text-muted">Nothing has changed yet</span>} />}
      {events.length > limit ? <Row tone="accent" title="Show More" onPress={() => setLimit(n => n + PAGE)} /> : null}
    </Group>
  );
}
