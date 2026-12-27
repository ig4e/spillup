import { ChevronLeft, ChevronRight, Laptop } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from "@/components/liquid-glass/glass-button-group";
import { api, setRemote } from "../lib/api";
import { navigate, useDesktop, useQuery, useRemote } from "../lib/hooks";
import { InBar } from "../lib/surface";
import { ChoiceMenu } from "./Menu";
import { Segmented } from "./Segmented";

/** The place the open page has in the dashboard: its sibling views, and whether it is about one machine. */
export interface Place { path: string; views: { path: string; label: string }[]; oneMachine: boolean }

/** What a page says of itself in the bar. */
interface Heading { title: string; note?: string; ownTabs: boolean }
type Slot = "tools" | "tabs" | "actions";
interface Bar { slots: Partial<Record<Slot, HTMLElement | null>>; say: (heading: Heading | null) => void }
const BarContext = createContext<Bar | null>(null);

interface PageBarProps {
  title: string;
  /** Under the title: what of it is shown. */
  note?: string;
  text?: ReactNode;
  actions?: ReactNode;
  /** Beside the title, for what acts on the chosen row. A phone has no room for them. */
  tools?: ReactNode;
  /** The page's own tabs, where other pages have their sibling views. */
  tabs?: ReactNode;
}

/** A page's title and controls. The bar itself belongs to the window and stays as pages change under it. */
export function PageBar({ title, note, text, actions, tools, tabs }: PageBarProps) {
  const bar = useContext(BarContext)!;
  const ownTabs = !!tabs;
  const { say, slots } = bar;
  useLayoutEffect(() => { say({ title, note, ownTabs }); return () => say(null); }, [say, title, note, ownTabs]);
  const put = (slot: Slot, node: ReactNode) => slots[slot] && node ? createPortal(<InBar.Provider value>{node}</InBar.Provider>, slots[slot]) : null;
  return <>
    {put("tools", tools)}{put("tabs", tabs)}{put("actions", actions)}
    {text ? <p className="mb-6 max-w-2xl px-4 text-[15px] leading-relaxed text-muted lg:px-3.5 lg:text-[13px]">{text}</p> : null}
  </>;
}

/** The bar over every page: a Mac window's toolbar, or the bar at the top of an iPhone. */
export function BarFrame({ title, place, back, children }: { title: string; place: Place | null; back: (() => void) | null; children: ReactNode }) {
  const desktop = useDesktop();
  const remote = useRemote();
  const [said, say] = useState<Heading | null>(null);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [tabs, setTabs] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const bar = useMemo(() => ({ slots: { tools, tabs, actions }, say }), [tools, tabs, actions]);
  const [top, under] = useScrolledUnder();
  const note = said?.note ?? (place?.oneMachine && remote ? remote : undefined);
  const heading = <div className="bar-title"><h1>{said?.title ?? title}</h1>{note ? <p>{note}</p> : null}</div>;
  const trail = <div className="bar-trail">{place?.oneMachine ? <MachinePicker /> : null}<span ref={setActions} /></div>;
  const views = said?.ownTabs || !place || place.views.length < 2 ? null
    : <Segmented label="Views" value={place.path} onChange={navigate} options={place.views.map(v => ({ id: v.path, label: v.label }))} />;
  return (
    <BarContext.Provider value={bar}>
      <InBar.Provider value>
        <div ref={top} className="bar-sentinel" aria-hidden />
        {desktop ? (
          <header className="bar" data-under={under || undefined}>
            <div className="bar-lead">
              <GlassButtonGroup size="sm" aria-label="History">
                <GlassButtonGroupItem aria-label="Back" className="!px-1.5" onClick={() => window.history.back()}><ChevronLeft /></GlassButtonGroupItem>
                <GlassButtonGroupSeparator />
                <GlassButtonGroupItem aria-label="Forward" className="!px-1.5" onClick={() => window.history.forward()}><ChevronRight /></GlassButtonGroupItem>
              </GlassButtonGroup>
              {heading}
              <span ref={setTools} className="bar-tools" />
            </div>
            <div className="bar-center">{views}<span ref={setTabs} /></div>
            {trail}
          </header>
        ) : <>
          <header className={`bar ${back ? "bar--inner" : "bar--root"}`} data-under={under || undefined}>
            {back ? <GlassButton aria-label="Back" onClick={back} className="!h-11 w-11 !px-0 [&_svg]:!size-[22px]"><ChevronLeft strokeWidth={2.3} /></GlassButton> : null}
            {heading}
            {trail}
          </header>
          <div className="bar-views" hidden={!views && !said?.ownTabs}>{views}<span ref={setTabs} /></div>
        </>}
      </InBar.Provider>
      {children}
    </BarContext.Provider>
  );
}

/** On a page about one machine, which one; the page stays and only its machine changes. */
function MachinePicker() {
  const remote = useRemote();
  const machines = useQuery(api.localManagedMachines, 15_000);
  const all = machines.data?.machines ?? [];
  if (all.length < 2) return null;
  const self = all.find(m => m.is_self)?.name ?? "";
  return <ChoiceMenu icon={<Laptop />} label="Machine" value={remote ?? self} onChange={name => setRemote(name === self ? null : name)}
    options={all.filter(m => m.online).map(m => ({ id: m.name, label: m.is_self ? `${m.name} (here)` : m.name }))} />;
}

function useScrolledUnder() {
  const top = useRef<HTMLDivElement>(null);
  const [under, setUnder] = useState(false);
  useEffect(() => {
    if (!top.current) return;
    const io = new IntersectionObserver(([e]) => setUnder(!e.isIntersecting));
    io.observe(top.current);
    return () => io.disconnect();
  }, []);
  return [top, under] as const;
}
