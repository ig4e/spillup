import { useIsFetching, useQuery as useTanStackQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api, currentRemote, queryPath, subscribeRemote, syncRemote, type DashboardRead } from "./api";
import { dashboardClient, dashboardKey, defaultFreshness } from "./query-cache";
import { aboutOneMachine } from "./scope";
import { takeGlass } from "./glass-ready";
import { pageHeld } from "./held";
import { turnPage } from "./page-turn";
import { toast } from "./toast";
import type { Done, SetupProgress } from "./types";

export interface Query<T> {
  data?: T;
  error?: Error;
  refreshError?: Error;
  loading: boolean;
  reload: () => Promise<void>;
}

export function prefetchQuery<T>(read: DashboardRead<T>, staleTime = defaultFreshness) {
  const path = read.queryPath(currentRemote());
  return dashboardClient.prefetchQuery({ queryKey: dashboardKey(path), queryFn: () => read.fetchPath(path), staleTime });
}

export function useQuery<T>(load: DashboardRead<T>, every?: number): Query<T>;
export function useQuery<T>(load: () => Promise<T>, every: number, key: string): Query<T>;
export function useQuery<T>(load: DashboardRead<T> | (() => Promise<T>), every = 0, customKey?: string): Query<T> {
  const machine = useRemote();
  const tagged = "queryPath" in load;
  const path = tagged ? load.queryPath(machine) : queryPath("@" + customKey, machine);
  const query = useTanStackQuery({
    queryKey: dashboardKey(path),
    queryFn: tagged ? () => load.fetchPath(path) : load,
    staleTime: every || defaultFreshness,
    refetchInterval: every || false,
  });
  const { refetch } = query;
  const reload = useCallback(async () => { await refetch({ cancelRefetch: false }); }, [refetch]);
  const { data, error: problem, isPending } = query;
  return useMemo(() => ({
    data,
    error: data === undefined ? problem ?? undefined : undefined,
    refreshError: data !== undefined ? problem ?? undefined : undefined,
    loading: isPending,
    reload,
  }), [data, problem, isPending, reload]);
}

/** Resumes a running local task on page load and polls without stacking requests. */
export function useTaskProgress(task: string) {
  const [progress, setProgress] = useState<SetupProgress | null>(null);
  const [connectionError, setConnectionError] = useState("");
  const tracking = progress?.running === true;

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await api.setupProgress();
        if (disposed) return;
        setConnectionError("");
        if ((!next.task || next.task === task) && (tracking || next.running)) {
          if (next.running || next.done) setProgress(next);
          else setProgress({ running: false, done: true, failed: "The service lost track of this task.", log: [] });
        } else if (tracking && next.task !== task) {
          setProgress({ running: false, done: true, failed: "Another task replaced this one.", log: [] });
        }
        if (tracking && next.running && (!next.task || next.task === task)) timer = setTimeout(poll, 1000);
      } catch (e) {
        if (disposed || !tracking) return;
        setConnectionError((e as Error).message);
        timer = setTimeout(poll, 2500);
      }
    }
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [task, tracking]);

  return { progress, setProgress, connectionError };
}

let busyCount = 0;
const busyListeners = new Set<() => void>();
const setBusy = (delta: number) => {
  busyCount += delta;
  busyListeners.forEach((l) => l());
};

/** Whether an action is running or something is loading for the first time, for the bar across the top. */
export function useBusy() {
  const loading = useIsFetching({ predicate: q => q.state.data === undefined && q.state.status === "pending" });
  const acting = useSyncExternalStore(
    (l) => {
      busyListeners.add(l);
      return () => busyListeners.delete(l);
    },
    () => busyCount > 0,
  );
  return acting || loading > 0;
}

/** Runs a change, toasts its answer, then refreshes what it changed. */
export function useAction() {
  const [pending, setPending] = useState<string | null>(null);
  const run = useCallback(async (key: string, change: () => Promise<Done>, after?: () => unknown) => {
    setPending(key);
    setBusy(1);
    try {
      const done = await change();
      toast.success(done.message);
      await after?.();
      return true;
    } catch (e) {
      toast.danger((e as Error).message);
      return false;
    } finally {
      setPending(null);
      setBusy(-1);
    }
  }, []);
  return { pending, run };
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
/** Another page is shown: the moment for glass that wasn't ready before. */
const arrive = () => { notify(); if (!pageHeld()) takeGlass(); };

let shown = window.location.pathname;
let depth = window.history.state?.depth ?? 0;
window.addEventListener("popstate", event => {
  const from = shown, was = depth;
  shown = window.location.pathname;
  depth = historyDepth();
  // A swipe back on a phone already moved the page.
  if (event.hasUAVisualTransition) notify();
  else void turnPage(from, shown, depth < was ? "back" : "forward", arrive);
});

export function navigate(to: string) {
  if (to === window.location.pathname + window.location.search) return;
  const target = new URL(to, window.location.origin);
  const machine = currentRemote();
  if (machine && aboutOneMachine(target.pathname)) target.searchParams.set("machine", machine);
  const address = target.pathname + target.search + target.hash;
  // The same page under another address, such as one whose request was taken up, isn't a step to go back to.
  if (target.pathname === window.location.pathname) {
    window.history.replaceState(window.history.state, "", address);
    notify();
    syncRemote();
    return;
  }
  const from = shown;
  shown = target.pathname;
  void turnPage(from, shown, "forward", () => {
    window.history.pushState({ depth: ++depth }, "", address);
    window.scrollTo({ top: 0 });
    arrive();
    syncRemote();
  });
}

const historyDepth = (): number => window.history.state?.depth ?? 0;

/** Whether the dashboard itself has a page to go back to, so Back never leaves it. */
export const canGoBack = () => historyDepth() > 0;

const wide = window.matchMedia("(min-width: 64rem)");

/** Whether the window is wide enough for the desktop layout (Tailwind's lg). */
export function useDesktop() {
  return useSyncExternalStore(
    (l) => {
      wide.addEventListener("change", l);
      return () => wide.removeEventListener("change", l);
    },
    () => wide.matches,
  );
}

export function usePath() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => window.location.pathname,
  );
}

/** The machine whose dashboard is shown, or null for this one. */
export function useRemote() {
  return useSyncExternalStore(subscribeRemote, currentRemote);
}

/** One value from the address, such as which machine a link opens the page on. */
export function useParam(name: string) {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => new URLSearchParams(window.location.search).get(name),
  );
}
