import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { api, type DashboardRead } from "./api";
import { useQuery } from "./hooks";
import { dashboardKey, defaultFreshness } from "./query-cache";
import type { Machine } from "./types";

/** How the API names a machine: null is the one serving this page. */
export const targetOf = (m: Machine) => (m.is_self ? null : m.name);

/** Your machines that run spillup and answer now. */
export function useOnlineMachines() {
  const query = useQuery(api.localManagedMachines, 15_000);
  return { ...query, machines: (query.data?.machines ?? []).filter(m => m.online && !m.expired) };
}

export interface OnMachine<T> {
  machine: Machine;
  data?: T;
  error?: Error;
  loading: boolean;
}

/** Reads the same thing from every machine at once; one that is slow or refuses doesn't hold up the others. */
export function useFleet<T>(machines: Machine[], read: (target: string | null) => DashboardRead<T>, every = 0): { rows: OnMachine<T>[]; reload: () => Promise<void> } {
  const reads = machines.map(m => read(targetOf(m)));
  const results: UseQueryResult<T>[] = useQueries({
    queries: reads.map(r => {
      const path = r.queryPath(null);
      return { queryKey: dashboardKey(path), queryFn: () => r.fetchPath(path), staleTime: every || defaultFreshness, refetchInterval: every || (false as const) };
    }),
  });
  return {
    rows: machines.map((machine, i) => ({
      machine, data: results[i].data, loading: results[i].isPending,
      error: results[i].data === undefined ? results[i].error ?? undefined : undefined,
    })),
    reload: async () => { await Promise.all(results.map(r => r.refetch({ cancelRefetch: false }))); },
  };
}
