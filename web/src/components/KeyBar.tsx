import { ArrowBigUp, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronUp, Command, Option } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Modifier } from "../remote/keys";

export interface BarKey { id: string; label: ReactNode; name?: string; press: () => void }

const marks: Record<Modifier, { label: ReactNode; name: string }> = {
  ctrl: { label: <ChevronUp />, name: "Control" }, alt: { label: <Option />, name: "Alt" },
  shift: { label: <ArrowBigUp />, name: "Shift" }, win: { label: <Command />, name: "Windows or Command" },
};
export const arrows = { left: <ArrowLeft />, right: <ArrowRight />, up: <ArrowUp />, down: <ArrowDown /> };

/** Modifiers stay down for the next key, since a phone can't hold two at once. */
export function useModifiers() {
  const [held, setHeld] = useState<ReadonlySet<Modifier>>(new Set());
  return {
    held,
    toggle: (m: Modifier) => setHeld(now => { const next = new Set(now); if (!next.delete(m)) next.add(m); return next; }),
    clear: () => setHeld(now => (now.size ? new Set() : now)),
  };
}

/** The keys a phone's keyboard leaves out, above it. A press never takes the focus, so the keyboard stays open. */
export function KeyBar({ modifiers, held, onModifier, keys, label }: {
  modifiers: Modifier[]; held: ReadonlySet<Modifier>; onModifier: (m: Modifier) => void; keys: BarKey[]; label: string;
}) {
  return (
    <div role="toolbar" aria-label={label} className="key-bar" onPointerDown={e => e.preventDefault()}>
      {modifiers.map(m => (
        <button key={m} type="button" tabIndex={-1} aria-label={marks[m].name} aria-pressed={held.has(m)} onClick={() => onModifier(m)}>{marks[m].label}</button>
      ))}
      {keys.map(k => <button key={k.id} type="button" tabIndex={-1} aria-label={k.name} onClick={k.press}>{k.label}</button>)}
    </div>
  );
}
