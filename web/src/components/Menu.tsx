import type { ReactNode } from "react";
import { Ellipsis } from "lucide-react";
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";

export interface MenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

/** The three dots at the end of a row: its glass grows into the actions. */
export function ActionMenu({ label, actions }: { label: string; actions: (MenuAction | null | false | undefined)[] }) {
  const shown = actions.filter((a): a is MenuAction => !!a);
  if (!shown.length) return null;
  const safe = shown.filter(a => !a.destructive);
  const last = shown.filter(a => a.destructive);
  const item = (a: MenuAction) => <GlassMenuItem key={a.id} destructive={a.destructive} disabled={a.disabled} onSelect={a.onSelect}>{a.icon}{a.label}</GlassMenuItem>;
  return (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger aria-label={label} className="!h-10 w-10 !px-0 lg:!h-8 lg:w-8"><Ellipsis /></GlassMenuTrigger>
      <GlassMenuContent align="end" className="[&_svg]:size-4">
        {safe.map(item)}
        {safe.length && last.length ? <GlassMenuSeparator /> : null}
        {last.map(item)}
      </GlassMenuContent>
    </GlassMenu>
  );
}

/** One choice among a few, on the button that shows it. */
export function ChoiceMenu<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger disabled={disabled} aria-label={`${label}: ${options.find(o => o.id === value)?.label ?? value}`} className="!h-10 max-w-52 lg:!h-8 !px-3.5 !text-[13px]">
        <span className="truncate">{options.find(o => o.id === value)?.label ?? value}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4" /></svg>
      </GlassMenuTrigger>
      <GlassMenuContent align="end">
        <GlassMenuRadioGroup value={value} onValueChange={next => { if (next !== value) onChange(next as T); }}>
          {options.map(o => <GlassMenuRadioItem key={o.id} value={o.id} closeOnSelect>{o.label}</GlassMenuRadioItem>)}
        </GlassMenuRadioGroup>
      </GlassMenuContent>
    </GlassMenu>
  );
}
