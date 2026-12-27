import { Spinner } from "@heroui/react";
import { Check, ShieldQuestion, X } from "lucide-react";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogIcon, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { api, localDashboard } from "../lib/api";
import { approval } from "../lib/approval";
import { useAction, useQuery } from "../lib/hooks";
import type { Capability } from "../lib/types";
import { Button } from "./Button";

export const capabilityName: Record<Capability, string> = {
  dashboard: "the dashboard", control: "changing settings", terminal: "a terminal", files: "files", desktop: "remote desktop", clipboard: "the clipboard",
};

/** Shown on the device that asked, while the other machine's user decides. */
export function ApprovalDialog() {
  const wait = useSyncExternalStore(approval.subscribe, approval.current);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const refusal = wait?.refusal;
  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    if (!wait || !password) return;
    setSending(true);
    try {
      await api.unlockAccess(wait.target, wait.refusal.capability, password);
      setPassword(""); setProblem("");
      wait.retryNow();
    } catch (e) { setProblem((e as Error).message); }
    finally { setSending(false); }
  };
  return (
    <GlassDialog alert open={!!wait} onOpenChange={open => { if (!open) { wait?.cancel(); setPassword(""); setProblem(""); } }}>
      <GlassDialogContent className="w-[min(23rem,calc(100%-2rem))]">
        <GlassDialogIcon><ShieldQuestion /></GlassDialogIcon>
        <GlassDialogTitle>Allow this on {refusal?.machine}</GlassDialogTitle>
        <GlassDialogDescription>
          {refusal ? `${refusal.machine} is showing a question about ${capabilityName[refusal.capability]} from ${refusal.device}. This continues by itself once you allow it there.` : ""}
        </GlassDialogDescription>
        <div role="status" className="flex items-center gap-2 px-1 text-[13px] opacity-70"><Spinner size="sm" color="current" /> Waiting for an answer…</div>
        {refusal?.password ? (
          <form onSubmit={unlock} className="flex flex-col gap-2">
            <label className="px-1 text-[13px]" htmlFor="unlock-password">Not at that machine? Use its dashboard password.</label>
            <div className="flex gap-2">
              <input id="unlock-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="field min-w-0 flex-1" />
              <Button type="submit" size="md" isPending={sending} isDisabled={!password}>Allow</Button>
            </div>
            {problem ? <p role="alert" className="px-1 text-[13px] text-danger">{problem}</p> : null}
          </form>
        ) : null}
        <GlassDialogFooter><GlassDialogClose>Cancel</GlassDialogClose></GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}

/** Shown on the machine that was asked, whatever page is open there. */
export function AccessRequests() {
  const door = useQuery(api.localAccess, localDashboard ? 4000 : 0);
  const { pending, run } = useAction();
  const waiting = localDashboard ? door.data?.waiting ?? [] : [];
  if (!waiting.length) return null;
  return (
    <div className="access-requests" role="alert">
      {waiting.map(q => (
        <div key={q.id} className="flex items-center gap-3">
          <ShieldQuestion className="size-5 shrink-0 text-accent" aria-hidden />
          <p className="min-w-0 flex-1 text-[14px]"><strong className="font-semibold">{q.device}</strong> is asking for {capabilityName[q.capability]} here.</p>
          <Button isIconOnly variant="secondary" aria-label={`Don't allow ${q.device}`} isDisabled={!!pending} icon={<X />} onPress={() => run(q.id, () => api.answerAccess(q.id, false), door.reload)} />
          <Button isPending={pending === q.id} isDisabled={!!pending} icon={<Check />} onPress={() => run(q.id, () => api.answerAccess(q.id, true), door.reload)}>Allow</Button>
        </div>
      ))}
    </div>
  );
}
