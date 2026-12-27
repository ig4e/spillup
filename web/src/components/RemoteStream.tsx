import { ClipboardCopy, ClipboardPaste, Ellipsis, FileUp, Gauge, Hand, Keyboard, Maximize, MousePointer2, RotateCcw, Volume2, VolumeX, X, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass/glass-button-group";
import { GlassMenu, GlassMenuCheckboxItem, GlassMenuContent, GlassMenuGroup, GlassMenuItem, GlassMenuLabel, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import { api } from "../lib/api";
import { copyText, readLocalText } from "../lib/clipboard";
import { useUploads } from "../lib/uploads";
import { bindDesktopInput } from "../remote/events";
import { VK, keyFor, modifierBits, typed, type Modifier } from "../remote/keys";
import { streamRates, type StreamReading } from "../remote/quality";
import { connectSocket } from "../remote/socket";
import { connectRTC, type Connection, type StreamOptions } from "../remote/stream";
import type { TouchMode } from "../remote/touch";
import { Button } from "./Button";
import { KeyBar, arrows, useModifiers } from "./KeyBar";
import { Steps } from "./Progress";
import { UploadList } from "./Uploads";
import "./remote-stream.css";

interface Props { hostId: number; appId: number; machine: string; target: string | null; title: string; onEnd: () => void }

const qualities = {
  saver: { label: "Data Saver", width: 1280, height: 720, fps: 30, kbps: 3_000 },
  balanced: { label: "Balanced", width: 1920, height: 1080, fps: 60, kbps: 10_000 },
  sharp: { label: "Sharp", width: 2560, height: 1440, fps: 60, kbps: 30_000 },
} as const;
type Quality = keyof typeof qualities;

function remembered<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try { const v = localStorage.getItem(key) as T; return allowed.includes(v) ? v : fallback; } catch { return fallback; }
}
const remember = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* Kept for this visit. */ } };

const stages = [{ id: "ask", label: "Asking the machine" }, { id: "connect", label: "Connecting" }, { id: "picture", label: "Waiting for the picture" }];
const TRIES = 3;
const coarse = () => matchMedia("(pointer: coarse)").matches;
// The keyboard field always holds this, so deleting from an empty one still says so.
const ANCHOR = "\u200b";

