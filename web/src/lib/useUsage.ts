import { useMemo } from "react";
import { api } from "./api";
import { useFleet, useOnlineMachines } from "./fleet";
import { lastDays, mergeTools, mergeUsage } from "./usage";

/** What agents used on every machine that is on, over the last days. */
export function useUsage(days: number) {
  const fleet = useOnlineMachines();
  const t3 = useFleet(fleet.machines, m => api.t3UsageOf(m, days), 60_000);
  const tools = useFleet(fleet.machines, m => api.toolUseOf(m, days), 60_000);
  const range = useMemo(() => lastDays(days), [days]);
  const stamp = t3.rows.map(r => r.data).concat(tools.rows.map(r => r.data) as never[]);
  return useMemo(() => {
    const readings = t3.rows.flatMap(r => (r.data ? [r.data] : []));
    const counts = tools.rows.flatMap(r => (r.data ? [r.data] : []));
    return {
      use: mergeUsage(readings, range), tools: mergeTools(counts, "tools", range), servers: mergeTools(counts, "servers", range),
      loading: fleet.loading || (!readings.length && t3.rows.some(r => r.loading)),
      waiting: t3.rows.filter(r => r.loading).map(r => r.machine.name),
      failed: t3.rows.filter(r => r.error).map(r => ({ machine: r.machine.name, why: r.error!.message })),
      reading: counts.filter(c => c.reading).map(c => c.progress),
      answered: readings.length,
    };
    // The merged numbers change only with what the machines answered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, fleet.loading, t3.rows.length, ...stamp]);
}
