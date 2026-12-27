import { useMemo, useState } from "react";
import { compact, type DayUse, type FleetUse, type Slice } from "../lib/usage";

/** Models keep their colour whatever the range shows: by name, in the order they were first ranked. */
const SLOTS = 5;
export const seriesColor = (i: number) => (i < SLOTS ? `var(--series-${i + 1})` : "var(--series-other)");
const dayName = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });
const parse = (day: string) => new Date(`${day}T12:00:00`);

/** Tokens per day, stacked by model. Point at a day for its numbers; the table says the same. */
export function DailyChart({ use, height = 150 }: { use: FleetUse; height?: number }) {
  const [at, setAt] = useState<number | null>(null);
  const top = use.models.slice(0, SLOTS).map(m => m.name);
  const max = Math.max(1, ...use.days.map(d => d.tokens));
  const shown = at !== null ? use.days[at] : null;
  const parts = (d: DayUse) => {
    const named = top.map((name, i) => ({ name, tokens: d.models[name] ?? 0, color: seriesColor(i) }));
    const other = d.tokens - named.reduce((s, p) => s + p.tokens, 0);
    return other > 0 ? [...named, { name: "Other", tokens: other, color: seriesColor(SLOTS) }] : named;
  };
  const labels = use.days.length > 10 ? Math.ceil(use.days.length / 5) : 1;
  return (
    <figure className="usage-chart">
      <div className="usage-plot" style={{ height }} onPointerLeave={() => setAt(null)}>
        <span className="usage-max">{compact(max)}</span>
        {use.days.map((d, i) => (
          <button key={d.day} type="button" className="usage-day" data-on={at === i || undefined} aria-label={`${dayName.format(parse(d.day))}: ${compact(d.tokens)} tokens`}
            onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)}>
            {/* The largest model sits on the baseline. */}
            <span style={{ height: `${d.tokens / max * 100}%` }}>{parts(d).filter(p => p.tokens).reverse().map(p => <i key={p.name} style={{ flexGrow: p.tokens, background: p.color }} />)}</span>
          </button>
        ))}
      </div>
      <div className="usage-axis" aria-hidden>{use.days.map((d, i) => <span key={d.day}>{i % labels === 0 ? parse(d.day).toLocaleDateString(undefined, use.days.length > 7 ? { day: "numeric", month: "short" } : { weekday: "short" }) : ""}</span>)}</div>
      <figcaption className="usage-legend" aria-live="off">
        {shown ? <strong>{dayName.format(parse(shown.day))}</strong> : null}
        {(shown ? parts(shown) : use.models.slice(0, SLOTS).map((m, i) => ({ name: m.name, tokens: m.tokens, color: seriesColor(i) }))).map(p => (
          <span key={p.name}><i style={{ background: p.color }} />{p.name}<b>{compact(p.tokens)}</b></span>
        ))}
      </figcaption>
    </figure>
  );
}

/** The most used of something, longest first. */
export function Ranking({ rows, limit, unit, colorOf }: { rows: Slice[]; limit: number; unit: string; colorOf?: (i: number) => string }) {
  const shown = useMemo(() => rows.slice(0, limit), [rows, limit]);
  const max = Math.max(1, ...shown.map(r => r.tokens));
  if (!shown.length) return <p className="py-4 text-[13px] text-muted">Nothing used in this time.</p>;
  return (
    <ol className="flex flex-col gap-2.5">
      {shown.map((r, i) => (
        <li key={r.name} title={`${r.name}: ${r.tokens.toLocaleString()} ${unit}`}>
          <div className="mb-1 flex justify-between gap-3 text-[13px]"><span className="truncate">{r.name}</span><span className="shrink-0 tabular-nums text-muted">{compact(r.tokens)}</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]"><div className="h-full rounded-full" style={{ width: `${Math.max(1.5, r.tokens / max * 100)}%`, background: colorOf?.(i) ?? "var(--series-1)" }} /></div>
        </li>
      ))}
    </ol>
  );
}
