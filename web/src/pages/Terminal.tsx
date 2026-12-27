import "@xterm/xterm/css/xterm.css";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm, type ITheme } from "@xterm/xterm";
import { ClipboardPaste, Plus, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import { OsTile } from "../components/brand";
import { Button } from "../components/Button";
import { KeyBar, arrows, useModifiers } from "../components/KeyBar";
import { LoadingPane } from "../components/Progress";
import { LargeTitle } from "../components/ui";
import { api } from "../lib/api";
import { copyText, readLocalText } from "../lib/clipboard";
import { targetOf, useOnlineMachines } from "../lib/fleet";
import { navigate, useParam } from "../lib/hooks";
import type { Machine } from "../lib/types";

const light: ITheme = {
  background: "#ffffff",
  foreground: "#1d1d1f",
  cursor: "#1d1d1f",
  selectionBackground: "#b4d5fe",
};
const dark: ITheme = {
  background: "#1e1e1e",
  foreground: "#e5e5e7",
  cursor: "#e5e5e7",
  selectionBackground: "#3f638b",
};

const isDark = () => document.documentElement.classList.contains("dark") || (!document.documentElement.classList.contains("light") && matchMedia("(prefers-color-scheme: dark)").matches);

type Status = { kind: "connecting" } | { kind: "open" } | { kind: "ended"; why: string };

interface Tab { id: number; machine: string; target: string | null; os?: string }

// Tabs outlive the page, so looking something up elsewhere doesn't end what runs in them.
let openTabs: Tab[] = [];
let nextTab = 1;

/** Terminals on any of your machines, side by side in tabs. */
export function TerminalPage() {
  const fleet = useOnlineMachines();
  const wanted = useParam("on");
  const [tabs, setTabs] = useState<Tab[]>(openTabs);
  const [active, setActive] = useState<number>(openTabs.at(-1)?.id ?? 0);
  const machines = fleet.machines.filter(m => m.terminals !== false);
  openTabs = tabs;

  const open = (m: Machine) => {
    const tab = { id: nextTab++, machine: m.name, target: targetOf(m), os: m.os };
    setTabs(all => [...all, tab]);
    setActive(tab.id);
  };
  const close = (id: number) => setTabs(all => {
    const left = all.filter(t => t.id !== id);
    if (id === active) setActive(left.at(-1)?.id ?? 0);
    return left;
  });
  useEffect(() => {
    if (!machines.length) return;
    const asked = wanted ? machines.find(m => m.name === wanted) : undefined;
    if (asked) { open(asked); navigate("/terminal"); }
    else if (!wanted && !openTabs.length && machines.length === 1) open(machines[0]);
    // Only when the list first arrives, or a link names a machine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machines.length > 0, wanted]);

  const add = machines.length > 1 ? (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger className="!h-10 !px-4 !text-[14px] lg:!h-8 lg:!px-3.5 lg:!text-[13px]"><Plus />New</GlassMenuTrigger>
      <GlassMenuContent align="end">{machines.map(m => <GlassMenuItem key={m.name} onSelect={() => open(m)}><OsTile os={m.os} size="sm" />{m.name}</GlassMenuItem>)}</GlassMenuContent>
    </GlassMenu>
  ) : machines.length ? <Button icon={<Plus />} variant="secondary" onPress={() => open(machines[0])}>New</Button> : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <LargeTitle bleed title="Terminal" actions={add} />
      {tabs.length ? (
        <div role="tablist" aria-label="Open terminals" className="mb-2 flex shrink-0 gap-1.5 overflow-x-auto pb-0.5">
          {tabs.map(t => (
            <div key={t.id} className={`flex h-9 shrink-0 items-center gap-2 rounded-full pr-1 pl-2.5 text-[13px] ${t.id === active ? "bg-foreground/[0.12] font-semibold" : "bg-foreground/[0.05] text-muted"}`}>
              <button type="button" role="tab" aria-selected={t.id === active} onClick={() => setActive(t.id)} className="flex items-center gap-2 outline-none focus-visible:underline"><OsTile os={t.os} size="sm" />{t.machine}</button>
              <button type="button" className="round-icon" aria-label={`Close the terminal on ${t.machine}`} onClick={() => close(t.id)}><X /></button>
            </div>
          ))}
        </div>
      ) : null}
      {tabs.map(t => <div key={t.id} role="tabpanel" className={t.id === active ? "flex min-h-0 flex-1 flex-col" : "hidden"}><TerminalView target={t.target} machine={t.machine} shown={t.id === active} onNew={() => { close(t.id); const m = machines.find(x => x.name === t.machine); if (m) open(m); }} /></div>)}
      {tabs.length ? null : fleet.loading ? <LoadingPane>Finding your machines…</LoadingPane> : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          <SquareTerminal className="size-10 text-muted" aria-hidden />
          <div><h2 className="text-[19px] font-semibold">Open a Terminal</h2><p className="mt-1 text-[14px] text-muted">{machines.length ? "Pick one of your machines." : "Terminals are off on every machine that is on now."}</p></div>
          <div className="flex max-w-md flex-wrap justify-center gap-2">
            {machines.map(m => <Button key={m.name} size="md" variant="secondary" icon={<SquareTerminal />} onPress={() => open(m)}>{m.name}</Button>)}
            {machines.length ? null : <Button size="md" onPress={() => navigate("/security")}>Open Security</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

function TerminalView({ target, machine, shown, onNew }: { target: string | null; machine: string; shown: boolean; onNew: () => void }) {
  const mods = useModifiers();
  const held = useRef(mods);
  held.current = mods;
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<XTerm | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "connecting" });

  useEffect(() => {
    const session = api.terminalOn(target);
    const el = box.current;
    if (!el) return;
    const xt = new XTerm({
      fontFamily: '"SF Mono", ui-monospace, Menlo, "JetBrains Mono", monospace',
      fontSize: matchMedia("(pointer: coarse)").matches ? 14 : 13,
      lineHeight: 1.15,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 5000,
      theme: isDark() ? dark : light,
    });
    term.current = xt;
    const fit = new FitAddon();
    xt.loadAddon(fit);
    xt.open(el);
    fit.fit();

    const stop = new AbortController();
    let id = "";
    let sending = Promise.resolve();
    const send = (data: string) => {
      if (!id) return;
      const target = id;
      sending = sending.then(() => session.input(target, data).catch(() => undefined));
    };
    // A held Control or Alt from the key bar joins the next key typed on the phone's keyboard.
    const typing = xt.onData(data => {
      const { held: down, clear } = held.current;
      if (down.size && data.length === 1) {
        if (down.has("ctrl")) data = String.fromCharCode(data.toUpperCase().charCodeAt(0) & 0x1f);
        if (down.has("alt")) data = "\x1b" + data;
        clear();
      }
      send(data);
    });
    // Selecting copies, as in most terminals; the clipboard may need the newer or the older way.
    const copying = xt.onSelectionChange(() => { const text = xt.getSelection(); if (text) void copyText(text).then(() => xt.focus()); });
    xt.attachCustomKeyEventHandler(e => {
      if (e.type === "keydown" && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "v") { void readLocalText().then(text => { if (text) xt.paste(text); }); return false; }
      return true;
    });
    const resizing = xt.onResize(({ cols, rows }) => id && void session.resize(id, cols, rows).catch(() => undefined));
    const observer = new ResizeObserver(() => { if (el.clientWidth) fit.fit(); });
    observer.observe(el);
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const retheme = () => (xt.options.theme = isDark() ? dark : light);
    scheme.addEventListener("change", retheme);

    const attach = async (tries: number): Promise<void> => {
      try {
        const stream = await session.output(id, stop.signal);
        setStatus({ kind: "open" });
        xt.focus();
        const reader = stream.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value?.length) xt.write(value);
        }
        if (!stop.signal.aborted && tries > 0) {
          setStatus({ kind: "connecting" });
          await new Promise((r) => setTimeout(r, 800));
          return attach(tries - 1);
        }
        if (!stop.signal.aborted) setStatus({ kind: "ended", why: "The shell exited." });
      } catch (e) {
        if (stop.signal.aborted) return;
        const status = (e as { status?: number }).status;
        if (status !== 404 && status !== 403 && tries > 0) {
          setStatus({ kind: "connecting" });
          await new Promise((r) => setTimeout(r, 1500));
          return attach(tries - 1);
        }
        setStatus({ kind: "ended", why: status === 404 ? "The shell exited." : (e as Error).message });
      }
    };

    void (async () => {
      try {
        ({ id } = await session.start(xt.cols, xt.rows));
        if (stop.signal.aborted) {
          void session.close(id).catch(() => undefined);
          return;
        }
        await attach(5);
      } catch (e) {
        if (!stop.signal.aborted) setStatus({ kind: "ended", why: (e as Error).message });
      }
    })();

    return () => {
      stop.abort();
      if (id) void session.close(id).catch(() => undefined);
      typing.dispose();
      copying.dispose();
      resizing.dispose();
      observer.disconnect();
      scheme.removeEventListener("change", retheme);
      xt.dispose();
      term.current = null;
    };
  }, [target]);

  useEffect(() => { if (shown) term.current?.focus(); }, [shown]);

  const press = (data: string) => () => { term.current?.focus(); term.current?.input(data, true); };
  const paste = async () => {
    const text = await readLocalText();
    if (text) term.current?.paste(text);
    term.current?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] bg-[#ffffff] dark:bg-[#1e1e1e]">
      <div className="relative min-h-0 flex-1 p-3">
        <div ref={box} className="h-full w-full" />
        {status.kind === "connecting" ? <div className="absolute inset-0 grid place-items-center bg-background/70"><LoadingPane>Connecting to {machine}…</LoadingPane></div> : null}
        {status.kind === "ended" ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background/80 px-6 text-center">
            <p className="text-[15px] font-medium">{status.why}</p>
            <Button size="md" onPress={onNew}>Open Again</Button>
          </div>
        ) : null}
      </div>
      <div className="[@media(pointer:fine)]:hidden">
        <KeyBar label="Terminal keys" modifiers={["ctrl", "alt"]} held={mods.held} onModifier={mods.toggle} keys={[
          { id: "esc", label: "esc", press: press("\x1b") }, { id: "tab", label: "tab", press: press("\t") },
          { id: "paste", label: <ClipboardPaste />, name: "Paste", press: () => void paste() },
          { id: "c", label: "^C", name: "Control C", press: press("\x03") }, { id: "d", label: "^D", name: "Control D", press: press("\x04") },
          { id: "left", label: arrows.left, name: "Left", press: press("\x1b[D") }, { id: "up", label: arrows.up, name: "Up", press: press("\x1b[A") },
          { id: "down", label: arrows.down, name: "Down", press: press("\x1b[B") }, { id: "right", label: arrows.right, name: "Right", press: press("\x1b[C") },
          ...["/", "|", "~", "-"].map(c => ({ id: c, label: c, press: press(c) })),
        ]} />
      </div>
    </div>
  );
}
