import { controls, lookAgain, surface } from "virtual:glass-shaders";
import { patience, type Took } from "./glass-patience";
import { NO_CARD, programsFor } from "./glass-programs";

const DONE = "glass-ready", SLOW = "glass-slow";

let arrived = false;
let takes = 0;
const listeners = new Set<() => void>();
/** How often the glass came in on this page: what is drawn with it starts anew each time. */
export const glassTakes = () => takes;
export const onGlass = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };

/** Without WebGL the kit draws the same controls in CSS. It asks once, so this holds until `takeGlass`. */
function goWithout() {
  document.documentElement.dataset.glassWaits = "";
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
    return kind.startsWith("webgl") ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
  } as typeof real;
  giveBack = () => { HTMLCanvasElement.prototype.getContext = real; };
}
let giveBack = () => {};

/** Brings in glass that finished compiling while the page went on without it. For when the page changes anyway. */
export function takeGlass() {
  if (!arrived) return;
  arrived = false;
  giveBack();
  delete document.documentElement.dataset.glassWaits;
  lookAgain();
  takes++;
  listeners.forEach(l => l());
}

/**
 * Glass takes some graphics drivers many seconds to compile, and a page that already has glass on it stands still
 * until they are done. So a worker compiles it first. The dashboard opens when it's ready, or shortly without it.
 */
export async function readyGlass(progress: (part: number) => void) {
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined") return;
  const look = (document.documentElement.dataset.glass ?? "regular") as "clear" | "regular" | "frosted";
  const phone = matchMedia("(width < 64rem)").matches;
  const programs = programsFor(look, phone, surface, controls);
  const key = `${navigator.userAgent}|${look}|${phone}|${programs.length}|${surface[1].length}`;
  const said = (what: string) => { try { return localStorage.getItem(what) === key; } catch { return false; } };
  const say = (what: string) => { try { localStorage.setItem(what, key); } catch { /* It is asked again next time. */ } };
  const last = tookLast(key);
  const began = performance.now();
  const worker = new Worker(new URL("./shader-worker.ts", import.meta.url), { type: "module" });
  const done = new Promise<boolean>(resolve => {
    worker.onmessage = (e: MessageEvent<number>) => {
      if (e.data === NO_CARD) { worker.terminate(); resolve(false); return; }
      progress(e.data);
      if (e.data < 1) return;
      worker.terminate();
      remember(key, { ms: Math.round(performance.now() - began), known: !!last });
      resolve(true);
    };
    worker.onerror = () => resolve(false);
  });
  worker.postMessage(programs);
  const intime = await Promise.race([done, new Promise<undefined>(r => setTimeout(r, patience(last, said(SLOW))))]);
  if (intime) return;
  if (intime === undefined) say(SLOW);
  goWithout();
  void done.then(ok => { arrived = ok; });
}

function tookLast(key: string): Took | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(DONE) ?? "null");
    return kept?.key === key ? kept : undefined;
  } catch { return undefined; }
}

function remember(key: string, took: Took) {
  try { localStorage.setItem(DONE, JSON.stringify({ key, ...took })); } catch { /* It is timed again next time. */ }
}
