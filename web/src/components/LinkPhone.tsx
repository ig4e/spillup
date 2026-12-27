import { Check, Copy, ExternalLink, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { api } from "../lib/api";
import { copyText } from "../lib/clipboard";
import { targetOf } from "../lib/fleet";
import { T3_ADD_MACHINE, pairingLink } from "../lib/t3";
import type { Machine } from "../lib/types";
import { Button } from "./Button";
import { OsTile } from "./brand";
import { ChoiceMenu } from "./Menu";
import { ProgressLine } from "./Progress";
import { QR } from "./QR";
import { Spinner } from "@heroui/react";

export interface Linkable { machine: Machine; address: string }

type Stage = { kind: "making" } | { kind: "ready"; link: string; id?: string; ends: number } | { kind: "linked" } | { kind: "problem"; why: string };

const CODE_MINUTES = [{ id: "10", label: "10 minutes" }, { id: "60", label: "1 hour" }, { id: "1440", label: "1 day" }] as const;
type Minutes = (typeof CODE_MINUTES)[number]["id"];

const onPhone = () => matchMedia("(pointer: coarse)").matches && matchMedia("(max-width: 64rem)").matches;

/** Links a phone to T3 Code on every machine in one go: scan, and the next machine's code appears by itself. */
export function LinkPhone({ open, machines, onClose, onLinked }: { open: boolean; machines: Linkable[]; onClose: () => void; onLinked: () => void }) {
  return (
    <GlassDialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <GlassDialogContent className="w-[min(25rem,calc(100%-1.5rem))]">
        <GlassDialogTitle>Link a Phone</GlassDialogTitle>
        {open ? <Flow machines={machines} onLinked={onLinked} onDone={onClose} /> : null}
      </GlassDialogContent>
    </GlassDialog>
  );
}

function Flow({ machines, onLinked, onDone }: { machines: Linkable[]; onLinked: () => void; onDone: () => void }) {
  const [at, setAt] = useState(0);
  const [minutes, setMinutes] = useState<Minutes>("10");
  const [stages, setStages] = useState<Record<string, Stage>>({});
  const phone = onPhone();
  const current = machines[at];
  const stage = current ? stages[current.machine.name] : undefined;
  const linked = machines.filter(m => stages[m.machine.name]?.kind === "linked").length;
  const set = useCallback((name: string, next: Stage) => setStages(s => ({ ...s, [name]: next })), []);

  const make = useCallback(async (item: Linkable, lasts: Minutes) => {
    const { name } = item.machine;
    set(name, { kind: "making" });
    try {
      const { code, id, expires } = await api.t3PairOn(targetOf(item.machine), "phone", Number(lasts));
      set(name, { kind: "ready", link: pairingLink(item.address, code), id, ends: expires ? new Date(expires).getTime() : Date.now() + Number(lasts) * 60_000 });
    } catch (e) { set(name, { kind: "problem", why: (e as Error).message }); }
  }, [set]);

  // This machine's code, and the next one's ahead of time, so moving on never waits.
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const item of [machines[at], machines[at + 1]]) {
      if (!item || asked.current.has(item.machine.name)) continue;
      asked.current.add(item.machine.name);
      void make(item, minutes);
    }
  }, [at, machines, make, minutes]);

  // The page behind refreshes as links appear, which must not restart the wait for this one.
  const name = current?.machine.name;
  const target = current ? targetOf(current.machine) : null;
  const tell = useRef(onLinked);
  tell.current = onLinked;
  const id = stage?.kind === "ready" ? stage.id : undefined;
  useEffect(() => {
    if (!name || !id) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const { waiting } = await api.t3CodeWaiting(target, id);
        if (stopped) return;
        if (!waiting) {
          set(name, { kind: "linked" });
          tell.current();
          return;
        }
      } catch { /* The machine is busy; the next look asks again. */ }
      if (!stopped) timer = setTimeout(look, 2000);
    };
    timer = setTimeout(look, 2000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [name, target, id, set]);

  const done = stage?.kind === "linked";
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setAt(i => i + 1), 900);
    return () => clearTimeout(timer);
  }, [done, at]);

  if (!current) {
    return <>
      <div className="flex flex-col items-center gap-3 py-5 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-success text-white"><Check className="size-7" strokeWidth={2.6} /></span>
        <p className="text-[15px]">{linked === machines.length ? "Your phone reaches every machine." : `Linked to ${linked} of ${machines.length} machines.`}</p>
      </div>
      <GlassDialogFooter><GlassDialogClose variant="solid" onClick={onDone}>Done</GlassDialogClose></GlassDialogFooter>
    </>;
  }
  return <>
    <GlassDialogDescription>{phone
      ? "Copy the link, then paste it into Host in T3 Code and press Connect. Come back here for the next machine."
      : "In T3 Code on your phone, open Settings, Environments, Add, and scan. The next machine follows by itself."}</GlassDialogDescription>
    <div className="flex flex-col gap-2 px-1">
      <ProgressLine value={linked / machines.length} label="Machines linked" tone="success" />
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-[15px] font-semibold"><OsTile os={current.machine.os} size="sm" /><span className="truncate">{current.machine.name}</span></span>
        <span className="shrink-0 text-[13px] opacity-60">{at + 1} of {machines.length}</span>
      </div>
    </div>
    <div className="grid min-h-[262px] place-items-center" aria-live="polite">
      {!stage || stage.kind === "making" ? <span className="flex items-center gap-2 text-[14px] opacity-70"><Spinner size="sm" color="current" /> Getting a code from {current.machine.name}…</span>
        : stage.kind === "problem" ? <div className="flex flex-col items-center gap-3 text-center text-[14px]"><p className="break-words">{stage.why}</p><Button icon={<RotateCw />} variant="secondary" onPress={() => make(current, minutes)}>Try Again</Button></div>
        : stage.kind === "linked" ? <span className="grid size-14 place-items-center rounded-full bg-success text-white"><Check className="size-7" strokeWidth={2.6} /></span>
        : <Ready stage={stage} phone={phone} onRenew={() => void make(current, minutes)} />}
    </div>
    <div className="flex items-center justify-between gap-2 px-1 text-[13px]">
      <span className="opacity-70">Code works for</span>
      <ChoiceMenu label="Code works for" value={minutes} options={[...CODE_MINUTES]} onChange={next => { setMinutes(next); void make(current, next); }} />
    </div>
    <GlassDialogFooter>
      <GlassDialogClose>Close</GlassDialogClose>
      <Button size="lg" variant="secondary" className="w-full" onPress={() => setAt(i => i + 1)}>{stage?.kind === "linked" ? "Next" : at + 1 < machines.length ? "Skip" : "Finish"}</Button>
    </GlassDialogFooter>
  </>;
}

