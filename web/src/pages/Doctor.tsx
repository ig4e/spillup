import { PageBar } from "../components/PageBar";
import { Sections } from "../components/Sections";
import { Button } from "../components/Button";
import { CircleAlert, CircleCheck, CircleX, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Group, GroupSkeleton, Problem, Row } from "../components/ui";
import { api } from "../lib/api";
import { navigate, useAction, usePath, useQuery, useTaskProgress } from "../lib/hooks";
import { ProgressLine, Spinner } from "../components/Progress";
import { TaskLog } from "../components/TaskProgress";
import { UpdatesSection } from "./Updates";
import { SupportSnapshot } from "../components/SupportSnapshot";
import { doctorAnchor } from "../lib/support-snapshot";
import type { CheckAction, Level } from "../lib/types";

const icons = { ok: CircleCheck, warn: CircleAlert, fail: CircleX };
const fills = { ok: "fill-success", warn: "fill-warning", fail: "fill-danger" };

function Mark({ level, size = 22 }: { level: Level; size?: number }) {
  const Icon = icons[level];
  return <span className="grid min-w-[30px] shrink-0 place-items-center"><Icon size={size} className={`${fills[level]} text-surface`} aria-label={level === "ok" ? "Fine" : level === "warn" ? "Look at this" : "Broken"} /></span>;
}

export function DoctorPage() {
  const updates = usePath() === "/updates";
  return (
    <>
      <PageBar title={updates ? "Updates" : "Doctor"} actions={updates ? undefined : <CheckAgain />} />
      {updates ? <UpdatesSection /> : <Checks />}
    </>
  );
}

function CheckAgain() {
  const doctor = useQuery(api.doctor);
  const [rechecking, setRechecking] = useState(false);
  return (
    <Button variant="secondary" icon={<RefreshCw />} isPending={doctor.loading || rechecking} onPress={async () => {
      setRechecking(true);
      try { await doctor.reload(); } finally { setRechecking(false); }
    }}>Check Again</Button>
  );
}

function Checks() {
  const doctor = useQuery(api.doctor);
  const { pending, run } = useAction();
  const { progress, setProgress, connectionError } = useTaskProgress("setup");
  const [fixing, setFixing] = useState<{ done: number; of: number; label: string } | null>(null);
  const data = doctor.data;
  const lastAnchor = useRef("");
  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    if (!data || !anchor || anchor === lastAnchor.current || !data.sections.some(s => doctorAnchor(s.title) === anchor)) return;
    document.getElementById(anchor)?.scrollIntoView({ block: "start" });
    lastAnchor.current = anchor;
  }, [data]);
  const warnings = data?.sections.flatMap((s) => s.checks).filter((c) => c.level === "warn").length ?? 0;
  const open = data?.sections.flatMap(s => s.checks).filter(c => c.level !== "ok" && c.action) ?? [];
  // Restarting and updating end this page's connection, so they wait for the rest.
  const byItself = [...new Set(open.filter(c => c.action!.kind === "run").map(c => c.action!.target!))].sort((a, b) => Number(/restart|update/.test(a)) - Number(/restart|update/.test(b)));
  const act = async (action: CheckAction) => {
    if (action.kind === "open") window.open(action.target, "_blank", "noopener");
    else if (action.kind === "page") navigate(action.target!);
    else if (action.kind === "repair") { if (await run("repair", () => api.fix("spinup setup"))) setProgress({ running: true, done: false, log: [] }); }
    else await run(action.target!, () => api.fix(action.target!), doctor.reload);
  };
  const fixAll = async () => {
    for (const [i, target] of byItself.entries()) {
      setFixing({ done: i, of: byItself.length, label: open.find(c => c.action!.target === target)!.label });
      await run(target, () => api.fix(target));
    }
    setFixing(null);
    await doctor.reload();
  };
  const verdict: Level = data?.failures ? "fail" : warnings ? "warn" : "ok";

  return (
    <>
      {doctor.error ? (
        <Problem title="The checks couldn’t run">{doctor.error.message}</Problem>
      ) : null}

      {!data && doctor.loading ? (
        <>
          <div className="verdict" role="status">
            <span className="grid size-14 place-items-center text-muted"><Spinner size={34} /></span>
            <h2>Checking</h2>
            <p>Tools, network, accounts, agents and T3 Code</p>
          </div>
          <GroupSkeleton rows={4} />
          <GroupSkeleton rows={3} />
        </>
      ) : data ? (
        <>
          <div className="verdict">
            <Mark level={verdict} size={56} />
            <h2>
              {data.failures ? `${data.failures} Problem${data.failures === 1 ? "" : "s"} Found` : warnings ? "Working" : "Everything Looks Good"}
            </h2>
            <p>
              {doctor.refreshError ? "Showing the last completed check. Try Check Again." : data.failures ? "Press a button below to fix it." : warnings ? "Nothing is broken." : "Nothing needs you."}
            </p>
            {fixing ? <div className="mt-4 w-64"><ProgressLine label="Fixing" value={fixing.done / fixing.of} /><p role="status" className="mt-2 truncate text-[13px] text-muted">{fixing.done + 1} of {fixing.of}: {fixing.label}</p></div>
              : byItself.length ? <Button size="md" isDisabled={!!pending} onPress={fixAll}>{byItself.length === 1 ? "Fix It" : `Fix ${byItself.length} Problems`}</Button> : null}
          </div>
          {progress ? <TaskLog progress={progress} connectionError={connectionError} hint="Approve any administrator prompt on this machine." onRetry={() => setProgress(null)} onDone={() => { setProgress(null); void doctor.reload(); }} /> : null}
          <Sections page="doctor" items={data.sections.map(section => ({
            id: section.title, title: section.title, urgent: section.checks.some(c => c.level === "fail"), node: (
              <Group id={doctorAnchor(section.title)} className="scroll-mt-20" title={section.title}>
                {section.checks.map((c, i) => (
                  <Row key={i} wrap icon={<Mark level={c.level} />} title={c.label} accessory={c.action ? (
                    <Button variant={c.level === "ok" ? "secondary" : "primary"} isPending={pending === (c.action.kind === "repair" ? "repair" : c.action.target)} isDisabled={!!pending} onPress={() => act(c.action!)}>{c.action.label}</Button>
                  ) : undefined} />
                ))}
              </Group>
            ),
          }))} />
        </>
      ) : null}
      {(data || doctor.error) && <SupportSnapshot doctor={data} stale={!!doctor.refreshError} />}
    </>
  );
}
