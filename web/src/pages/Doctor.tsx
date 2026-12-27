import { Alert, Spinner } from "@heroui/react";
import { Button } from "../components/Button";
import { CircleAlert, CircleCheck, CircleX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Group, GroupSkeleton, LargeTitle, Row } from "../components/ui";
import { api } from "../lib/api";
import { navigate, useAction, usePath, useQuery, useTaskProgress } from "../lib/hooks";
import { ProgressLine } from "../components/Progress";
import { TaskLog } from "../components/TaskProgress";
import { UpdatesSection } from "./Updates";
import { SupportSnapshot } from "../components/SupportSnapshot";
import { doctorAnchor } from "../lib/support-snapshot";
import type { CheckAction, Level } from "../lib/types";

const mark: Record<Level, React.ReactNode> = {
  ok: <CircleCheck className="size-[18px] shrink-0 fill-success text-surface" />,
  warn: <CircleAlert className="size-[18px] shrink-0 fill-warning text-surface" />,
  fail: <CircleX className="size-[18px] shrink-0 fill-danger text-surface" />,
};

export function DoctorPage() {
  const updates = usePath() === "/updates";
  return (
    <>
      <LargeTitle title={updates ? "Updates" : "Doctor"} actions={updates ? undefined : <CheckAgain />} />
      {updates ? <UpdatesSection /> : <Checks />}
    </>
  );
}

function CheckAgain() {
  const doctor = useQuery(api.doctor);
  const [rechecking, setRechecking] = useState(false);
  return (
    <Button variant="secondary" size="sm" isPending={doctor.loading || rechecking} onPress={async () => {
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
        <Alert status="danger" className="mb-6">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>The checks couldn’t run</Alert.Title>
            <Alert.Description>{doctor.error.message}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {!data && doctor.loading ? (
        <>
          <div className="mb-7 flex flex-col items-center gap-3 rounded-2xl bg-surface py-10">
            <Spinner />
            <div className="px-6 text-center text-[15px] text-muted">Checking tools, network, accounts, agents and T3 Code…</div>
            <div className="w-56"><ProgressLine label="Checking" /></div>
          </div>
          <GroupSkeleton rows={4} />
        </>
      ) : data ? (
        <>
          <div className="mb-7 flex flex-col items-center rounded-2xl bg-surface px-6 py-9 text-center shadow-[0_0_0_0.5px_var(--border),0_1px_2px_rgb(0_0_0/0.04)]">
            <span className="[&>svg]:size-14">{mark[verdict]}</span>
            <div className="mt-3 text-[22px] font-semibold tracking-tight">
              {data.failures ? `${data.failures} Problem${data.failures === 1 ? "" : "s"} Found` : warnings ? "Working, with Notes" : "Everything Looks Good"}
            </div>
            <div className="mt-1 text-[14px] text-muted">
              {doctor.refreshError ? "Showing the last completed check. Try Check Again." : data.failures ? "Each one below has a button that settles it." : warnings ? "Nothing is broken. These are worth a look." : "Nothing needs your attention."}
            </div>
            {fixing ? <div className="mt-5 w-64"><ProgressLine label="Fixing" value={fixing.done / fixing.of} /><p role="status" className="mt-2 truncate text-[13px] text-muted">{fixing.done + 1} of {fixing.of}: {fixing.label}</p></div>
              : byItself.length ? <div className="mt-5"><Button size="lg" isDisabled={!!pending} onPress={fixAll}>{byItself.length === 1 ? "Fix It" : `Fix ${byItself.length} Problems`}</Button></div> : null}
          </div>
          {progress ? <TaskLog progress={progress} connectionError={connectionError} hint="Approve any administrator prompt on this machine." onRetry={() => setProgress(null)} onDone={() => { setProgress(null); void doctor.reload(); }} /> : null}
          {data.sections.map((section) => (
            <Group key={section.title} id={doctorAnchor(section.title)} className="scroll-mt-16" title={section.title}>
              {section.checks.map((c, i) => (
                <Row
                  key={i}
                  icon={mark[c.level]}
                  title={<span className="whitespace-normal">{c.label}</span>}
                  accessory={c.action ? (
                    <Button variant={c.level === "ok" ? "secondary" : "primary"} isPending={pending === (c.action.kind === "repair" ? "repair" : c.action.target)} isDisabled={!!pending} onPress={() => act(c.action!)}>{c.action.label}</Button>
                  ) : undefined}
                />
              ))}
            </Group>
          ))}
        </>
      ) : null}
      {(data || doctor.error) && <SupportSnapshot doctor={data} stale={!!doctor.refreshError} />}
    </>
  );
}
