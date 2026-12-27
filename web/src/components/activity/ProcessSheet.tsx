import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { bytes, relative } from "../../lib/format";
import { useAction } from "../../lib/hooks";
import type { Process, ProcessDetail } from "../../lib/types";
import { Button } from "../Button";
import { Spinner } from "../Progress";
import { Sheet } from "../Sheet";
import { CopyButton } from "../ui";

/** One program: what it is, who started it, and the two ways to end it. */
export function ProcessSheet({ process, machine, target, running, onClose }: { process: Process | null; machine: string; target: string | null; running: boolean; onClose: () => void }) {
  // What it showed stays while the sheet closes.
  const [shown, setShown] = useState<Process | null>(null);
  useEffect(() => { if (process) setShown(process); }, [process]);
  return <Sheet open={!!process} onClose={onClose} title={shown?.name ?? ""}>{shown ? <Body key={shown.pid} process={shown} machine={machine} target={target} running={running} onClose={onClose} /> : null}</Sheet>;
}

function Body({ process, machine, target, running, onClose }: { process: Process; machine: string; target: string | null; running: boolean; onClose: () => void }) {
  const [detail, setDetail] = useState<ProcessDetail | null>(null);
  const [problem, setProblem] = useState("");
  const { pending, run } = useAction();
  useEffect(() => {
    let gone = false;
    api.processOf(target, process.pid).then(d => { if (!gone) setDetail(d); }, (e: Error) => { if (!gone) setProblem(e.message); });
    return () => { gone = true; };
  }, [target, process.pid]);
  const end = (force: boolean) => async () => { if (await run(force ? "force" : "quit", () => api.endProcess(target, process.pid, force))) onClose(); };
  const waiting = detail || problem ? "—" : <Spinner size={14} />;
  const facts: [string, React.ReactNode][] = [
    ["CPU", `${process.cpu.toFixed(1)}%`], ["Memory", bytes(process.mem)], ["PID", process.pid], ["Threads", process.threads ?? detail?.threads ?? "—"],
    ["User", detail?.user ?? waiting], ["Started", detail?.started ? relative(detail.started) : waiting], ["Started by", detail?.parent_name ?? waiting],
  ];
  const command = detail?.command || detail?.path;
  return (
    <div className="grid gap-4 pb-1">
      <dl className="facts facts--list">{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <div className="flex min-h-[4.5rem] items-start gap-1 rounded-2xl bg-foreground/[0.06] py-2 pr-1.5 pl-3">
        <code className="max-h-32 min-w-0 flex-1 overflow-y-auto py-1 font-mono text-[12px] leading-relaxed break-all">{command ?? (problem || (detail ? "It doesn’t say how it was started." : "Asking…"))}</code>
        {command ? <CopyButton value={command} label="Copy the command" /> : null}
      </div>
      <p className="text-[13px] opacity-65">{running ? `Quit lets it save its work on ${machine}. Force Quit ends it at once.` : "It has ended."}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button size="md" variant="danger" isDisabled={!running || !!pending} isPending={pending === "force"} onPress={end(true)}>Force Quit</Button>
        <Button size="md" isDisabled={!running || !!pending} isPending={pending === "quit"} onPress={end(false)}>Quit</Button>
      </div>
    </div>
  );
}
