export type Size = "s" | "m" | "l";
export interface Placed { id: string; size: Size }

/** Keeps a saved layout usable: widgets that no longer exist go, repeats go, and sizes a widget can't have fall back. */
export function sane(saved: unknown, known: Record<string, Size[]>, fallback: Placed[]): Placed[] {
  if (!Array.isArray(saved)) return fallback;
  const seen = new Set<string>();
  const out: Placed[] = [];
  for (const item of saved) {
    const sizes = item && typeof item.id === "string" ? known[item.id] : undefined;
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
