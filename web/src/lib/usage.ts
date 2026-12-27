import type { T3Usage, ToolUse } from "./types";

export interface Slice { name: string; tokens: number }
export interface DayUse { day: string; tokens: number; models: Record<string, number> }
export interface FleetUse {
  days: DayUse[];
  models: (Slice & { provider: string; output: number; cost: number })[];
  tokens: number; output: number; cached: number; input: number; cost: number; requests: number;
}

const total = (b: T3Usage["buckets"][number]) => b.input + b.cached + b.written + b.output;

/** Adds up every machine's T3 Code. Two that read the same folder, such as a desktop app and its WSL, count once. */
export function mergeUsage(machines: T3Usage[], days: string[]): FleetUse {
  const seen = new Set<string>();
  const perDay = new Map(days.map(day => [day, { day, tokens: 0, models: {} as Record<string, number> }]));
  const models = new Map<string, FleetUse["models"][number]>();
  const out: FleetUse = { days: [...perDay.values()], models: [], tokens: 0, output: 0, cached: 0, input: 0, cost: 0, requests: 0 };
  for (const m of machines) {
    // A source is "host|provider|folder|volume"; a provider counts here only if some folder of its is new.
    const fresh = new Set(m.sources.filter(s => !seen.has(s)).map(s => s.split("|")[1]));
    m.sources.forEach(s => seen.add(s));
    for (const b of m.buckets) {
      if (!fresh.has(b.provider)) continue;
      const day = perDay.get(b.day);
      if (!day) continue;
      const tokens = total(b);
      day.tokens += tokens;
      day.models[b.model] = (day.models[b.model] ?? 0) + tokens;
      const model = models.get(b.model) ?? { name: b.model, provider: b.provider, tokens: 0, output: 0, cost: 0 };
      model.tokens += tokens; model.output += b.output; model.cost += b.cost_usd;
      models.set(b.model, model);
      out.tokens += tokens; out.output += b.output; out.cached += b.cached; out.input += b.input + b.written;
      out.cost += b.cost_usd; out.requests += b.requests;
    }
  }
  out.models = [...models.values()].sort((a, b) => b.tokens - a.tokens);
  return out;
}

export function mergeTools(machines: ToolUse[], kind: "tools" | "servers", days: string[]): Slice[] {
  const wanted = new Set(days);
  const counts = new Map<string, number>();
  for (const m of machines) for (const [day, use] of Object.entries(m.days)) {
    if (!wanted.has(day)) continue;
    for (const [name, n] of Object.entries(use[kind])) {
      if (kind === "tools" && name.startsWith("mcp__")) continue; // counted under its server
      counts.set(name, (counts.get(name) ?? 0) + n);
    }
  }
  return [...counts].map(([name, tokens]) => ({ name, tokens })).sort((a, b) => b.tokens - a.tokens);
}

export function lastDays(n: number, now = new Date()): string[] {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1 - i));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  });
}

const short = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const compact = (n: number) => short.format(n);
export const money = (n: number) => new Intl.NumberFormat(undefined, { style: "currency", currency: "USD", maximumFractionDigits: n < 100 ? 2 : 0 }).format(n);
