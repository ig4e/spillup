import { api } from "./api";
import { useQuery } from "./hooks";

export const useMachineStats = (target: string | null) => useQuery(api.statsOf(target), 3000);
