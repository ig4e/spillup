import { CloudOff, Ellipsis, MonitorSmartphone, Search } from "lucide-react";
import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { GlassSurfaceProvider } from "@/components/liquid-glass/glass-surface";
import { GlassTabBar } from "@/components/liquid-glass/glass-tab-bar";
import { AccessRequests, ApprovalDialog } from "./components/Approval";
import { BrandTile } from "./components/brand";
import { Button } from "./components/Button";
import { BarFrame, PageBar } from "./components/PageBar";
import { ProgressLine, Spinner } from "./components/Progress";
import { Sidebar } from "./components/Sidebar";
import { Spotlight, spotlight } from "./components/Spotlight";
import { Swap } from "./components/Swap";
import { Group, GroupSkeleton, Row } from "./components/ui";
import { api, ApiError, currentRemote, setRemote, syncRemote } from "./lib/api";
import { canGoBack, navigate, useBusy, useDesktop, usePath, useQuery, useRemote } from "./lib/hooks";
import { useLook, type Look } from "./lib/look";
import { findView, shownSections, tabHubs, viewShows } from "./lib/nav";
import { OverviewContext, useOverview } from "./lib/overview";
import { startNavigationPreload } from "./lib/preload";
import { aboutOneMachine } from "./lib/scope";
import { toaster } from "./lib/toast";

const Toaster = lazy(() => import("@/components/liquid-glass/glass-toast").then(m => ({ default: m.GlassToaster })));

const Messages = () => useSyncExternalStore(toaster.subscribe, toaster.wanted) ? <Suspense><Toaster gather={false} /></Suspense> : null;

const MORE = "/more";
/** Real glass on the tab bar, where a page always moves under it: how much it covers and blurs. */
const tabGlass: Record<Look["glass"], { surface: "liquid" | "frosted"; tint?: number; blur?: number }> = {
  clear: { surface: "liquid", tint: 0.12, blur: 1 }, regular: { surface: "liquid", tint: 0.45, blur: 4 }, frosted: { surface: "frosted" },
};
const surfaces: Record<Look["glass"], "liquid" | "hybrid" | "frosted"> = { clear: "liquid", regular: "hybrid", frosted: "frosted" };

export default function App() {
  const remote = useRemote();
  const path = usePath();
  const look = useLook();
  const inventory = useQuery(api.localManagedMachines, 15_000);
  const wanted = remote && aboutOneMachine(path) ? remote : null;
  const peer = wanted ? inventory.data?.machines.find(m => m.name.toLowerCase() === wanted.toLowerCase()) : undefined;

  useEffect(() => {
    // A page about the whole fleet has no machine, wherever its address came from.
    if (remote && !wanted) { setRemote(null); return; }
    if (!peer || currentRemote() !== remote) return;
    if (peer.is_self) setRemote(null);
    else if (peer.name !== remote) setRemote(peer.name);
  }, [peer, remote, wanted]);
  useEffect(() => { syncRemote(); }, [path]);

  if (wanted && (!peer || peer.is_self || peer.name !== wanted)) {
    const error = inventory.error || inventory.refreshError;
    return <Gate machine={wanted} source="inventory" error={error} checking={inventory.loading || !!peer} retry={inventory.reload} />;
  }
  return (
    <GlassSurfaceProvider surface={surfaces[look.glass]}>
      <Fleet key={wanted ?? ""} remote={wanted} path={path} />
      <BusyBar />
      <Spotlight />
      <ApprovalDialog />
      <AccessRequests />
      <Messages />
    </GlassSurfaceProvider>
  );
}

