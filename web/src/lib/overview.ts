import { createContext, useContext } from "react";
import type { Query } from "./hooks";
import type { Overview } from "./types";

export const OverviewContext = createContext<Query<Overview> | null>(null);

export function useOverview() {
  const q = useContext(OverviewContext);
  if (!q) throw new Error("useOverview outside the app");
  return q;
}
