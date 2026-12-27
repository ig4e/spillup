import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { activityItems, type ActivityItem, type Outcome } from "../lib/activity";
import { api } from "../lib/api";
import { capitalize, relative } from "../lib/format";
import { useQuery } from "../lib/hooks";
import { ChoiceMenu } from "./Menu";
import { Spinner } from "./Progress";
import { Dot, Group, GroupSkeleton, Problem, Row } from "./ui";

const EVERY = "", PAGE = 15;
const outcomes = [{ id: EVERY, label: "All" }, ...(["Failed", "Running", "Completed", "Accepted"] satisfies Outcome[]).map(id => ({ id, label: id }))];

/** What dashboards changed on one machine, and how it went. */
export function ActivityHistory({ machine }: { machine: string | null }) {
  const actions = useQuery(api.actionsOf(machine), 5000);
  const jobs = useQuery(api.jobsOf(machine), 5000);
  const [area, setArea] = useState(EVERY);
  const [result, setResult] = useState(EVERY);
  const [limit, setLimit] = useState(PAGE);
  const failed = actions.error ?? jobs.error;
  if (failed && !actions.data && !jobs.data) return <Problem title="Couldn’t read what was done">{failed.message}</Problem>;
  if (!actions.data && !jobs.data) return <GroupSkeleton rows={6} />;
  const records = activityItems(actions.data ?? [], jobs.data ?? []);
  const areas = [...new Set(records.map(r => r.area.name))].sort();
  const shown = records.filter(r => (!area || r.area.name === area) && (!result || r.outcome === result));
  return <>
    <Group>
      <Row title="Part" accessory={<ChoiceMenu label="Part" value={area} onChange={setArea} options={[{ id: EVERY, label: "All" }, ...areas.map(id => ({ id, label: id }))]} />} />
      <Row title="Outcome" accessory={<ChoiceMenu label="Outcome" value={result} onChange={setResult} options={outcomes} />} />
    </Group>
    <Group title="Latest">
      {shown.slice(0, limit).map(item => <Entry key={item.key} item={item} machine={machine} />)}
      {shown.length > limit ? <Row tone="accent" title="Show More" onPress={() => setLimit(n => n + PAGE)} /> : null}
      {shown.length ? null : <Row title={<span className="text-muted">{area || result ? "Nothing like that" : "Nothing yet"}</span>} />}
    </Group>
  </>;
}

const tone = { Failed: "danger", Completed: "success", Accepted: "success" } as const;

function Entry({ item, machine }: { item: ActivityItem; machine: string | null }) {
  const { action, job } = item;
  const doctor = new URL("/doctor", window.location.origin);
  if (machine) doctor.searchParams.set("machine", machine);
  if (item.area.doctor) doctor.hash = "doctor-" + item.area.doctor;
  const state = job ? capitalize(job.state) : item.outcome === "Failed" ? "Failed" : "Done";
  return (
    <details className="group/item">
      <summary className="group-row cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 break-words">{item.title}<small>{item.area.name} · <time dateTime={item.at} title={new Date(item.at).toLocaleString()}>{relative(item.at)}</time></small></span>
        <span className="group-row-value inline-flex items-center gap-1.5">{item.outcome === "Running" ? <Spinner size={14} /> : <Dot tone={tone[item.outcome]} />}{state}</span>
        <ChevronRight aria-hidden className="-mr-1 size-[18px] shrink-0 text-muted/60 transition-transform group-open/item:rotate-90" />
      </summary>
      <div className="space-y-1 px-4 pb-3.5 text-[14px] text-muted lg:px-3.5 lg:text-[12.5px]">
        {action ? <p>From {action.origin} · answered {action.status} in {action.elapsed_ms} ms</p> : null}
        {job ? <p>{job.total ? `Step ${job.step ?? 0} of ${job.total} · ` : ""}Updated {new Date(job.updated).toLocaleString()}</p> : null}
        {action?.id || job?.action_id ? <p className="break-all">Number <code>{action?.id ?? job?.action_id}</code></p> : null}
        {item.outcome === "Failed" ? <a className="inline-block py-1 text-accent" href={doctor.pathname + doctor.search + doctor.hash}>Open Doctor</a> : null}
      </div>
    </details>
  );
}