/** Stands in for the page while a machine can't show it, and says what would help. */
function Gate({ machine, source, error, checking, retry }: {
  machine: string | null; source: "inventory" | "machine"; error?: Error; checking: boolean; retry: () => Promise<void>;
}) {
  const refusal = error instanceof ApiError ? error.refusal : undefined;
  const status = error instanceof ApiError ? error.status : undefined;
  const where = refusal?.machine || machine || "This machine";
  let title = `${where} isn’t answering`;
  let detail = source === "inventory" ? `${where} isn’t among your online machines right now.` : `Check that ${where} is on and connected to Tailscale. This page keeps trying.`;
  if (refusal?.waiting) {
    title = `Allow ${refusal.device} on ${where}`;
    detail = `${where} is asking its user. This page opens by itself once you allow it there.`;
  } else if (refusal) {
    title = `${where} is closed to this device`;
    detail = `Its Security settings turn this off for ${refusal.device}.`;
  } else if (status === 401) {
    title = "Sign in again";
    detail = "This window’s sign-in is out of date. Open spillup from its icon.";
  } else if (checking && !error) {
    title = "Opening";
    detail = machine ?? "";
  }
  useEffect(() => {
    if (status === 401) return;
    const timer = setInterval(() => void retry(), refusal?.waiting ? 2000 : 5000);
    return () => clearInterval(timer);
  }, [retry, refusal?.waiting, status]);
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-12">
      <section className="pane" role="status">
        {status !== 401 && (!refusal || refusal.waiting) ? <Spinner size={28} /> : <MonitorSmartphone aria-hidden className="size-8" />}
        <h2 className="mt-1">{title}</h2>
        <p className="min-h-[3lh] break-words">{detail}</p>
        {machine ? <Button size="md" variant="secondary" onPress={() => setRemote(null)}>Show This Machine</Button> : null}
      </section>
    </main>
  );
}

const WIDE = "240px", NARROW = "64px";

function useNarrowSidebar(): [boolean, () => void] {
  const [narrow, setNarrow] = useState(() => { try { return localStorage.getItem("sidebar") === "collapsed"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("sidebar", narrow ? "collapsed" : "open"); } catch { /* Kept for this tab. */ } }, [narrow]);
  return [narrow, useMemo(() => () => setNarrow(n => !n), [])];
}

/** Everything shown for one machine: remounted when the dashboard switches machines, so nothing stale stays. */
function Fleet({ remote, path }: { remote: string | null; path: string }) {
  const overview = useQuery(api.overview, 4000);
  const canPreload = !!overview.data?.installed && !overview.error && !overview.refreshError;
  useEffect(() => { if (canPreload) return startNavigationPreload(); }, [canPreload, remote]);
  const desktop = useDesktop();
  const [narrow, toggle] = useNarrowSidebar();
  const more = path === MORE;
  const { installed } = overview.data ?? {};
  const hubOnly = overview.data?.service?.hub_only;
  const { hub, view, place } = useMemo(() => {
    const found = findView(path);
    const { hub, view } = path !== MORE && viewShows(found.view, overview.data) ? found : findView("/");
    const views = hub.views.filter(v => viewShows(v, overview.data)).map(({ path, label }) => ({ path, label }));
    return { hub, view, place: path === MORE ? null : { path: view.path, oneMachine: aboutOneMachine(view.path), views } };
    // Only these two decide which pages there are; the rest of the overview changes every few seconds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, installed, hubOnly]);
  // Chosen once per page: its stand-in and the page itself are two components, and changing over would start it anew.
  const Page = useMemo(() => view.page(), [view]);
  const refusal = overview.error instanceof ApiError ? overview.error.refusal : undefined;
  const root = more || !!hub.tab && hub.views.some(v => v.path === view.path);
  const back = useMemo(() => root ? null : () => (canGoBack() ? window.history.back() : navigate(MORE)), [root]);
  if ((remote && !overview.data) || refusal) return <Gate machine={remote} source="machine" error={overview.error} checking={overview.loading} retry={overview.reload} />;

  return (
    <OverviewContext.Provider value={overview}>
      <div className="shell" style={{ "--sidebar": narrow ? NARROW : WIDE } as CSSProperties}>
        {desktop ? <Sidebar hub={hub.id} narrow={narrow} onToggle={toggle} /> : null}
        <main data-size={more ? undefined : view.size}>
          <BarFrame title={more ? "More" : view.label} place={place} back={back}>
            <Swap key={more ? MORE : hub.id} on={view.path} at={hub.views.indexOf(view)} className="page">
              <PageBoundary key={more ? MORE : view.path}>
                {more ? <MorePage /> : <Suspense fallback={<GroupSkeleton rows={4} />}><Page /></Suspense>}
              </PageBoundary>
            </Swap>
          </BarFrame>
        </main>
      </div>
      <ConnectionNotice remote={remote} />
      {desktop ? null : <TabBar active={more || !hub.tab ? MORE : hub.id} />}
    </OverviewContext.Provider>
  );
}

/** A page that fails, or whose code an update replaced, never takes the whole dashboard with it. */
class PageBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="pane min-h-[70dvh]">
        <h2>This page didn’t open</h2>
        <p>spillup may have just updated. Reloading usually fixes it.</p>
        <Button size="md" onPress={() => window.location.reload()}>Reload</Button>
      </div>
    );
  }
}

