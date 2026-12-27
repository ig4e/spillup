import { useMemo } from "react";
import type { OnMachine } from "../lib/fleet";
import { timeLeft } from "../lib/t3";
import type { T3Links } from "../lib/types";
import { OsTile } from "./brand";

interface Node { id: string; name: string; os?: string; kind: "machine" | "client"; x: number; y: number }
interface Edge { from: string; to: string; tone: "success" | "warning" | "danger"; title: string }

const WIDTH = 640;
const ROW = 96;
const tones = { success: "var(--success)", warning: "var(--warning)", danger: "var(--danger)" };

/** Who reaches whom: phones and desktops on the left, the machines they use on the right, and agents' links between machines. */
export function LinkTree({ rows }: { rows: OnMachine<T3Links>[] }) {
  const { nodes, edges, height } = useMemo(() => layout(rows), [rows]);
  const at = new Map(nodes.map(n => [n.id, n]));
  return (
    <figure className="link-tree" aria-label="How your devices and machines are linked">
      <div className="relative mx-auto" style={{ width: "100%", maxWidth: WIDTH, aspectRatio: `${WIDTH} / ${height}` }}>
        <svg viewBox={`0 0 ${WIDTH} ${height}`} className="absolute inset-0 h-full w-full" aria-hidden>
          {edges.map(e => {
            const a = at.get(e.from), b = at.get(e.to);
            if (!a || !b) return null;
            const between = a.kind === "machine";
            // Links between machines bow out to the right, so they never cross the devices' own.
            const d = between ? `M${a.x + 30} ${a.y} C${WIDTH - 6} ${a.y} ${WIDTH - 6} ${b.y} ${b.x + 30} ${b.y}` : `M${a.x + 30} ${a.y} C${(a.x + b.x) / 2} ${a.y} ${(a.x + b.x) / 2} ${b.y} ${b.x - 30} ${b.y}`;
            return <path key={`${e.from}>${e.to}`} d={d} fill="none" stroke={tones[e.tone]} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={e.tone === "danger" ? "2 7" : undefined} opacity="0.85"><title>{e.title}</title></path>;
          })}
        </svg>
        {nodes.map(n => (
          <div key={n.id} className="link-node" style={{ left: `${n.x / WIDTH * 100}%`, top: `${n.y / height * 100}%` }}>
            <OsTile os={n.os} size="lg" />
            <span>{n.name}</span>
          </div>
        ))}
      </div>
      <figcaption className="sr-only"><ul>{edges.map(e => <li key={`${e.from}>${e.to}`}>{e.title}</li>)}</ul></figcaption>
    </figure>
  );
}

export function layout(rows: OnMachine<T3Links>[]) {
  const clients = new Map<string, { name: string; os?: string }>();
  const edges = new Map<string, Edge>();
  const rank = { success: 0, warning: 1, danger: 2 };
  const join = (edge: Edge) => {
    const key = `${edge.from}>${edge.to}`;
    const old = edges.get(key);
    // Several sign-ins of one device: the one that lasts longest is what counts.
    if (!old || rank[edge.tone] < rank[old.tone]) edges.set(key, edge);
  };
  const known = new Set(rows.map(r => r.machine.name));
  for (const { machine, data } of rows) {
    for (const c of data?.clients ?? []) {
      if (c.kind === "agents") continue;
      const name = c.device ?? c.label ?? c.kind;
      if (name === machine.name) continue;
      const left = timeLeft(c.expires);
      if (!known.has(name)) clients.set(name, { name, os: c.os ?? (c.kind === "desktop" ? undefined : "ios") });
      join({ from: known.has(name) ? `m:${name}` : `c:${name}`, to: `m:${machine.name}`, tone: left.tone, title: `${name} uses ${machine.name}: ${left.text}` });
    }
    for (const l of data?.links ?? []) {
      if (!l.device || !known.has(l.device)) continue;
      const left = l.status === "expired" ? { text: "ended", tone: "danger" as const } : timeLeft(l.expires);
      join({ from: `m:${machine.name}`, to: `m:${l.device}`, tone: left.tone, title: `Agents on ${machine.name} work on ${l.device}: ${left.text}` });
    }
  }
  const height = Math.max(rows.length, clients.size, 2) * ROW;
  const place = (count: number, i: number) => height / count * (i + 0.5);
  const right = clients.size ? WIDTH * 0.7 : WIDTH / 2;
  const nodes: Node[] = [
    ...[...clients.values()].map((c, i, all): Node => ({ id: `c:${c.name}`, name: c.name, os: c.os, kind: "client", x: WIDTH * 0.16, y: place(all.length, i) })),
    ...rows.map(({ machine }, i): Node => ({ id: `m:${machine.name}`, name: machine.name, os: machine.os, kind: "machine", x: right, y: place(rows.length, i) })),
  ];
  return { nodes, edges: [...edges.values()], height };
}
