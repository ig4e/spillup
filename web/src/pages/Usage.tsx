import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { Board, BoardActions, WidgetHead, useBoard, type Widget } from "../components/Board";
import { ChoiceMenu } from "../components/Menu";
import { PageBar } from "../components/PageBar";
import { LoadingPane, ProgressLine } from "../components/Progress";
import { DailyChart, Ranking, seriesColor } from "../components/UsageCharts";
import { Group, Row } from "../components/ui";
import type { Placed, Size } from "../lib/board";
import { compact, money } from "../lib/usage";
import { useUsage } from "../lib/useUsage";

const ranges = [{ id: "7", label: "Last 7 Days" }, { id: "30", label: "Last 30 Days" }, { id: "90", label: "Last 90 Days" }] as const;
type Range = (typeof ranges)[number]["id"];

const original: Placed[] = [
  { id: "tokens", size: "s" }, { id: "cost", size: "s" }, { id: "requests", size: "s" }, { id: "cached", size: "s" },
  { id: "days", size: "l" }, { id: "tools", size: "l" }, { id: "models", size: "m" }, { id: "servers", size: "m" },
];

/** What your agents used, from T3 Code on every machine. */
export function UsagePage() {
  const [range, setRange] = useState<Range>("7");
  const u = useUsage(Number(range));
  const { use } = u;
  const figure = (id: string, title: string, value: string, detail: string): Widget => ({
    id, title, sizes: ["s", "m"], render: () => <><WidgetHead>{title}</WidgetHead><div className="widget-foot"><b className="figure">{value}</b><small>{detail}</small></div></>,
  });
  const rows = (size: Size) => size === "l" ? 10 : 4;
  const board = useBoard("usage", [
    figure("tokens", "Tokens", compact(use.tokens), `${compact(use.output)} written`),
    figure("cost", "At API Prices", money(use.cost), "Not what you pay"),
    figure("requests", "Requests", compact(use.requests), "To every model"),
    figure("cached", "From Cache", use.tokens ? `${Math.round(use.cached / Math.max(1, use.cached + use.input) * 100)}%` : "—", "Of what models read"),
    { id: "days", title: "Tokens by Day", sizes: ["l", "m", "x"], render: size => <><WidgetHead>Tokens by Day</WidgetHead><DailyChart use={use} legend={size === "l" || size === "x"} /></> },
    { id: "models", title: "Models", sizes: ["m", "l"], render: size => <><WidgetHead detail="Tokens">Models</WidgetHead><Ranking rows={use.models} limit={rows(size)} unit="tokens" colorOf={seriesColor} /></> },
    { id: "tools", title: "Tools", sizes: ["l", "m"], render: size => <><WidgetHead detail="Times used">Tools</WidgetHead><Ranking rows={u.tools} limit={rows(size)} unit="times" /></> },
    { id: "servers", title: "MCP Servers", sizes: ["m", "l"], render: size => <><WidgetHead detail="Times used">MCP Servers</WidgetHead><Ranking rows={u.servers} limit={rows(size)} unit="times" /></> },
  ], original);

  return <>
    <PageBar title="AI Usage" actions={<>{board.editing ? null : <ChoiceMenu label="Time" icon={<CalendarDays />} value={range} options={ranges} onChange={setRange} />}<BoardActions board={board} /></>} />
    {u.loading ? <LoadingPane>Asking T3 Code on every machine…</LoadingPane> : <>
      <Board board={board} />
      {u.reading.length ? <Group footer="spillup counts tools for the first time. This happens once."><div className="grid gap-2.5 px-4 py-4 text-[14px]"><span>Counting tools</span><ProgressLine label="Counting tools" value={Math.min(...u.reading) || undefined} /></div></Group> : null}
      {u.waiting.length || u.failed.length ? <Group title="Not Included Yet">
        {u.waiting.map(name => <Row key={name} title={name} subtitle="Still being asked" busy />)}
        {u.failed.map(f => <Row key={f.machine} title={f.machine} subtitle={f.why} to="/t3" />)}
      </Group> : null}
      {use.models.length ? <ModelTable models={use.models} /> : null}
    </>}
  </>;
}

function ModelTable({ models }: { models: ReturnType<typeof useUsage>["use"]["models"] }) {
  return (
    <Group title="Every Model">
      <div className="overflow-x-auto px-4 py-2">
        <table className="w-full text-left text-[14px] tabular-nums lg:text-[13px] [&_td]:py-2 [&_td]:pr-4 [&_th]:py-2 [&_th]:pr-4 [&_:is(td,th):not(:first-child)]:text-right">
          <thead className="text-muted"><tr><th className="font-medium">Model</th><th className="font-medium">Tokens</th><th className="font-medium">Written</th><th className="!pr-0 font-medium">API price</th></tr></thead>
          <tbody>{models.map(m => <tr key={m.name} className="border-t-[0.5px] border-separator"><td>{m.name}</td><td>{compact(m.tokens)}</td><td>{compact(m.output)}</td><td className="!pr-0">{money(m.cost)}</td></tr>)}</tbody>
        </table>
      </div>
    </Group>
  );
}