function Ready({ stage, phone, onRenew }: { stage: Extract<Stage, { kind: "ready" }>; phone: boolean; onRenew: () => void }) {
  const [left, setLeft] = useState(() => stage.ends - Date.now());
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setLeft(stage.ends - Date.now()), 1000);
    return () => clearInterval(timer);
  }, [stage.ends]);
  useEffect(() => { if (left <= 0) onRenew(); }, [left <= 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async () => { if (await copyText(stage.link)) setCopied(true); };
  const clock = left > 3_600_000 ? `${Math.floor(left / 3_600_000)} h ${Math.floor(left / 60_000) % 60} min` : `${Math.max(0, Math.floor(left / 60_000))}:${String(Math.max(0, Math.floor(left / 1000) % 60)).padStart(2, "0")}`;
  return (
    <div className="flex w-full flex-col items-center gap-3">
      {phone ? <>
        <Button size="lg" className="w-full" icon={copied ? <Check /> : <ExternalLink />} onPress={async () => { await copy(); window.location.href = T3_ADD_MACHINE; }}>Copy Link and Open T3 Code</Button>
        <Button size="lg" variant="secondary" className="w-full" icon={<Copy />} onPress={copy}>{copied ? "Copied" : "Copy Link Only"}</Button>
      </> : <>
        <QR value={stage.link} size={184} />
        <Button variant="secondary" icon={copied ? <Check /> : <Copy />} onPress={copy}>{copied ? "Copied" : "Copy Link"}</Button>
      </>}
      <span className="text-[12px] tabular-nums opacity-60">New code in {clock}</span>
    </div>
  );
}
