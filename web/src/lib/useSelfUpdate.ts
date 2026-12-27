import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { useQuery, useRemote } from "./hooks";
import type { UpdateProgress } from "./types";

const lively = 1000, quiet = 15_000;

/** The spillup this page came from; an update brings a new page with it. */
let pageVersion: string | undefined;

/** An update as it goes. It restarts the spillup that answers, so a silence while it runs is part of it. */
export function useSelfUpdate(current: string | undefined, reloadState: () => Promise<void>) {
  const remote = useRemote();
  const [every, setEvery] = useState(quiet);
  const progress = useQuery(api.updateProgress, every);
  const data = progress.data;
  if (!remote && current) pageVersion ??= current;

  const was = useRef(false);
  const running = data?.running === true;
  useEffect(() => setEvery(running ? lively : quiet), [running]);
  useEffect(() => {
    if (was.current && !running) {
      if (!remote && data?.version && pageVersion && data.version !== pageVersion) window.location.reload();
      else void reloadState();
    }
    was.current = running;
  }, [running, data?.version, remote, reloadState]);

  return { progress: data, restarting: running && !!progress.refreshError, reload: progress.reload };
}

/** What to say of it in a line, and how far the line under it is. */
export function describeUpdate(progress: UpdateProgress, restarting: boolean): { text: string; value?: number } {
  if (restarting) return { text: "Restarting spillup…" };
  const { phase = "Starting", part, step, total } = progress;
  if (part) return { text: `${phase} · ${Math.round(part * 100)}%`, value: part };
  if (step && total) return { text: `${phase} · ${step} of ${total}`, value: (step - 1) / total };
  return { text: `${phase}…` };
}

/** A failure is told as "what: why". */
export function splitFailure(failure: string): { what: string; why: string } {
  const at = failure.indexOf(": ");
  return at < 0 ? { what: "Update", why: failure } : { what: failure.slice(0, at), why: failure.slice(at + 2) };
}
