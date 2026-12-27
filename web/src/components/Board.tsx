import { Check, LayoutGrid, Minus, Plus, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { move, sane, type Placed, type Size } from "../lib/board";
import { Button } from "./Button";
import { ActionMenu } from "./Menu";
import { openPage, pageHref } from "./ui";

/** `to` is the page a press anywhere on the widget opens, as a widget opens its app. */
export interface Widget { id: string; title: string; sizes: Size[]; to?: string; render: (size: Size) => ReactNode }

const sizeName: Record<Size, string> = { s: "Small", m: "Medium", l: "Large" };
const HOLD = 550;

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

/** Edit, add and reset, for the page's bar. */
export function BoardActions({ board }: { board: BoardState }) {
  const { widgets, layout, save, editing, setEditing, reset } = board;
  if (!editing) return <Button variant="secondary" aria-label="Edit widgets" icon={<LayoutGrid />} onPress={() => setEditing(true)} />;
  const missing = widgets.filter(w => !layout.some(p => p.id === w.id));
  return <>
    <ActionMenu label="Add a widget" icon={<Plus />} actions={[
      ...missing.map(w => ({ id: w.id, label: w.title, icon: <Plus />, onSelect: () => save([...layout, { id: w.id, size: w.sizes[0] }]) })),
      { id: "reset", label: "Put Back the Original", icon: <RotateCcw />, onSelect: reset },
    ]} />
    <Button icon={<Check />} onPress={() => setEditing(false)}>Done</Button>
  </>;
}

/** Widgets glide to their new places instead of jumping there. */
function useGlide(layout: Placed[], held: { current: string | null }) {
  const grid = useRef<HTMLDivElement>(null);
  const was = useRef(new Map<string, { x: number; y: number }>());
  useLayoutEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const el of grid.current?.querySelectorAll<HTMLElement>("[data-widget]") ?? []) {
      const id = el.dataset.widget!, now = { x: el.offsetLeft, y: el.offsetTop }, old = was.current.get(id);
      was.current.set(id, now);
      if (still || !old || held.current === id || (old.x === now.x && old.y === now.y)) continue;
      el.animate([{ translate: `${old.x - now.x}px ${old.y - now.y}px` }, { translate: "0 0" }], { duration: 380, easing: "cubic-bezier(0.3, 1.2, 0.4, 1)" });
    }
  }, [layout, held]);
  return grid;
}

/** Widgets arranged as on an iPhone: hold one to edit, then drag it, resize it by its corner, or take it off. */
export function Board({ board }: { board: BoardState }) {
  const { widgets, layout, save, editing, setEditing } = board;
  const [dragging, setDragging] = useState<string | null>(null);
  const held = useRef<string | null>(null);
  const grab = useRef({ x: 0, y: 0 });
  const latest = useRef(layout);
  latest.current = layout;
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  const grid = useGlide(layout, held);
  useEffect(() => () => clearTimeout(hold.current), []);

  /** Keeps the widget under the finger, wherever the grid would put it. */
  const follow = (el: HTMLElement, e: PointerEvent) => {
    const box = grid.current!.getBoundingClientRect();
    el.style.translate = `${e.clientX - box.left - grab.current.x - el.offsetLeft}px ${e.clientY - box.top - grab.current.y - el.offsetTop}px`;
  };
  const under = (e: PointerEvent, own: string) => {
    const box = grid.current!.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    for (const el of grid.current!.querySelectorAll<HTMLElement>("[data-widget]")) {
      if (el.dataset.widget !== own && x >= el.offsetLeft && x <= el.offsetLeft + el.offsetWidth && y >= el.offsetTop && y <= el.offsetTop + el.offsetHeight) return el.dataset.widget!;
    }
    return null;
  };
  const down = (id: string) => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if (!editing) {
      if (e.pointerType !== "mouse") hold.current = setTimeout(() => setEditing(true), HOLD);
      return;
    }
    if ((e.target as Element).closest("button")) return;
    const at = e.currentTarget.getBoundingClientRect();
    grab.current = { x: e.clientX - at.left, y: e.clientY - at.top };
    e.currentTarget.setPointerCapture(e.pointerId);
    held.current = id;
    setDragging(id);
  };
  const drag = (e: PointerEvent<HTMLElement>) => {
    const id = held.current;
    if (!id) { if (Math.hypot(e.movementX, e.movementY) > 3) clearTimeout(hold.current); return; }
    follow(e.currentTarget, e);
    const target = under(e, id);
    if (target) save(move(latest.current, id, latest.current.findIndex(p => p.id === target)));
  };
  const drop = (e: PointerEvent<HTMLElement>) => {
    clearTimeout(hold.current);
    if (!held.current) return;
    const el = e.currentTarget, from = el.style.translate;
    held.current = null;
    el.style.translate = "";
    el.animate([{ translate: from }, { translate: "0 0" }], { duration: 300, easing: "cubic-bezier(0.3, 1.2, 0.4, 1)" });
    setDragging(null);
  };
  const keys = (id: string, i: number) => (e: KeyboardEvent<HTMLElement>) => {
    if (!editing || e.target !== e.currentTarget) return;
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (by) { e.preventDefault(); save(move(layout, id, i + by)); }
    else if (e.key === "Delete" || e.key === "Backspace") save(layout.filter(p => p.id !== id));
    else if (e.key === "Escape") setEditing(false);
  };

  return (
    <div ref={grid} className={`board ${editing ? "board--editing" : ""}`}>
      {layout.map((p, i) => {
        const w = widgets.find(x => x.id === p.id);
        if (!w) return null;
        const next = w.sizes[(w.sizes.indexOf(p.size) + 1) % w.sizes.length];
        return (
          <section key={p.id} data-widget={p.id} aria-label={editing ? `${w.title}. Arrow keys move it, Delete takes it off.` : w.title} tabIndex={editing ? 0 : undefined}
            className={`widget widget--${p.size} ${dragging === p.id ? "widget--dragging" : ""}`}
            onPointerDown={down(p.id)} onPointerMove={drag} onPointerUp={drop} onPointerCancel={drop} onKeyDown={keys(p.id, i)}>
            {/* While editing, what is inside can't be pressed by accident. */}
            <div className="widget-body" inert={editing}>
              {w.to ? <a className="widget-link" href={pageHref(w.to)} aria-label={`Open ${w.title}`} draggable={false} onClick={e => openPage(e, w.to!)} /> : null}
              {w.render(p.size)}
            </div>
            {editing ? <>
              <button type="button" className="widget-remove" aria-label={`Take off ${w.title}`} onClick={() => save(layout.filter(x => x.id !== p.id))}><Minus strokeWidth={3} /></button>
              {w.sizes.length > 1 ? <button type="button" className="widget-resize" aria-label={`${w.title} is ${sizeName[p.size]}. Make it ${sizeName[next]}`} onClick={() => save(layout.map(x => (x.id === p.id ? { ...x, size: next } : x)))} /> : null}
            </> : null}
          </section>
        );
      })}
      {layout.length ? null : <div className="pane col-span-full"><h2>No widgets</h2><p>Press the plus sign to add one.</p></div>}
    </div>
  );
}

/** A widget's first line: what it shows, and at its end what that comes to. */
export function WidgetHead({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  return <div className="widget-head"><h2>{children}</h2>{detail ? <span>{detail}</span> : null}</div>;
}
