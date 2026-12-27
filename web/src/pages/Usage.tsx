import { useState } from "react";
import { Board, BoardActions, WidgetTitle, useBoard, type Widget } from "../components/Board";
import { ProgressLine } from "../components/Progress";
import { DailyChart, Ranking, seriesColor } from "../components/UsageCharts";
import { Group, GroupSkeleton, LargeTitle, Row, Segmented } from "../components/ui";
import { compact, money } from "../lib/usage";
import { useUsage } from "../lib/useUsage";

const ranges = [{ id: "7", label: "Week" }, { id: "30", label: "Month" }, { id: "90", label: "3 Months" }] as const;

/** What your agents used, from T3 Code on every machine. */
export function UsagePage() {
  const [range, setRange] = useState<(typeof ranges)[number]["id"]>("7");
  const u = useUsage(Number(range));
  const { use } = u;
  const figure = (id: string, title: string, value: string, detail?: string): Widget => ({
    id, title, sizes: ["s", "m"], render: () => <><WidgetTitle>{title}</WidgetTitle><div className="widget-figure">{value}</div>{detail ? <p className="mt-1 text-[12px] text-muted">{detail}</p> : null}</>,
  });
  const board = useBoard("usage", [
    figure("tokens", "Tokens", compact(use.tokens), `${compact(use.output)} written by models`),
    figure("cost", "At API Prices", money(use.cost), "Not what your plan charges"),
    figure("requests", "Requests", compact(use.requests)),
    figure("cached", "From Cache", use.tokens ? `${Math.round(use.cached / Math.max(1, use.cached + use.input) * 100)}%` : "—", "of what models read"),
    { id: "days", title: "Tokens by Day", sizes: ["l", "m"], render: () => <><WidgetTitle>Tokens by Day</WidgetTitle><DailyChart use={use} /></> },
    { id: "models", title: "Models", sizes: ["m", "l"], render: () => <><WidgetTitle detail="tokens">Models</WidgetTitle><Ranking rows={use.models} limit={6} unit="tokens" colorOf={seriesColor} /></> },
    { id: "tools", title: "Tools", sizes: ["m", "l"], render: () => <><WidgetTitle detail="times used">Tools</WidgetTitle><Ranking rows={u.tools} limit={8} unit="times" /></> },
    { id: "servers", title: "MCP Servers", sizes: ["m", "l"], render: () => <><WidgetTitle detail="times used">MCP Servers</WidgetTitle><Ranking rows={u.servers} limit={8} unit="times" /></> },
  ], [{ id: "tokens", size: "s" }, { id: "cost", size: "s" }, { id: "requests", size: "s" }, { id: "cached", size: "s" }, { id: "days", size: "l" }, { id: "models", size: "m" }, { id: "servers", size: "m" }, { id: "tools", size: "l" }]);

  return (
    <>
      <LargeTitle title="AI Usage" center={<Segmented label="Time" value={range} onChange={setRange} options={[...ranges]} />} actions={<BoardActions board={board} />} />
      {u.loading ? <><p role="status" className="mb-3 text-center text-[13px] text-muted">Asking T3 Code on every machine…</p><GroupSkeleton rows={5} /></> : <>
        {u.waiting.length ? <p role="status" className="mb-3 text-center text-[13px] text-muted">Still waiting for {u.waiting.join(", ")}…</p> : null}
        {u.reading.length ? <div className="mb-4"><ProgressLine label="Counting tools" value={Math.min(...u.reading) || undefined} /><p className="mt-1.5 text-center text-[12px] text-muted">Counting tools for the first time. This happens once.</p></div> : null}
        <Board board={board} />
        {u.failed.length ? <Group className="mt-6" title="Not included">{u.failed.map(f => <Row key={f.machine} title={f.machine} subtitle={f.why} to="/t3" />)}</Group> : null}
        {use.models.length ? (
          <details className="mt-6 rounded-[18px] bg-surface px-4 py-3 text-[13px]"><summary className="cursor-pointer font-semibold">Show as a table</summary>
            <div className="mt-3 overflow-x-auto"><table className="w-full text-left tabular-nums"><thead className="text-muted"><tr><th className="py-1.5 pr-3 font-medium">Model</th><th className="pr-3 font-medium">Tokens</th><th className="pr-3 font-medium">Written</th><th className="font-medium">API price</th></tr></thead>
              <tbody>{use.models.map(m => <tr key={m.name} className="border-t border-separator"><td className="py-1.5 pr-3">{m.name}</td><td className="pr-3">{m.tokens.toLocaleString()}</td><td className="pr-3">{m.output.toLocaleString()}</td><td>{money(m.cost)}</td></tr>)}</tbody></table></div>
          </details>
        ) : null}
      </>}
    </>
  );
}
