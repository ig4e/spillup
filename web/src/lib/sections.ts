/** How someone arranged a page's sections: their order, and the ones they put away. */
export interface Arrangement { order: string[]; hidden: string[] }

export const untouched: Arrangement = { order: [], hidden: [] };

/** A saved arrangement as it can be used; anything else counts as none. */
export function readArrangement(saved: unknown): Arrangement {
  const list = (v: unknown) => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : [];
  const { order, hidden } = (saved ?? {}) as Partial<Arrangement>;
  return { order: list(order), hidden: list(hidden) };
}

/** Every section in the order to show it. One the arrangement doesn't know keeps the neighbour it has by default. */
export function arranged(ids: string[], { order }: Arrangement): string[] {
  const out = order.filter(id => ids.includes(id));
  ids.forEach((id, i) => {
    if (out.includes(id)) return;
    const before = ids.slice(0, i).reverse().find(x => out.includes(x));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
  });
  return out;
}

/** Moves a section one place among those the page has now; ones it lacks at the moment keep their place. */
export function shift(ids: string[], now: Arrangement, id: string, by: 1 | -1): Arrangement {
  const shown = arranged(ids, now), at = shown.indexOf(id), to = at + by;
  if (at < 0 || to < 0 || to >= shown.length) return now;
  [shown[at], shown[to]] = [shown[to], shown[at]];
  const rest = now.order.filter(x => !ids.includes(x));
  return { ...now, order: [...shown, ...rest] };
}

export function toggle(now: Arrangement, id: string, show: boolean): Arrangement {
  return { ...now, hidden: show ? now.hidden.filter(x => x !== id) : [...now.hidden, id] };
}
