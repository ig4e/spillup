import { ChevronsUpDown, Ellipsis } from "lucide-react";
import { Fragment, useRef, useState, type ReactNode } from "react";
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import { useDesktop } from "../lib/hooks";
import { useInBar } from "../lib/surface";

export interface MenuAction {
  id: string;
  label: string;
  icon?: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  /** Starts a new part of the menu. */
  apart?: boolean;
  onSelect: () => void;
}

interface FrameProps { label: string; face: ReactNode; round?: boolean; disabled?: boolean; children: ReactNode }

/** A button that opens a menu: glass in the bar; in the page plain, and glass only while its menu is open. */
function MenuFrame(props: FrameProps) {
  return useInBar() ? <BarMenu {...props} /> : <RowMenu {...props} />;
}

const content = "[&_svg]:size-4 max-h-[min(26rem,70dvh)] overflow-y-auto";

function BarMenu({ label, face, round, disabled, children }: FrameProps) {
  return (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger aria-label={label} disabled={disabled} className={`!h-11 lg:!h-9 ${round ? "w-11 !px-0 lg:w-9 [&_svg]:!size-[19px] lg:[&_svg]:!size-[17px]" : "max-w-52 !px-4 !text-[15px] lg:!text-[13px]"}`}>{face}</GlassMenuTrigger>
      <GlassMenuContent align="end" className={content}>{children}</GlassMenuContent>
    </GlassMenu>
  );
}

function RowMenu({ label, face, round, disabled, children }: FrameProps) {
  const [mounted, setMounted] = useState(false);
  const rest = useRef<HTMLButtonElement>(null);
  const shape = `pulldown ${round ? "pulldown--more" : ""}`;
  if (!mounted) return <button ref={rest} type="button" aria-haspopup="menu" aria-label={label} disabled={disabled} className={shape} onClick={() => setMounted(true)}>{face}</button>;
  return (
    <GlassMenu tempo="quick" defaultOpen onOpenChangeComplete={open => {
      if (open) return;
      setMounted(false);
      requestAnimationFrame(() => rest.current?.focus({ preventScroll: true }));
    }}>
      <GlassMenuTrigger aria-label={label} className={`${shape} !h-auto !gap-[5px] !border-0 !text-[length:inherit] !font-normal ${round ? "!px-0" : "!px-2"}`}>{face}</GlassMenuTrigger>
      <GlassMenuContent align="end" className={content}>{children}</GlassMenuContent>
    </GlassMenu>
  );
}

/** The three dots at the end of a row, or in the bar. */
export function ActionMenu({ label, actions, icon }: { label: string; actions: (MenuAction | null | false | undefined)[]; icon?: ReactNode }) {
  const shown = actions.filter((a): a is MenuAction => !!a);
  if (!shown.length) return null;
  const safe = shown.filter(a => !a.destructive);
  const last = shown.filter(a => a.destructive);
  const item = (a: MenuAction) => <Fragment key={a.id}>{a.apart ? <GlassMenuSeparator /> : null}<GlassMenuItem destructive={a.destructive} disabled={a.disabled} onSelect={a.onSelect}>{a.icon}{a.label}</GlassMenuItem></Fragment>;
  return (
    <MenuFrame label={label} round face={icon ?? <Ellipsis />}>
      {safe.map(item)}
      {safe.length && last.length ? <GlassMenuSeparator /> : null}
      {last.map(item)}
    </MenuFrame>
  );
}

/** One choice among a few, on the button that shows it. In a phone's bar an `icon` stands for it. */
export function ChoiceMenu<T extends string>({ label, value, options, onChange, disabled, icon }: {
  label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean; icon?: ReactNode;
}) {
  const inBar = useInBar(), desktop = useDesktop();
  const chosen = options.find(o => o.id === value)?.label ?? value;
  const round = inBar && !desktop && !!icon;
  return (
    <MenuFrame label={`${label}: ${chosen}`} disabled={disabled} round={round} face={round ? icon : <><span className="truncate">{chosen}</span><ChevronsUpDown aria-hidden /></>}>
      <GlassMenuRadioGroup value={value} onValueChange={next => { if (next !== value) onChange(next as T); }}>
        {options.map(o => <GlassMenuRadioItem key={o.id} value={o.id} closeOnSelect>{o.label}</GlassMenuRadioItem>)}
      </GlassMenuRadioGroup>
    </MenuFrame>
  );
}
