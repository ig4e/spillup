import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { useInBar } from "../lib/surface";

interface Props<T extends string> { value: T; onChange: (v: T) => void; options: { id: T; label: ReactNode }[]; label: string }

/** One of a few views or values: glass in the bar, plain in the page. */
export function Segmented<T extends string>(props: Props<T>) {
  return useInBar()
    ? <GlassTabs surface="liquid" aria-label={props.label} value={props.value} onValueChange={props.onChange} options={props.options.map(o => ({ value: o.id, label: o.label }))} />
    : <Plain {...props} />;
}

function Plain<T extends string>({ value, onChange, options, label }: Props<T>) {
  const at = Math.max(0, options.findIndex(o => o.id === value));
  const step = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = (at + by + options.length) % options.length;
    onChange(options[next].id);
    e.currentTarget.querySelectorAll("button")[next]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className="segments" style={{ "--count": options.length, "--at": at } as CSSProperties} onKeyDown={step}>
      <span aria-hidden />
      {options.map((o, i) => <button key={o.id} type="button" role="radio" aria-checked={i === at} tabIndex={i === at ? 0 : -1} onClick={() => { if (i !== at) onChange(o.id); }}>{o.label}</button>)}
    </div>
  );
}
