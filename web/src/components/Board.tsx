import { Check, LayoutGrid, Minus, Plus, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as Press, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { fit, move, pack, rowsOf, sameLayout, sane, settle, type Placed, type Size, type Spot } from "../lib/board";
import { useDesktop } from "../lib/hooks";
import { Button } from "./Button";
import { ActionMenu } from "./Menu";
import { openPage, pageHref } from "./ui";

/** `to` is the page a press anywhere on the widget opens, as a widget opens its app. */
export interface Widget { id: string; title: string; sizes: Size[]; to?: string; render: (size: Size) => ReactNode }

const sizeName: Record<Size, string> = { s: "Small", m: "Medium", l: "Large", x: "Extra Large" };
/** How long a finger rests on a widget to arrange the page. */
const HOLD = 550;
/** How near the window's edge a held widget scrolls the page, and how fast. */
const EDGE = 90, SCROLL = 9;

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
  return { widgets, layout, show: setLayout, save, editing, setEditing, reset };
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

/** A widget in a hand: moved, or resized by its corner. `spot` is where it was picked up; it stays there for the page's layout. */
interface Held { id: string; how: "move" | "size"; spot: Spot }
interface Grip extends Held { el: HTMLElement; base: Placed[]; box: { left: number; top: number; width: number; height: number }; dx: number; dy: number; x: number; y: number; moved: boolean }

const place = (s: Spot) => ({ "--x": s.x, "--y": s.y, "--w": s.w, "--h": s.h }) as CSSProperties;

/** Widgets arranged as on an iPad: drag one to move it, drag its corner to resize it, and the others make room. */
export function Board({ board }: { board: BoardState }) {
  const { widgets, layout, show, save, editing, setEditing } = board;
  const columns = useDesktop() ? 4 : 2;
  const known = layout.filter(p => widgets.some(w => w.id === p.id));
  const away = layout.filter(p => !known.includes(p));
  const spots = pack(known, columns);
  const [held, setHeld] = useState<Held | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const grip = useRef<Grip | null>(null);
  const now = useRef({ known, away, columns });
  now.current = { known, away, columns };
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waiting.current), []);
  // While widgets move, only their places change and never their order in the document: moving an element there ends its motion and lets go of the pointer.
  const order = useRef<string[]>([]);
  order.current = editing ? [...order.current.filter(id => known.some(p => p.id === id)), ...known.map(p => p.id).filter(id => !order.current.includes(id))] : known.map(p => p.id);

  /** Puts the held widget where the pointer is, and has the others make room. */
  const follow = useCallback(() => {
    const g = grip.current, box = grid.current?.getBoundingClientRect();
    if (!g || !box) return;
    const { columns, known, away } = now.current;
    const css = getComputedStyle(grid.current!), gap = parseFloat(css.getPropertyValue("--gap")), cell = parseFloat(css.getPropertyValue("--cell"));
    const pitch = { x: (box.width + gap) / columns, y: cell + gap };
    const x = g.x - box.left - g.dx, y = g.y - box.top - g.dy;
    let next: Placed[];
    if (g.how === "move") {
      g.el.style.translate = `${x - g.box.left}px ${y - g.box.top}px`;
      next = settle(g.base, g.id, columns, { x: (x + g.box.width / 2 + gap / 2) / pitch.x, y: (y + g.box.height / 2 + gap / 2) / pitch.y });
    } else {
      const width = Math.max(pitch.x * 0.8, Math.min(box.width - g.box.left, x)), height = Math.max(cell * 0.8, y);
      g.el.style.width = `${width}px`;
      g.el.style.height = `${height}px`;
      const size = fit(widgets.find(w => w.id === g.id)!.sizes, columns, (width + gap) / pitch.x, (height + gap) / pitch.y);
      next = g.base.map(p => (p.id === g.id ? { ...p, size } : p));
    }
    if (!sameLayout(next, known)) show([...next, ...away]);
    // The widgets on offer don't change under a hand.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  const pick = (id: string, how: Held["how"], el: HTMLElement, e: Press) => {
    const box = grid.current!.getBoundingClientRect(), at = { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
    const spot = spots[known.findIndex(p => p.id === id)];
    const x = e.clientX - box.left, y = e.clientY - box.top;
    // Moving keeps the point that was taken under the pointer; resizing keeps the corner there.
    const [dx, dy] = how === "move" ? [x - at.left, y - at.top] : [x - at.width, y - at.height];
    grip.current = { id, how, spot, el, base: known, box: at, dx, dy, x: e.clientX, y: e.clientY, moved: false };
    setHeld({ id, how, spot });
  };

  useEffect(() => {
    if (!held) return;
    let frame = 0;
    const scroll = () => {
      const g = grip.current;
      if (!g) return;
      const by = g.y > innerHeight - EDGE ? SCROLL : g.y < EDGE ? -SCROLL : 0;
      if (by && g.moved) { scrollBy(0, by); follow(); }
      frame = requestAnimationFrame(scroll);
    };
    const track = (e: PointerEvent) => {
      const g = grip.current;
      if (!g) return;
      g.moved ||= Math.hypot(e.clientX - g.x, e.clientY - g.y) > 3;
      if (!g.moved) return;
      g.x = e.clientX; g.y = e.clientY;
      follow();
    };
    const drop = () => {
      const g = grip.current;
      if (!g) return;
      grip.current = null;
      const { el } = g, from = { x: g.box.left + (parseFloat(el.style.translate) || 0), y: g.box.top + (parseFloat(el.style.translate.split(" ")[1]) || 0) };
      if (g.how === "move") el.style.transition = "none";
      flushSync(() => { setHeld(null); save([...now.current.known, ...now.current.away]); });
      el.style.translate = "";
      if (g.how === "size") { el.style.width = el.style.height = ""; return; }
      el.animate([{ translate: `${from.x - el.offsetLeft}px ${from.y - el.offsetTop}px` }, { translate: "0 0" }], { duration: 320, easing: "cubic-bezier(0.25, 1.1, 0.4, 1)" });
      requestAnimationFrame(() => { el.style.transition = ""; });
    };
    frame = requestAnimationFrame(scroll);
    window.addEventListener("pointermove", track);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", drop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", track);
      window.removeEventListener("pointerup", drop);
      window.removeEventListener("pointercancel", drop);
    };
  }, [held, follow, save]);

  const resize = (id: string, by: 1 | -1) => save(layout.map(p => {
    if (p.id !== id) return p;
    const sizes = widgets.find(w => w.id === id)!.sizes;
    return { ...p, size: sizes[(sizes.indexOf(p.size) + by + sizes.length) % sizes.length] };
  }));
  const keys = (id: string, i: number) => (e: KeyboardEvent<HTMLElement>) => {
    if (!editing || e.target !== e.currentTarget) return;
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (by) { e.preventDefault(); save([...move(known, id, i + by), ...away]); }
    else if (e.key === "+" || e.key === "=") resize(id, 1);
    else if (e.key === "-") resize(id, -1);
    else if (e.key === "Delete" || e.key === "Backspace") save(layout.filter(p => p.id !== id));
    else if (e.key === "Escape") setEditing(false);
  };
  const rest = (e: Press) => { if (!editing && e.pointerType !== "mouse") waiting.current = setTimeout(() => setEditing(true), HOLD); };
  const stir = (e: Press) => { if (Math.hypot(e.movementX, e.movementY) > 3) clearTimeout(waiting.current); };

  const slot = held ? spots[known.findIndex(p => p.id === held.id)] : undefined;
  return (
    <div ref={grid} className={`board ${editing ? "board--editing" : ""}`} style={{ "--rows": rowsOf(spots) } as CSSProperties}>
      {slot ? <div className="widget-slot" style={place(slot)} aria-hidden /> : null}
      {order.current.map(id => {
        const i = known.findIndex(p => p.id === id), p = known[i], w = widgets.find(x => x.id === id)!;
        const inHand = held?.id === id ? held : undefined;
        return (
          <section key={id} data-widget={id} style={place(inHand?.spot ?? spots[i])} className={`widget widget--${p.size} ${inHand ? "widget--held" : ""}`} tabIndex={editing ? 0 : undefined}
            aria-label={editing ? `${w.title}, ${sizeName[p.size]}. Arrow keys move it, plus and minus resize it, Delete takes it off.` : w.title}
            onPointerDown={e => { if (e.button !== 0) return; if (!editing) rest(e); else if (!(e.target as Element).closest("button")) { e.preventDefault(); e.currentTarget.focus({ preventScroll: true }); pick(id, "move", e.currentTarget, e); } }}
            onPointerMove={stir} onPointerUp={() => clearTimeout(waiting.current)} onPointerCancel={() => clearTimeout(waiting.current)} onKeyDown={keys(id, i)}>
            {/* While editing, what is inside can't be pressed by accident. */}
            <div className="widget-body" inert={editing}>
              {w.to ? <a className="widget-link" href={pageHref(w.to)} aria-label={`Open ${w.title}`} draggable={false} onClick={e => openPage(e, w.to!)} /> : null}
              {w.render(p.size)}
            </div>
            {editing ? <>
              <button type="button" className="widget-remove" aria-label={`Take off ${w.title}`} onClick={() => save(layout.filter(x => x.id !== id))}><Minus strokeWidth={3} /></button>
              {w.sizes.length > 1 ? <button type="button" className="widget-resize" aria-label={`Resize ${w.title}`} tabIndex={-1}
                onPointerDown={e => { if (e.button === 0) { e.preventDefault(); pick(id, "size", e.currentTarget.parentElement!, e); } }} /> : null}
            </> : null}
          </section>
        );
      })}
      {known.length ? null : <div className="pane"><h2>No widgets</h2><p>Press the plus sign to add one.</p></div>}
    </div>
  );
}

/** A widget's first line: what it shows, and at its end what that comes to. */
export function WidgetHead({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  return <div className="widget-head"><h2>{children}</h2>{detail ? <span>{detail}</span> : null}</div>;
}
