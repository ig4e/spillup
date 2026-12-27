import type { Capability } from "./types";

/** A machine that asks its user, or refuses, before it lets this device do something. */
export interface Refusal {
  machine: string;
  capability: Capability;
  device: string;
  waiting: boolean;
  password?: boolean;
}

export interface Wait {
  refusal: Refusal;
  /** The machine whose door answers, as the API names it: null is the one serving this page. */
  target: string | null;
  cancel: () => void;
  /** Tries again at once, after the password was accepted. */
  retryNow: () => void;
}

const RETRY_MS = 2000;
let current: Wait | null = null;
const listeners = new Set<() => void>();

function publish(wait: Wait | null) {
  current = wait;
  listeners.forEach(l => l());
}

export const approval = {
  current: () => current,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

/** Runs a call until the machine's user allows it, refuses it, or the wait is cancelled here. */
export async function whileAsking<T>(attempt: () => Promise<T>, refusalOf: (error: unknown) => Refusal | undefined, targetOf: (r: Refusal) => string | null): Promise<T> {
  let mine: Wait | null = null;
  let cancelled = false;
  let wake = () => {};
  try {
    for (;;) {
      try {
        return await attempt();
      } catch (error) {
        const refusal = refusalOf(error);
        if (!refusal?.waiting || cancelled) throw error;
        if (!mine) {
          mine = { refusal, target: targetOf(refusal), cancel: () => { cancelled = true; wake(); }, retryNow: () => wake() };
          publish(mine);
        }
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, RETRY_MS);
          wake = () => { clearTimeout(timer); resolve(); };
        });
        if (cancelled) throw new Error(`Stopped waiting for ${refusal.machine || "the other machine"}.`);
      }
    }
  } finally {
    if (mine && current === mine) publish(null);
  }
}
