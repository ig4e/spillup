import { ArrowDown, ArrowUp, Check, LayoutGrid, Minus, Plus, RotateCcw, Scaling } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import { move, sane, type Placed, type Size } from "../lib/board";
import { Button } from "./Button";

export interface Widget { id: string; title: string; sizes: Size[]; render: (size: Size) => ReactNode }

const sizeName: Record<Size, string> = { s: "Small", m: "Medium", l: "Large" };

export function useBoard(key: string, widgets: Widget[], fallback: Placed[]) {
  const known = Object.fromEntries(widgets.map(w => [w.id, w.sizes]));
  const [layout, setLayout] = useState<Placed[]>(() => {
    try { const saved = localStorage.getItem(`board:${key}`); return saved ? sane(JSON.parse(saved), known, fallback) : fallback; } catch { return fallback; }
  });
  const [editing, setEditing] = useState(false);
  const save = useCallback((next: Placed[]) => {
    setLayout(next);
    try { localStorage.setItem(`board:${key}`, JSON.stringify(next)); } catch { /* Kept while this page is open. */ }
  }, [key]);
  const reset = () => { setLayout(fallback); try { localStorage.removeItem(`board:${key}`); } catch { /* Nothing was kept. */ } };
  return { widgets, layout, save, editing, setEditing, reset };
}

export type BoardState = ReturnType<typeof useBoard>;

/** Edit, add and reset, for the page's title. */
export function BoardActions({ board }: { board: BoardState }) {
  const { widgets, layout, save, editing, setEditing, reset } = board;
  const missing = widgets.filter(w => !layout.some(p => p.id === w.id));
  if (!editing) return <Button isIconOnly variant="secondary" aria-label="Edit widgets" icon={<LayoutGrid />} onPress={() => setEditing(true)} />;
  return <>
    <GlassMenu tempo="quick">
      <GlassMenuTrigger aria-label="Add a widget" className="!h-10 !px-4 !text-[14px] lg:!h-8 lg:!px-3.5 lg:!text-[13px]"><Plus />Add</GlassMenuTrigger>
      <GlassMenuContent align="end" className="[&_svg]:size-4">
        {missing.map(w => <GlassMenuItem key={w.id} onSelect={() => save([...layout, { id: w.id, size: w.sizes[0] }])}><Plus />{w.title}</GlassMenuItem>)}
        <GlassMenuItem onSelect={reset}><RotateCcw />Put Back the Original</GlassMenuItem>
      </GlassMenuContent>
    </GlassMenu>
    <Button icon={<Check />} onPress={() => setEditing(false)}>Done</Button>
  </>;
}

/** Widgets the user arranges as on an iPhone: hold and drag to move, and pick a size or take one off while editing. */
export function Board({ board }: { board: BoardState }) {
  const { widgets, layout, save, editing, setEditing } = board;
  const [dragging, setDragging] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const latest = useRef(layout);
  latest.current = layout;
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hold.current), []);

  const over = (x: number, y: number) => {
    for (const el of grid.current?.querySelectorAll<HTMLElement>("[data-widget]") ?? []) {
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return el.dataset.widget!;
    }
    return null;
  };
  const down = (id: string) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if (!editing) {
      // Holding a widget opens editing, as on the Home Screen; a scroll or a tap doesn't.
      if (e.pointerType !== "mouse") hold.current = setTimeout(() => setEditing(true), 550);
      return;
    }
    if ((e.target as Element).closest("button, [role=menuitem]")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(id);
  };
  const drag = (e: PointerEvent<HTMLElement>) => {
    if (!dragging) { if (Math.hypot(e.movementX, e.movementY) > 3) clearTimeout(hold.current); return; }
    const target = over(e.clientX, e.clientY);
    if (target && target !== dragging) save(move(latest.current, dragging, latest.current.findIndex(p => p.id === target)));
  };
  const drop = () => { clearTimeout(hold.current); setDragging(null); };
  const change = (id: string, next: Partial<Placed>) => save(layout.map(p => (p.id === id ? { ...p, ...next } : p)));

  return (
    <div ref={grid} className={`board${editing ? " board--editing" : ""}`}>
      {layout.map((p, i) => {
        const w = widgets.find(x => x.id === p.id);
        if (!w) return null;
        return (
          <section key={p.id} data-widget={p.id} aria-label={w.title} className={`widget widget--${p.size}${dragging === p.id ? " widget--dragging" : ""}`}
            onPointerDown={down(p.id)} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop}>
            {/* While editing, what is inside can't be pressed by accident. */}
            <div className="widget-body" inert={editing}>{w.render(p.size)}</div>
            {editing ? <div className="widget-tools">
              <button type="button" aria-label={`Remove ${w.title}`} onClick={() => save(layout.filter(x => x.id !== p.id))}><Minus /></button>
              <span className="flex-1" />
              <button type="button" aria-label={`Move ${w.title} earlier`} disabled={i === 0} onClick={() => save(move(layout, p.id, i - 1))}><ArrowUp /></button>
              <button type="button" aria-label={`Move ${w.title} later`} disabled={i === layout.length - 1} onClick={() => save(move(layout, p.id, i + 1))}><ArrowDown /></button>
              {w.sizes.length > 1 ? <button type="button" aria-label={`${w.title} is ${sizeName[p.size]}. Change its size`} onClick={() => change(p.id, { size: w.sizes[(w.sizes.indexOf(p.size) + 1) % w.sizes.length] })}><Scaling /></button> : null}
            </div> : null}
          </section>
        );
      })}
      {layout.length ? null : <p className="col-span-full py-16 text-center text-[14px] text-muted">No widgets here. Press Edit, then Add.</p>}
    </div>
  );
}

/** A widget's own title line. */
export function WidgetTitle({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  return <div className="mb-2 flex items-baseline justify-between gap-2"><h2 className="truncate text-[13px] font-semibold">{children}</h2>{detail ? <span className="shrink-0 text-[12px] text-muted">{detail}</span> : null}</div>;
}
