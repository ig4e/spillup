import { Apple, Check, ChevronRight, Copy, Laptop, Monitor, Server, Smartphone, TriangleAlert, type LucideIcon } from "lucide-react";
import { memo, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { currentRemote } from "../lib/api";
import { copyText } from "../lib/clipboard";
import { navigate } from "../lib/hooks";
import { aboutOneMachine } from "../lib/scope";
import type { Hold } from "../lib/types";
import { Spinner } from "./Progress";

/** Apple's system colors, for the rounded icon tiles in front of rows. */
export const tint = {
  blue: "#0a84ff",
  green: "#30c759",
  orange: "#ff9500",
  red: "#ff3b30",
  purple: "#af52de",
  indigo: "#5e5ce6",
  teal: "#30b0c7",
  pink: "#ff2d55",
  yellow: "#ffcc00",
  gray: "#8e8e93",
  graphite: "#636366",
} as const;

export type Tint = keyof typeof tint;

export type TileSize = "sm" | "md" | "lg";

/** A glyph on Apple's rounded tile; Settings chooses how every tile looks. */
export const IconTile = memo(function IconTile({ icon: Icon, color, size = "md" }: { icon: LucideIcon; color: Tint; size?: TileSize }) {
  return <span className={`tile tile--${size}`} style={{ "--tile": tint[color] } as CSSProperties} aria-hidden><Icon strokeWidth={2.1} /></span>;
});

/** Keep normal link behavior for opening a dashboard view in another tab or window. */
export function pageHref(path: string) {
  const url = new URL(path, window.location.origin);
  const remote = currentRemote();
  if (remote && aboutOneMachine(url.pathname)) url.searchParams.set("machine", remote);
  return url.pathname + url.search + url.hash;
}

export function openPage(event: MouseEvent<HTMLAnchorElement>, path: string) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  navigate(path);
}

/** An inset grouped list, as in Settings: a heading, rounded rows split by hairlines, a footnote. */
export function Group({ id, title, footer, children, className = "" }: { id?: string; title?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`group ${className}`}>
      {title ? <h2>{title}</h2> : null}
      <div className="group-list">{children}</div>
      {footer ? <footer>{footer}</footer> : null}
    </section>
  );
}

interface RowProps {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  value?: ReactNode;
  accessory?: ReactNode;
  to?: string;
  onPress?: () => void;
  tone?: "danger" | "accent";
  /** busy shows a spinner and ignores presses while the row's action runs. */
  busy?: boolean;
  /** For a message, which may take the lines it needs; a list's rows are one line each. */
  wrap?: boolean;
}

const tones = { danger: "text-danger", accent: "text-accent" };

export function Row({ icon, title, subtitle, value, accessory, to, onPress, tone, busy, wrap }: RowProps) {
  const body = <>
    {icon}
    <span className="group-row-text"><span className={tone && tones[tone]}>{title}</span>{subtitle ? <small>{subtitle}</small> : null}</span>
    {value !== undefined ? <span className="group-row-value">{value}</span> : null}
    {accessory ? <span className="flex max-w-[65%] min-w-0 shrink-0 items-center justify-end">{accessory}</span> : null}
    {busy ? <Spinner className="text-muted" /> : to ? <ChevronRight className="-mr-1 size-[18px] shrink-0 text-muted/60" aria-hidden /> : null}
  </>;
  const cls = `group-row ${icon ? "group-row--icon" : ""} ${wrap ? "group-row--wrap" : ""}`;
  if (busy || !(to || onPress)) return <div className={cls}>{body}</div>;
  if (to) return <a className={cls} href={pageHref(to)} onClick={event => openPage(event, to)}>{body}</a>;
  return <button type="button" className={cls} onClick={onPress}>{body}</button>;
}

export function Dot({ tone, className = "" }: { tone: "success" | "warning" | "danger" | "muted" | "accent"; className?: string }) {
  const color = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", muted: "bg-muted/50", accent: "bg-accent" }[tone];
  return <span className={`dot inline-block size-2 shrink-0 rounded-full ${color} ${className}`} />;
}

export const holdName: Record<Hold, string> = { hub: "Main", standby: "Worker + Standby", never: "Worker" };

export function osTile(os?: string): { icon: LucideIcon; color: Tint } {
  const o = (os ?? "").toLowerCase();
  if (o.includes("mac") || o.includes("darwin")) return { icon: Apple, color: "graphite" };
  if (o.includes("ios") || o.includes("android")) return { icon: Smartphone, color: "green" };
  if (o.includes("windows")) return { icon: Monitor, color: "blue" };
  if (o.includes("linux")) return { icon: Laptop, color: "orange" };
  return { icon: Server, color: "gray" };
}

export function osName(os?: string) {
  const o = (os ?? "").toLowerCase();
  if (o === "darwin" || o === "macos") return "macOS";
  if (o === "ios") return "iOS";
  if (!o) return "Unknown";
  return o.charAt(0).toUpperCase() + o.slice(1);
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!(await copyText(value))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };
  return <button type="button" aria-label={label} className="round-icon" onClick={copy}>{copied ? <Check className="text-success" /> : <Copy className="text-muted" />}</button>;
}

export function Mono({ children, copy }: { children: string; copy?: boolean }) {
  return (
    <span className="inline-flex max-w-full items-center gap-0.5 align-middle">
      <span className="min-w-0 truncate text-left font-mono text-[13px] text-muted lg:text-[12px]">{children}</span>
      {copy ? <CopyButton value={children} /> : null}
    </span>
  );
}

/** What went wrong, where the list would have been, with what to do about it. */
export function Problem({ title, children, action }: { title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return <Group><Row wrap icon={<IconTile icon={TriangleAlert} color="orange" />} title={title} subtitle={children} accessory={action} /></Group>;
}

/** The shape of a list on its way, so nothing moves when it arrives. */
export function GroupSkeleton({ rows = 3, title }: { rows?: number; title?: ReactNode }) {
  return (
    <Group title={title}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="group-row group-row--icon" aria-hidden>
          <span className="skeleton size-[30px]" />
          <span className="skeleton h-3" style={{ width: `${[38, 30, 44, 26][i % 4]}%` }} />
        </div>
      ))}
    </Group>
  );
}

/** Apple's switch: the knob swells into a lens as it crosses. */
export function Toggle({ isSelected, onChange, label, isDisabled }: { isSelected: boolean; onChange: (on: boolean) => void; label: string; isDisabled?: boolean }) {
  return (
    <label className="inline-flex items-center">
      <span className="sr-only">{label}</span>
      <Switch label="" size="md" color="#34c759" checked={isSelected} disabled={isDisabled} onChange={onChange} />
    </label>
  );
}

/** One choice in a list of options: a checkmark marks the chosen one. */
export function Choice({ icon, title, subtitle, chosen, onChoose, disabled }: {
  icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; chosen: boolean; onChoose?: () => void; disabled?: boolean;
}) {
  return (
    <button type="button" role="radio" aria-checked={chosen} disabled={disabled} onClick={() => { if (!chosen) onChoose?.(); }}
      className={`group-row ${icon ? "group-row--icon" : ""} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      {icon}
      <span className="group-row-text"><span>{title}</span>{subtitle ? <small>{subtitle}</small> : null}</span>
      <Check className={`size-[18px] shrink-0 text-accent ${chosen ? "" : "invisible"}`} strokeWidth={2.6} aria-hidden />
    </button>
  );
}
