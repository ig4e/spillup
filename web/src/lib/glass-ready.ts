import { controls, surface } from "virtual:glass-shaders";
import { NO_CARD, programsFor } from "./glass-programs";

const DONE = "glass-ready", SLOW = "glass-slow";
/** What was compiled before comes from the browser's own store, so a moment tells. The first time gets a little longer, but only once: a slow driver takes minutes. */
const KNOWN_WAIT = 700, FIRST_WAIT = 2500, SLOW_WAIT = 300;

let arrived = false;
/** The glass finished compiling while this page went on without it: the next page that loads has it. */
export const glassArrived = () => arrived;

/** Without WebGL the kit draws the same controls in CSS. It asks once, so this holds until the page loads again. */
function goWithout() {
  document.documentElement.dataset.glassWaits = "";
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
    return kind.startsWith("webgl") ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
  } as typeof real;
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
  const patience = said(DONE) ? KNOWN_WAIT : said(SLOW) ? SLOW_WAIT : FIRST_WAIT;
  const worker = new Worker(new URL("./shader-worker.ts", import.meta.url), { type: "module" });
  const done = new Promise<boolean>(resolve => {
    worker.onmessage = (e: MessageEvent<number>) => {
      if (e.data === NO_CARD) { worker.terminate(); resolve(false); return; }
      progress(e.data);
      if (e.data < 1) return;
      worker.terminate();
      say(DONE);
      resolve(true);
    };
    worker.onerror = () => resolve(false);
  });
  worker.postMessage(programs);
  const intime = await Promise.race([done, new Promise<undefined>(r => setTimeout(r, patience))]);
  if (intime) return;
  if (intime === undefined) say(SLOW);
  goWithout();
  void done.then(ok => { arrived = ok; });
}
