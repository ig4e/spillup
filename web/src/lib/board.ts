export type Size = "s" | "m" | "l" | "x";
export interface Placed { id: string; size: Size }
/** Where a widget is, in cells. */
export interface Spot { x: number; y: number; w: number; h: number }

/** How many columns and rows each size takes, as on an iPad's Home Screen. */
const span: Record<Size, [w: number, h: number]> = { s: [1, 1], m: [2, 1], l: [2, 2], x: [4, 2] };
const spanIn = (size: Size, columns: number): [number, number] => [Math.min(span[size][0], columns), span[size][1]];

/** The sizes of a widget. One about a machine, such as "load:desktop", stays while that machine is unknown. */
const sizesOf = (known: Record<string, Size[]>, id: string) => known[id] ?? known[id.split(":")[0]];

/** Keeps a saved layout usable: widgets that no longer exist go, repeats go, and sizes a widget can't have fall back. */
export function sane(saved: unknown, known: Record<string, Size[]>, fallback: Placed[]): Placed[] {
  if (!Array.isArray(saved)) return fallback;
  const seen = new Set<string>();
  const out: Placed[] = [];
  for (const item of saved) {
    const sizes = item && typeof item.id === "string" ? sizesOf(known, item.id) : undefined;
    if (!sizes || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({ id: item.id, size: sizes.includes(item.size) ? item.size : sizes[0] });
  }
  return out;
}

export function move(layout: Placed[], id: string, to: number): Placed[] {
  const from = layout.findIndex(p => p.id === id);
  if (from < 0) return layout;
  const at = Math.max(0, Math.min(layout.length - 1, to));
  if (at === from) return layout;
  const next = [...layout];
  const [item] = next.splice(from, 1);
  next.splice(at, 0, item);
  return next;
}

/** Every widget's place: each takes the first gap it fits in, in order. */
export function pack(layout: Placed[], columns: number): Spot[] {
  const taken = new Set<number>();
  return layout.map(({ size }) => {
    const [w, h] = spanIn(size, columns);
    for (let y = 0; ; y++) for (let x = 0; x + w <= columns; x++) {
      const cells = Array.from({ length: w * h }, (_, i) => (y + Math.floor(i / w)) * columns + x + i % w);
      if (cells.some(c => taken.has(c))) continue;
      cells.forEach(c => taken.add(c));
      return { x, y, w, h };
    }
  });
}

export const rowsOf = (spots: Spot[]) => spots.reduce((rows, s) => Math.max(rows, s.y + s.h), 0);

/**
 * The order that puts a widget nearest to where it's held, `at` being its middle in cells. It depends on nothing but
 * where the widget is held, so the others never swap back and forth under a hand that rests.
 */
export function settle(layout: Placed[], id: string, columns: number, at: { x: number; y: number }): Placed[] {
  const item = layout.find(p => p.id === id);
  if (!item) return layout;
  const rest = layout.filter(p => p !== item);
  let best = layout, least = Infinity;
  for (let i = 0; i <= rest.length; i++) {
    const tried = [...rest.slice(0, i), item, ...rest.slice(i)];
    const s = pack(tried, columns)[i];
    const far = Math.hypot(s.x + s.w / 2 - at.x, s.y + s.h / 2 - at.y);
    if (far < least - 0.001) [best, least] = [tried, far];
  }
  return best;
}

/** The size, of those a widget can have, that comes nearest to a box of w by h cells. */
export function fit(sizes: Size[], columns: number, w: number, h: number): Size {
  const far = (s: Size) => { const [sw, sh] = spanIn(s, columns); return Math.hypot(sw - w, sh - h); };
  return sizes.reduce((best, s) => (far(s) < far(best) - 0.001 ? s : best));
}

export const sameLayout = (a: Placed[], b: Placed[]) => a.length === b.length && a.every((p, i) => p.id === b[i].id && p.size === b[i].size);
