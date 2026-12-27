import { ChevronLeft, ChevronRight, Laptop } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from "@/components/liquid-glass/glass-button-group";
import { api, setRemote } from "../lib/api";
import { navigate, useDesktop, useQuery, useRemote } from "../lib/hooks";
import { InBar } from "../lib/surface";
import { ChoiceMenu } from "./Menu";
import { Segmented } from "./Segmented";

/** Where the phone's back button goes from this page; null on the pages the tab bar opens. */
export const BackAction = createContext<(() => void) | null>(null);

/** The place the open page has in the dashboard: its sibling views, and whether it is about one machine. */
export interface Place { path: string; views: { path: string; label: string }[]; oneMachine: boolean }
export const PlaceContext = createContext<Place | null>(null);

/** The page's title and controls: a Mac window's toolbar, or the bar at the top of an iPhone. */
export function PageBar({ title, text, actions }: { title: string; text?: ReactNode; actions?: ReactNode }) {
  const desktop = useDesktop();
  const back = useContext(BackAction);
  const place = useContext(PlaceContext);
  const remote = useRemote();
  const [top, under] = useScrolledUnder();
  const heading = <div className="bar-title"><h1>{title}</h1>{place?.oneMachine && remote ? <p>{remote}</p> : null}</div>;
  const trail = <div className="bar-trail"><MachinePicker />{actions}</div>;
  return (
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
          </div>
          <Views />
          {trail}
        </header>
      ) : (
        <header className={`bar ${back ? "bar--inner" : "bar--root"}`} data-under={under || undefined}>
          {back ? <GlassButton aria-label="Back" onClick={back} className="!h-11 w-11 !px-0 [&_svg]:!size-[22px]"><ChevronLeft strokeWidth={2.3} /></GlassButton> : null}
          {heading}
          {trail}
        </header>
      )}
      <InBar.Provider value={false}>
        {!desktop && place && place.views.length > 1 ? <div className="bar-views"><Views /></div> : null}
        {text ? <p className="mb-6 max-w-2xl px-4 text-[15px] leading-relaxed text-muted lg:px-3.5 lg:text-[13px]">{text}</p> : null}
      </InBar.Provider>
    </InBar.Provider>
  );
}

function Views() {
  const place = useContext(PlaceContext);
  if (!place || place.views.length < 2) return <span />;
  return <Segmented label="Views" value={place.path} onChange={navigate} options={place.views.map(v => ({ id: v.path, label: v.label }))} />;
}

/** On a page about one machine, which one; the page stays and only its machine changes. */
function MachinePicker() {
  const place = useContext(PlaceContext);
  const remote = useRemote();
  const machines = useQuery(api.localManagedMachines, 15_000);
  const all = machines.data?.machines ?? [];
  if (!place?.oneMachine || all.length < 2) return null;
  const self = all.find(m => m.is_self)?.name ?? "";
  return <ChoiceMenu icon={<Laptop />} label="Machine" value={remote ?? self} onChange={name => setRemote(name === self ? null : name)}
    options={all.map(m => ({ id: m.name, label: m.is_self ? `${m.name} (here)` : m.name }))} />;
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
