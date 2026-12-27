import { memo, useId, useState, type PointerEvent } from "react";

/** `told` are the numbers to say where they differ from what is drawn, as for a part stacked on another. */
export interface Series { name: string; values: number[]; color: string; told?: number[] }

const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });

/** Recent readings as filled lines, like Activity Monitor's. Point at it for the numbers of one moment. */
export const Graph = memo(function Graph({ series, times, max, format, label }: { series: Series[]; times: string[]; max?: number; format: (n: number) => string; label: string }) {
  const id = useId();
  const [at, setAt] = useState<number | null>(null);
  const top = Math.max(max ?? 0, ...series.flatMap(s => s.values)) || 1;
  const count = times.length;
  const x = (i: number) => i / Math.max(1, count - 1) * 100;
  const y = (v: number) => 98 - v / top * 94;
  const look = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(count - 1, Math.round((e.clientX - box.left) / box.width * (count - 1)))));
  };
  return (
    <figure className="graph" aria-label={label} onPointerMove={look} onPointerDown={look} onPointerLeave={() => setAt(null)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        <defs>{series.map((s, i) => <linearGradient key={i} id={`${id}${i}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={s.color} stopOpacity="0.32" /><stop offset="1" stopColor={s.color} stopOpacity="0.03" /></linearGradient>)}</defs>
        {count > 1 ? series.map((s, i) => {
          const line = s.values.map((v, j) => `${x(j).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
          return <g key={s.name}><polygon points={`0,100 ${line} 100,100`} fill={`url(#${id}${i})`} /><polyline points={line} fill="none" stroke={s.color} strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></g>;
        }) : null}
      </svg>
      {at !== null && times[at] ? <>
        <i className="graph-line" style={{ left: `${x(at)}%` }} />
        <figcaption style={{ left: `clamp(60px, ${x(at)}%, calc(100% - 60px))` }}>
          <span>{time.format(new Date(times[at]))}</span>
          {series.map(s => <b key={s.name}><i style={{ background: s.color }} />{format((s.told ?? s.values)[at] ?? 0)}</b>)}
        </figcaption>
      </> : null}
    </figure>
  );
});
