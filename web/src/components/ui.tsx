import { Skeleton, Spinner } from "@heroui/react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { ChoiceMenu } from "./Menu";
import { Apple, Check, ChevronLeft, ChevronRight, Copy, Laptop, Monitor, Server, Smartphone, type LucideIcon } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { api, currentRemote, setRemote } from "../lib/api";
import { copyText } from "../lib/clipboard";
import { navigate, useDesktop, useQuery, useRemote } from "../lib/hooks";
import { aboutOneMachine } from "../lib/scope";
import type { Hold } from "../lib/types";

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

export function IconTile({ icon: Icon, color, size = "md" }: { icon: LucideIcon; color: Tint; size?: "sm" | "md" | "lg" }) {
  const box = { sm: "size-6 rounded-[6px]", md: "size-7 rounded-[7px]", lg: "size-12 rounded-[12px]" }[size];
  const glyph = { sm: "size-3.5", md: "size-4", lg: "size-6" }[size];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center text-white ${box}`}
      style={{ background: `linear-gradient(180deg, color-mix(in oklab, ${tint[color]} 82%, white), ${tint[color]})` }}
    >
      <Icon className={glyph} strokeWidth={2.2} />
    </span>
  );
}

interface TitleProps {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  center?: ReactNode;
  bleed?: boolean;
}

/** Where the phone's back button goes from this page; null on the pages the tab bar opens. */
export const BackAction = createContext<(() => void) | null>(null);

/** The place the open page has in the dashboard: its sibling views, and whether it is about one machine. */
export interface Place { path: string; views: { path: string; label: string }[]; oneMachine: boolean }
export const PlaceContext = createContext<Place | null>(null);

/** The page's title: a toolbar on the desktop, an iOS navigation bar over a large title on a phone. */
export function LargeTitle(props: TitleProps) {
  return useDesktop() ? <Toolbar {...props} /> : <NavBar {...props} />;
}

function Views() {
  const place = useContext(PlaceContext);
  if (!place || place.views.length < 2) return null;
  return <GlassTabs aria-label="Views" value={place.path} onValueChange={navigate} options={place.views.map(v => ({ value: v.path, label: v.label }))} />;
}

/** On a page about one machine, which one; the page stays and only its machine changes. */
function MachinePicker() {
  const place = useContext(PlaceContext);
  const remote = useRemote();
  const machines = useQuery(api.localManagedMachines, 15_000);
  const all = machines.data?.machines ?? [];
  if (!place?.oneMachine || all.length < 2) return null;
  const self = all.find(m => m.is_self)?.name ?? "";
  return <ChoiceMenu label="Machine" value={remote ?? self} onChange={name => setRemote(name === self ? null : name)}
    options={all.map(m => ({ id: m.name, label: m.is_self ? `${m.name} (here)` : m.name }))} />;
}

function Toolbar({ title, subtitle, actions, center, bleed }: TitleProps) {
  return (
    <>
      <header className={`page-header glass-toolbar ${bleed ? "page-header--bleed" : "toolbar-span"}`}>
        <div className="page-heading">
          <div className="page-history flex">
            <button type="button" aria-label="Back" onClick={() => window.history.back()}><ChevronLeft /></button>
            <button type="button" aria-label="Forward" onClick={() => window.history.forward()}><ChevronRight /></button>
          </div>
          <h1>{title}</h1>
        </div>
        <div className="page-views"><Views /></div>
        <div className="page-actions"><MachinePicker />{actions}</div>
      </header>
      {center ? <div className="mb-5 flex justify-center">{center}</div> : null}
      {subtitle ? <p className="mb-5 max-w-2xl text-sm leading-relaxed text-muted">{subtitle}</p> : null}
    </>
  );
}

/** iOS 26's navigation bar: glass controls float over the page, and the large title hands over to a small one as it scrolls away. */
function NavBar({ title, subtitle, actions, center, bleed }: TitleProps) {
  const back = useContext(BackAction);
  const place = useContext(PlaceContext);
  const bar = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scrolled = useScrolledUnder(heading, bar);
  const controls = !!back || !!actions || !!place?.oneMachine;
  return (
    <>
      <header ref={bar} data-scrolled={scrolled || undefined} className={`nav-bar ${bleed ? "nav-bar--bleed" : ""} ${controls ? "" : "nav-bar--bare"}`}>
        <div className="nav-side">
          {back ? <GlassButton size="md" aria-label="Back" onClick={back} className="w-10 !px-0 [&_svg]:size-5"><ChevronLeft strokeWidth={2.4} /></GlassButton> : null}
        </div>
        <div className="nav-title" aria-hidden="true">{title}</div>
        <div className="nav-side nav-actions"><MachinePicker />{actions}</div>
      </header>
      <div className={bleed ? "mb-3" : "mb-5"}>
        <h1 ref={heading} className="nav-large-title">{title}</h1>
        {subtitle ? <p className="mt-1 text-[15px] leading-snug text-muted">{subtitle}</p> : null}
        {place && place.views.length > 1 ? <div className="nav-center"><Views /></div> : null}
        {center ? <div className="nav-center">{center}</div> : null}
      </div>
    </>
  );
}

function useScrolledUnder(target: RefObject<HTMLElement | null>, cover: RefObject<HTMLElement | null>) {
  const [under, setUnder] = useState(false);
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const inset = cover.current?.offsetHeight ?? 0;
    const io = new IntersectionObserver(([e]) => setUnder(!e.isIntersecting && e.boundingClientRect.top < inset + 1), {
      rootMargin: `-${inset}px 0px 0px 0px`,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [target, cover]);
  return under;
}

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

/** One of a few views or values: the chosen one travels under a lens of glass. */
export function Segmented<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (v: T) => void; options: { id: T; label: ReactNode }[]; label: string;
}) {
  return <GlassTabs aria-label={label} value={value} onValueChange={onChange} options={options.map(o => ({ value: o.id, label: o.label }))} />;
}

/** An inset grouped list, as in System Settings: a heading, rounded rows split by hairlines, a footnote. */
export function Group({ id, title, footer, children, className = "" }: { id?: string; title?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`mb-7 ${className}`}>
      {title ? <h2 className="mb-1.5 px-4 text-[13px] font-semibold text-foreground/80 lg:px-1">{title}</h2> : null}
      <div className="group-list overflow-hidden rounded-xl bg-surface">
        {children}
      </div>
      {footer ? <p className="mt-1.5 px-4 text-[13px] leading-relaxed text-muted lg:px-1 lg:text-xs">{footer}</p> : null}
    </section>
  );
}

export function Row({
  icon,
  title,
  subtitle,
  value,
  accessory,
  to,
  onPress,
  tone,
  busy,
}: {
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
}) {
  const pressable = !!(to || onPress) && !busy;
  const body = (
    <>
      {icon}
      <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
        <div className="min-w-0 flex-1">
          <div className={`break-words text-[16px] leading-snug lg:text-[14px] ${tone === "danger" ? "text-danger" : tone === "accent" ? "text-accent" : ""}`}>{title}</div>
          {subtitle ? <div className="mt-0.5 break-words text-[13px] leading-snug text-muted lg:text-xs">{subtitle}</div> : null}
        </div>
        {value !== undefined ? <div className="mt-0.5 min-w-0 break-words text-[13px] text-muted sm:mt-0 sm:max-w-[55%] sm:text-right sm:text-[14px]">{value}</div> : null}
      </div>
      {accessory ? <div className="flex min-w-0 max-w-[58%] items-center justify-end">{accessory}</div> : null}
      {busy ? <Spinner size="sm" color="current" className="shrink-0 text-muted" /> : null}
      {to && !busy ? <ChevronRight className="size-4 shrink-0 text-muted/60" /> : null}
    </>
  );
  const cls = `group-row relative flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left ${icon ? "group-row--icon" : ""}`;
  if (!pressable) return <div className={cls}>{body}</div>;
  const interactive = `${cls} outline-none transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover active:bg-surface-tertiary`;
  if (to) return <a className={interactive} href={pageHref(to)} onClick={(event) => openPage(event, to)}>{body}</a>;
  return <button type="button" className={interactive} onClick={onPress}>{body}</button>;
}

export function Dot({ tone, className = "" }: { tone: "success" | "warning" | "danger" | "muted" | "accent"; className?: string }) {
  const color = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", muted: "bg-muted/50", accent: "bg-accent" }[tone];
  return <span className={`inline-block size-2 shrink-0 rounded-full ${color} ${className}`} />;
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
  return (
    <button
      type="button"
      aria-label={label}
      className="grid size-8 shrink-0 place-items-center rounded-full outline-none hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-accent/60 [@media(pointer:coarse)]:size-10"
      onClick={async () => {
        if (!(await copyText(value))) return;
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5 text-muted" />}
    </button>
  );
}

export function Mono({ children, copy, compact = false }: { children: string; copy?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex max-w-full items-center gap-0.5 align-middle">
      <span className={`min-w-0 rounded-md bg-surface-secondary px-1.5 py-0.5 text-left font-mono text-[12px] ${compact ? "truncate" : "break-all whitespace-normal sm:truncate"}`}>{children}</span>
      {copy ? <CopyButton value={children} /> : null}
    </span>
  );
}

export function Widget({ label, value, detail, icon }: { label: string; value: ReactNode; detail?: ReactNode; icon: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-surface p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-muted">
        {icon}
        {label}
      </div>
      <div className="truncate text-[26px] leading-none font-semibold tracking-tight">{value}</div>
      {detail ? <div className="truncate text-xs text-muted">{detail}</div> : null}
    </div>
  );
}

export function GroupSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="mb-7 overflow-hidden rounded-xl bg-surface">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-t border-separator px-4 py-3 first:border-t-0">
          <Skeleton className="size-7 rounded-[7px]" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-1/3 rounded" />
            <Skeleton className="h-2.5 w-1/4 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** iOS 26's switch: the knob swells into a lens as it crosses. */
export function Toggle({ isSelected, onChange, label, isDisabled, children }: {
  isSelected: boolean; onChange: (on: boolean) => void; label: string; isDisabled?: boolean; children?: ReactNode;
}) {
  return (
    <label className="inline-flex items-center gap-2">
      {children ?? <span className="sr-only">{label}</span>}
      <Switch label="" size="md" color="#34c759" checked={isSelected} disabled={isDisabled} onChange={onChange} />
    </label>
  );
}

/** One choice in a list of options, as in System Settings: a checkmark marks the chosen one. */
export function Choice({
  icon,
  title,
  subtitle,
  chosen,
  onChoose,
  disabled,
}: {
  icon?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  chosen: boolean;
  onChoose?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={chosen}
      disabled={disabled}
      onClick={() => !chosen && onChoose?.()}
      className={`group-row relative flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left outline-none transition-colors ${
        icon ? "group-row--icon" : ""
      } ${disabled ? "cursor-not-allowed opacity-50" : "hover:bg-surface-hover focus-visible:bg-surface-hover"}`}
    >
      {icon}
      <div className="min-w-0 flex-1">
        <div className="text-[16px] lg:text-[14px]">{title}</div>
        {subtitle ? <div className="mt-0.5 text-xs whitespace-normal text-muted">{subtitle}</div> : null}
      </div>
      {chosen ? <Check className="size-4 shrink-0 text-accent" strokeWidth={2.6} /> : <span className="size-4 shrink-0" />}
    </button>
  );
}