function BusyBar() {
  return useBusy() ? <div className="busy-bar"><ProgressLine label="Working" /></div> : null;
}

function ConnectionNotice({ remote }: { remote: string | null }) {
  const { error, refreshError } = useOverview();
  if (!error && !refreshError) return null;
  const status = error instanceof ApiError ? error.status : undefined;
  const text = !error ? "Reconnecting · Showing saved data"
    : status === 401 ? "Sign in again: open spillup from its icon"
    : status === 403 ? error.message
    : `${remote ?? "spillup"} isn’t answering · Retrying`;
  return <div role="status" className="status-pill">{error ? <CloudOff className="size-4 shrink-0" aria-hidden /> : <Spinner size={16} />}<span>{text}</span></div>;
}

/** Every page not in the tab bar, as iOS Settings lists them. */
function MorePage() {
  const { data } = useOverview();
  return <>
    <PageBar title="More" actions={<Button variant="secondary" aria-label="Search" onPress={spotlight.open} icon={<Search />} />} />
    {shownSections(data).map(section => {
      const rest = section.hubs.filter(h => !h.tab);
      return rest.length ? (
        <Group key={section.title} title={section.title}>
          {rest.map(h => <Row key={h.id} icon={<BrandTile brand={h.brand} icon={h.icon} color={h.color} />} title={h.label} to={h.views[0].path} />)}
        </Group>
      ) : null;
    })}
  </>;
}

const tabItems = [
  ...tabHubs.map(h => ({ value: h.id, label: h.label, icon: <h.icon strokeWidth={1.9} /> })),
  { value: MORE, label: "More", icon: <Ellipsis strokeWidth={1.9} /> },
];

/**
 * Keeps the tab bar at the foot of what can be seen. A phone's browser can lay the page out taller than its window,
 * and what is fixed to the page's foot is then out of sight until it's scrolled there.
 */
function useInSight() {
  const dock = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const el = dock.current;
      if (!el || seen.scale > 1.05) return;
      const lifted = parseFloat(el.style.bottom) || 0;
      const below = Math.round(el.getBoundingClientRect().bottom + lifted - (seen.offsetTop + seen.height));
      // More than a browser's own bars is a keyboard, which the bar stays under.
      el.style.bottom = below > 0 && below < KEYBOARD ? `${below}px` : "";
    };
    const soon = () => { frame ||= requestAnimationFrame(look); };
    look();
    seen.addEventListener("resize", soon);
    seen.addEventListener("scroll", soon);
    window.addEventListener("scroll", soon, { passive: true });
    return () => { cancelAnimationFrame(frame); seen.removeEventListener("resize", soon); seen.removeEventListener("scroll", soon); window.removeEventListener("scroll", soon); };
  }, []);
  return dock;
}

const KEYBOARD = 160;

/** iOS's tab bar: press a tab, or drag the lens along the bar. */
function TabBar({ active }: { active: string }) {
  const { glass } = useLook();
  const dock = useInSight();
  return (
    <div ref={dock} className="dock">
      <GlassTabBar key={glass} {...tabGlass[glass]} aria-label="Pages" items={tabItems} value={active} onValueChange={id => navigate(id === MORE ? MORE : tabHubs.find(h => h.id === id)!.views[0].path)} />
    </div>
  );
}