export function RemoteStream({ hostId, appId, machine, target, title, onEnd }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const keyboard = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const audio = useRef<AudioContext | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [muted, setMuted] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [stats, setStats] = useState(false);
  const [typing, setTyping] = useState(false);
  const [hostText, setHostText] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [quality, setQuality] = useState<Quality>(() => remembered("remote-quality", ["saver", "balanced", "sharp"], "balanced"));
  const [touch, setTouch] = useState<TouchMode>(() => remembered("remote-touch", ["trackpad", "direct"], "trackpad"));
  const [share, setShare] = useState(() => remembered("remote-clipboard", ["on", "off"], "on") === "on");
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const mods = useModifiers();
  const uploads = useUploads(target, "Downloads", () => setNotice(`Saved in Downloads on ${machine}.`));
  const transport = connection?.transport;
  const live = !!connection && !error;
  const latest = useRef({ touch, share, view });
  latest.current = { touch, share, view };
  const failures = useRef(0);

  useEffect(() => {
    const canceled = new AbortController();
    const player = video.current!;
    const context = typeof AudioContext === "function" ? new AudioContext() : null;
    audio.current = context;
    setMuted(true);
    if (context) void context.suspend().catch(() => {});
    setError(""); setConnection(null); setStage(0); setView({ scale: 1, x: 0, y: 0 });
    let again: ReturnType<typeof setTimeout> | undefined;
    const failed = (reason: string) => {
      if (canceled.signal.aborted) return;
      canceled.abort();
      setConnection(null);
      // A dropped stream comes back by itself a few times before it asks.
      if (failures.current < TRIES) {
        failures.current++;
        setNotice(`Reconnecting to ${machine}…`);
        again = setTimeout(() => setAttempt(n => n + 1), 700 * failures.current);
      } else setError(reason);
    };
    const { width, height, fps, kbps } = qualities[quality];
    const options: StreamOptions = {
      hostId, appId, width, height, fps, kbps, video: player, canvas: canvas.current!,
      signal: canceled.signal, audio: context, status: () => setStage(1), failed,
    };
    void (async () => {
      try { await api.openStream(hostId); }
      catch (e) { if (!canceled.signal.aborted) setError((e as Error).message); return; }
      if (canceled.signal.aborted) return;
      setStage(1);
      const picture = setTimeout(() => setStage(2), 1500);
      try {
        let result: Connection;
        try { result = await connectRTC(options); }
        catch (direct) {
          if (canceled.signal.aborted) return;
          setStage(1);
          try { result = await connectSocket(options); }
          catch (relay) { throw new Error(`${(direct as Error).message} ${(relay as Error).message}`); }
        }
        if (canceled.signal.aborted) { result.close(); return; }
        setConnection(result);
        setNotice("");
        failures.current = 0;
        if (!coarse()) surface.current?.focus({ preventScroll: true });
      } catch (e) { failed((e as Error).message); }
      finally { clearTimeout(picture); }
    })();
    return () => {
      canceled.abort();
      clearTimeout(again);
      audio.current = null;
      if (context && context.state !== "closed") void context.close().catch(() => {});
    };
  }, [hostId, appId, attempt, quality, machine]);

  // What was last copied on either side, so the same text doesn't travel back and forth.
  const last = useRef("");
  const pullHostText = useCallback(async (asked: boolean) => {
    try {
      const { text } = await api.remoteClipboard(hostId);
      if (!text) { if (asked) setNotice(`${machine}’s clipboard is empty.`); return; }
      if (!asked && text === last.current) return;
      last.current = text;
      if (await copyText(text)) setNotice(`Copied from ${machine}.`);
      else setHostText(text);
    } catch (e) { if (asked) setNotice((e as Error).message); }
  }, [hostId, machine]);

  const pasteText = useCallback(async (text: string) => {
    const input = connection?.input;
    if (!input || !text) return;
    try {
      last.current = text;
      await api.setRemoteClipboard(hostId, text);
      input.release();
      input.chord([VK.ctrl], keyFor("v")!, modifierBits.ctrl);
    } catch {
      // A host that won't take its clipboard still takes typing.
      try { input.text(text); } catch (e) { setNotice((e as Error).message); }
    }
  }, [connection, hostId]);

  useEffect(() => {
    const area = surface.current;
    const input = connection?.input;
    if (!area || !live || !input) return;
    return bindDesktopInput(area, input, {
      screen: () => (video.current?.hidden ? canvas.current! : video.current!),
      size: () => (video.current?.hidden ? [canvas.current?.width || 1920, canvas.current?.height || 1080] : [video.current?.videoWidth || 1920, video.current?.videoHeight || 1080]),
      mode: () => latest.current.touch,
      zoomed: () => latest.current.view.scale > 1,
      zoom: (factor, center, dx, dy) => setView(v => {
        const box = area.getBoundingClientRect();
        const scale = Math.max(1, Math.min(6, v.scale * factor));
        const ratio = scale / v.scale;
        const cx = center.x - box.left - box.width / 2, cy = center.y - box.top - box.height / 2;
        const limit = (n: number, size: number) => Math.max(-size * (scale - 1) / 2, Math.min(size * (scale - 1) / 2, n));
        return scale === 1 ? { scale: 1, x: 0, y: 0 } : { scale, x: limit(cx - (cx - v.x) * ratio + dx, box.width), y: limit(cy - (cy - v.y) * ratio + dy, box.height) };
      }),
      escape: () => setExpanded(false),
      notify: setNotice,
      paste: text => void pasteText(text),
      copied: () => { if (latest.current.share) setTimeout(() => void pullHostText(false), 350); },
    });
  }, [live, connection, pasteText, pullHostText]);

  // Coming back to the window, what was copied here meanwhile is ready to paste there.
  useEffect(() => {
    if (!live || !share || !window.isSecureContext) return;
    const push = async () => {
      const text = await readLocalText();
      if (!text || text === last.current || text.length > 60_000) return;
      last.current = text;
      await api.setRemoteClipboard(hostId, text).catch(() => {});
    };
    window.addEventListener("focus", push);
    return () => window.removeEventListener("focus", push);
  }, [live, share, hostId]);

  // The phone's keyboard covers the page; the player shrinks to what is left above it.
  useEffect(() => {
    const vv = window.visualViewport;
    const el = root.current;
    if (!vv || !el) return;
    const fit = () => { el.style.setProperty("--visible-height", `${vv.height}px`); el.style.setProperty("--visible-top", `${vv.offsetTop}px`); };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => { vv.removeEventListener("resize", fit); vv.removeEventListener("scroll", fit); };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timer);
  }, [notice]);

  const send = (fn: () => void) => { try { fn(); } catch (e) { setNotice((e as Error).message); } };
  const heldKeys = () => [...mods.held].map(m => VK[m]);
  const heldBits = () => [...mods.held].reduce((bits, m) => bits | modifierBits[m], 0);
  const press = (key: number) => () => {
    const input = connection?.input;
    if (!input) return;
    send(() => input.chord(heldKeys(), key, heldBits()));
    mods.clear();
  };
  const combo = (m: Modifier[], key: number) => () => connection && send(() => connection.input.chord(m.map(x => VK[x]), key, m.reduce((b, x) => b | modifierBits[x], 0)));

  const buffer = useRef(ANCHOR);
  const onType = () => {
    const field = keyboard.current;
    const input = connection?.input;
    if (!field || !input) return;
    const { back, text } = typed(buffer.current, field.value);
    buffer.current = field.value;
    send(() => {
      for (let i = 0; i < back; i++) input.chord([], VK.backspace);
      for (const line of text.split(/(\n)/)) {
        if (line === "\n") input.chord(heldKeys(), VK.enter, heldBits());
        else if (line && mods.held.size) {
          for (const c of line) { const key = keyFor(c); if (key) input.chord(heldKeys(), key, heldBits()); else input.text(c); }
        } else if (line) input.text(line);
      }
    });
    if (text) mods.clear();
    if (!field.value.startsWith(ANCHOR) || field.value.length > 240 || text.includes("\n")) buffer.current = field.value = ANCHOR;
  };
  const toggleKeyboard = () => {
    const field = keyboard.current!;
    if (typing) { field.blur(); return; }
    buffer.current = field.value = ANCHOR;
    field.focus({ preventScroll: true });
    field.setSelectionRange(1, 1);
  };
  const paste = async () => {
    const text = await readLocalText();
    if (text) { await pasteText(text); return; }
    toggleKeyboard();
    setNotice("Hold the keyboard’s text field and choose Paste.");
  };
  const fullscreen = async () => {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    if (expanded) { setExpanded(false); return; }
    try { await root.current!.requestFullscreen(); } catch { setExpanded(true); }
  };
  const toggleAudio = async () => {
    const next = !muted;
    setMuted(next);
    if (video.current) { video.current.muted = next; if (!next) await video.current.play().catch(() => {}); }
    const ctx = audio.current;
    if (ctx && ctx.state !== "closed") void (next ? ctx.suspend() : ctx.resume()).catch(() => {});
  };
  const transform = { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` };

  return (
    <div ref={root} className={`remote-player${expanded || coarse() ? " remote-expanded" : ""}`}
      onDragEnter={e => { if (e.dataTransfer.types.includes("Files")) setDropping(true); }}
      onDragOver={e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropping(false); }}
      onDrop={e => { e.preventDefault(); setDropping(false); uploads.add([...e.dataTransfer.files]); }}>
      <div className="remote-display" tabIndex={0} ref={surface} aria-label={`Remote desktop on ${machine}`}>
        <video ref={video} playsInline autoPlay muted={muted} hidden={transport === "WebSocket"} style={transform} />
        <canvas ref={canvas} hidden={transport !== "WebSocket"} style={transform} />
      </div>
      {!live ? (
        <div className="remote-cover">
          <div className="remote-card">
            <h2 className="text-[17px] font-semibold">{error ? `${machine} didn’t open` : machine}</h2>
            {error ? <p role="alert" className="mt-1.5 max-h-40 overflow-auto break-words text-[13px] opacity-75">{error}</p> : <div className="mt-4 text-left"><Steps steps={stages} current={stage} /></div>}
            <div className="mt-5 flex justify-center gap-2">
              <Button size="md" variant="secondary" onPress={onEnd}>Close</Button>
              {error ? <Button size="md" icon={<RotateCcw />} onPress={() => { failures.current = 0; setAttempt(n => n + 1); }}>Try Again</Button> : null}
            </div>
          </div>
        </div>
      ) : null}
      {dropping ? <div className="remote-cover pointer-events-none"><div className="remote-card flex flex-col items-center gap-2"><FileUp className="size-7" /><p className="text-[15px] font-semibold">Drop to send to {machine}</p></div></div> : null}

      <div className="remote-bar">
        <GlassButtonGroup aria-label="Remote desktop" size="lg">
          <GlassButtonGroupItem aria-label="Close" onClick={onEnd}><X /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label="Keyboard" aria-pressed={typing} disabled={!live} onPointerDown={e => e.preventDefault()} onClick={toggleKeyboard}><Keyboard /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={`Paste to ${machine}`} disabled={!live} onClick={() => void paste()}><ClipboardPaste /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={`Copy from ${machine}`} disabled={!live} onClick={() => void pullHostText(true)}><ClipboardCopy /></GlassButtonGroupItem>
          <GlassButtonGroupItem aria-label={`Send files to ${machine}`} onClick={() => picker.current?.click()}><FileUp /></GlassButtonGroupItem>
        </GlassButtonGroup>
        <GlassMenu tempo="quick">
          <GlassMenuTrigger aria-label="More" className="w-12 !px-0"><Ellipsis /></GlassMenuTrigger>
          <GlassMenuContent align="end" side="top" className="[&_svg]:size-4">
            <GlassMenuItem onSelect={() => void toggleAudio()}>{muted ? <Volume2 /> : <VolumeX />}{muted ? "Turn On Sound" : "Mute"}</GlassMenuItem>
            <GlassMenuItem onSelect={() => void fullscreen()}><Maximize />Full Screen</GlassMenuItem>
            {view.scale > 1 ? <GlassMenuItem onSelect={() => setView({ scale: 1, x: 0, y: 0 })}><ZoomOut />Fit to Screen</GlassMenuItem> : null}
            <GlassMenuItem onSelect={() => setStats(s => !s)}><Gauge />{stats ? "Hide Statistics" : "Show Statistics"}</GlassMenuItem>
            <GlassMenuCheckboxItem value="clipboard" checked={share} onCheckedChange={on => { setShare(!!on); remember("remote-clipboard", on ? "on" : "off"); }}>Share Clipboard</GlassMenuCheckboxItem>
            <GlassMenuSeparator />
            {coarse() ? <GlassMenuGroup>
              <GlassMenuLabel>Touch</GlassMenuLabel>
              <GlassMenuRadioGroup value={touch} onValueChange={v => { setTouch(v as TouchMode); remember("remote-touch", String(v)); }}>
                <GlassMenuRadioItem value="trackpad"><MousePointer2 />Trackpad</GlassMenuRadioItem>
                <GlassMenuRadioItem value="direct"><Hand />Touch Screen</GlassMenuRadioItem>
              </GlassMenuRadioGroup>
            </GlassMenuGroup> : null}
            <GlassMenuGroup>
              <GlassMenuLabel>Quality</GlassMenuLabel>
              <GlassMenuRadioGroup value={quality} onValueChange={v => { setQuality(v as Quality); remember("remote-quality", String(v)); }}>
                {Object.entries(qualities).map(([id, q]) => <GlassMenuRadioItem key={id} value={id}>{q.label}</GlassMenuRadioItem>)}
              </GlassMenuRadioGroup>
            </GlassMenuGroup>
          </GlassMenuContent>
        </GlassMenu>
      </div>

      <textarea ref={keyboard} className={`remote-keyboard${typing ? " remote-keyboard--open" : ""}`} aria-label={`Type on ${machine}`} rows={1} autoCapitalize="none" autoComplete="off" autoCorrect="on" spellCheck={false}
        onFocus={() => setTyping(true)} onBlur={() => { setTyping(false); mods.clear(); }} onInput={onType}
        onPaste={e => { const text = e.clipboardData.getData("text/plain"); if (text) { e.preventDefault(); void pasteText(text); } }} />
      {typing && live ? <KeyBar label={`Keys for ${machine}`} modifiers={["ctrl", "alt", "shift", "win"]} held={mods.held} onModifier={mods.toggle} keys={[
        { id: "esc", label: "esc", press: press(VK.escape) }, { id: "tab", label: "tab", press: press(VK.tab) },
        { id: "left", label: arrows.left, name: "Left", press: press(VK.left) }, { id: "up", label: arrows.up, name: "Up", press: press(VK.up) },
        { id: "down", label: arrows.down, name: "Down", press: press(VK.down) }, { id: "right", label: arrows.right, name: "Right", press: press(VK.right) },
        { id: "copy", label: "copy", press: () => { combo(["ctrl"], keyFor("c")!)(); setTimeout(() => void pullHostText(true), 350); } }, { id: "undo", label: "undo", press: combo(["ctrl"], keyFor("z")!) },
        { id: "all", label: "select all", press: combo(["ctrl"], keyFor("a")!) }, { id: "switch", label: "alt tab", press: combo(["alt"], VK.tab) },
        { id: "del", label: "del", press: press(VK.delete) }, { id: "home", label: "home", press: press(VK.home) }, { id: "end", label: "end", press: press(VK.end) },
        { id: "pgup", label: "pg up", press: press(VK.pageUp) }, { id: "pgdn", label: "pg dn", press: press(VK.pageDown) },
        ...Array.from({ length: 12 }, (_, i) => ({ id: `f${i + 1}`, label: `F${i + 1}`, press: press(VK.f1 + i) })),
      ]} /> : null}
      <input ref={picker} type="file" multiple hidden onChange={e => { uploads.add([...(e.target.files ?? [])]); e.target.value = ""; }} />
      {uploads.items.length ? <div className="remote-side"><UploadList uploads={uploads} /></div> : null}
      {live && stats && connection ? <StreamStats connection={connection} /> : null}
      {hostText !== null ? (
        <div className="remote-cover"><div className="remote-card w-[min(26rem,calc(100%-2rem))]">
          <h2 className="text-[17px] font-semibold">Copied on {machine}</h2>
          <textarea readOnly value={hostText} onFocus={e => e.currentTarget.select()} className="field mt-3 h-32 w-full text-left" aria-label={`Text copied on ${machine}`} />
          <div className="mt-4 flex justify-center gap-2">
            <Button size="md" variant="secondary" onPress={() => setHostText(null)}>Close</Button>
            <Button size="md" onPress={async () => { if (await copyText(hostText)) { setHostText(null); setNotice("Copied."); } }}>Copy</Button>
          </div>
        </div></div>
      ) : null}
      {notice ? <div role="status" className="remote-notice">{notice}</div> : null}
      <span className="sr-only">{title}</span>
    </div>
  );
}

function StreamStats({ connection }: { connection: Connection }) {
  const [sample, setSample] = useState<{ reading: StreamReading; rates: ReturnType<typeof streamRates> }>();
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let previous: StreamReading | undefined;
    const poll = async () => {
      try {
        const reading = await connection.readQuality();
        if (stopped) return;
        setSample({ reading, rates: streamRates(reading, previous) });
        previous = reading;
      } catch { /* The last reading stays. */ }
      if (!stopped) timer = setTimeout(poll, 1000);
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [connection]);
  const r = sample?.reading;
  const value = (n?: number, unit = "", digits = 0) => (n === undefined ? "—" : n.toFixed(digits) + unit);
  const rows = [
    ["Path", [connection.transport, r?.protocol, r?.relay && "relayed"].filter(Boolean).join(" · ")],
    ["Bitrate", value(sample?.rates.mbps, " Mbps", 1)], ["Frames", value(sample?.rates.renderedFps ?? sample?.rates.receivedFps, " fps")],
    ["Dropped", value(r?.dropped)], ["Delay", value(r?.rttMs, " ms")],
  ];
  return <dl className="remote-stats" aria-label="Stream statistics">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
