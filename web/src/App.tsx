import { Alert, Spinner, Tooltip } from "@heroui/react";
import { CloudOff, Ellipsis, MonitorSmartphone, PanelLeft, Search } from "lucide-react";
import { Component, createContext, lazy, Suspense, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { GlassTabBar } from "@/components/liquid-glass/glass-tab-bar";
import { AccessRequests, ApprovalDialog } from "./components/Approval";
import { BrandTile } from "./components/brand";
import { Button } from "./components/Button";
import { ProgressLine } from "./components/Progress";
import { Spotlight, spotlight } from "./components/Spotlight";
import { BackAction, Dot, Group, GroupSkeleton, LargeTitle, PlaceContext, Row, openPage, pageHref } from "./components/ui";
import { api, ApiError, currentRemote, setRemote, syncRemote } from "./lib/api";
import { canGoBack, navigate, useBusy, useDesktop, usePath, useQuery, useRemote, type Query } from "./lib/hooks";
import { findView, loadPage, shownSections, tabHubs, viewShows, type Hub } from "./lib/nav";
import { startNavigationPreload } from "./lib/preload";
import { aboutOneMachine } from "./lib/scope";
import { toaster } from "./lib/toast";
import type { Overview } from "./lib/types";

const OverviewContext = createContext<Query<Overview> | null>(null);

export function useOverview() {
  const q = useContext(OverviewContext);
  if (!q) throw new Error("useOverview outside the app");
  return q;
}

const Toaster = lazy(() => import("@/components/liquid-glass/glass-toast").then(m => ({ default: m.GlassToaster })));

const Messages = () => useSyncExternalStore(toaster.subscribe, toaster.wanted) ? <Suspense><Toaster gather={false} /></Suspense> : null;

const MORE = "/more";

export default function App() {
  const remote = useRemote();
  const path = usePath();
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
    <>
      <Fleet key={wanted ?? ""} remote={wanted} path={path} />
      <BusyBar />
      <Spotlight />
      <ApprovalDialog />
      <AccessRequests />
      <Messages />
    </>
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
    detail = "This window’s sign-in is out of date. Open spillup from its icon, or run spinup ui, for a new one.";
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
    <main className="dashboard-shell grid min-h-dvh place-items-center px-4 py-12">
      <section className="w-full max-w-sm rounded-[26px] bg-surface p-6 text-center" role="status">
        {status !== 401 && (!refusal || refusal.waiting) ? <Spinner className="mx-auto" /> : <MonitorSmartphone aria-hidden className="mx-auto size-7 text-muted" />}
        <h1 className="mt-4 text-[19px] font-semibold">{title}</h1>
        <p className="mt-1.5 break-words text-[14px] text-muted">{detail}</p>
        {machine ? <div className="mt-5"><Button size="md" variant="secondary" onPress={() => setRemote(null)}>Show This Machine</Button></div> : null}
      </section>
    </main>
  );
}

function useCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem("sidebar") === "collapsed"; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem("sidebar", collapsed ? "collapsed" : "open"); } catch { /* Kept for this tab. */ } }, [collapsed]);
  return [collapsed, () => setCollapsed(c => !c)];
}

/** Everything shown for one machine: remounted when the dashboard switches machines, so nothing stale stays. */
function Fleet({ remote, path }: { remote: string | null; path: string }) {
  const overview = useQuery(api.overview, 4000);
  const canPreload = !!overview.data?.installed && !overview.error && !overview.refreshError;
  useEffect(() => { if (canPreload) return startNavigationPreload(); }, [canPreload, remote]);
  const desktop = useDesktop();
  const [collapsed, toggle] = useCollapsed();
  const found = findView(path);
  const { hub, view } = path !== MORE && viewShows(found.view, overview.data) ? found : findView("/");
  const more = path === MORE;
  const refusal = overview.error instanceof ApiError ? overview.error.refusal : undefined;
  const place = useMemo(() => more ? null : {
    path: view.path, oneMachine: aboutOneMachine(view.path),
    views: hub.views.filter(v => viewShows(v, overview.data)).map(({ path, label }) => ({ path, label })),
  }, [more, hub, view, overview.data?.installed, overview.data?.service?.hub_only]);
  if ((remote && !overview.data) || refusal) return <Gate machine={remote} source="machine" error={overview.error} checking={overview.loading} retry={overview.reload} />;

  const back = more || (hub.tab && hub.views[0].path === view.path) ? null : () => (canGoBack() ? window.history.back() : navigate(hub.tab ? hub.views[0].path : MORE));
  const Page = view.page;
  const body = more ? <MorePage /> : <Suspense fallback={<PageSkeleton title={view.label} bleed={view.bleed} />}><Page /></Suspense>;
  return (
    <OverviewContext.Provider value={overview}>
      <BackAction.Provider value={back}>
        <PlaceContext.Provider value={place}>
          <div className="dashboard-shell flex min-h-dvh">
            {desktop ? <Sidebar hub={hub.id} collapsed={collapsed} onToggle={toggle} /> : null}
            <main className="@container/main min-w-0 flex-1">
              <PageBoundary key={more ? MORE : view.path}>
                {view.bleed && !more ? (
                  <div className="page-frame page-frame--bleed flex h-dvh flex-col lg:p-5">{body}</div>
                ) : (
                  <div className="page-frame mx-auto w-full max-w-[820px] lg:px-10 lg:pb-12">{body}</div>
                )}
              </PageBoundary>
            </main>
          </div>
          <ConnectionNotice remote={remote} />
          {desktop ? null : <TabBar active={more || !hub.tab ? MORE : hub.id} />}
        </PlaceContext.Provider>
      </BackAction.Provider>
    </OverviewContext.Provider>
  );
}

const PageSkeleton = ({ title, bleed }: { title: string; bleed?: boolean }) => <><LargeTitle title={title} bleed={bleed} /><GroupSkeleton rows={4} /></>;

/** A page that fails, or whose code an update replaced, never takes the whole dashboard with it. */
class PageBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid min-h-[60dvh] place-items-center p-6 text-center">
        <div>
          <h1 className="text-[19px] font-semibold">This page didn’t open</h1>
          <p className="mx-auto mt-1.5 max-w-sm break-words text-[14px] text-muted">spillup may have just updated. Reloading usually fixes it.</p>
          <div className="mt-5"><Button size="md" onPress={() => window.location.reload()}>Reload</Button></div>
        </div>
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
  if (!error || status !== 401 && status !== 403) {
    return (
      <div role="status" className="connection-status">
        {error ? <CloudOff className="size-4 shrink-0" aria-hidden="true" /> : <Spinner size="sm" color="current" />}
        <span>{error ? `${remote ?? "spillup"} isn’t answering · Retrying` : "Reconnecting · Showing saved data"}</span>
      </div>
    );
  }
  return (
    <Alert status="warning" className="connection-alert">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{status === 401 ? "Sign in again" : "Dashboard access denied"}</Alert.Title>
        <Alert.Description>{status === 401 ? "This window’s sign-in is out of date. Open spillup from its icon, or run spinup ui." : error.message}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

function SidebarLink({ hub, active, collapsed }: { hub: Hub; active: boolean; collapsed?: boolean }) {
  const path = hub.views[0].path;
  const link = (
    <a
      href={pageHref(path)}
      onClick={event => openPage(event, path)}
      onPointerEnter={() => loadPage(path)}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? hub.label : undefined}
      className={`flex items-center gap-2.5 rounded-[10px] py-[6px] text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${collapsed ? "justify-center px-1" : "px-2"} ${active ? "bg-foreground/[0.1] font-semibold" : "hover:bg-foreground/[0.05]"}`}
    >
      <BrandTile brand={hub.brand} icon={hub.icon} color={hub.color} size="sm" />
      {collapsed ? null : <span className="truncate">{hub.label}</span>}
    </a>
  );
  if (!collapsed) return link;
  return (
    <Tooltip delay={200}>
      <Tooltip.Trigger className="block">{link}</Tooltip.Trigger>
      <Tooltip.Content placement="right">{hub.label}</Tooltip.Content>
    </Tooltip>
  );
}

function Sidebar({ hub, collapsed, onToggle }: { hub: string; collapsed: boolean; onToggle: () => void }) {
  const { data } = useOverview();
  const icon = "rounded-full p-1.5 text-muted outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/60";
  return (
    <aside className={`glass-sidebar sticky top-2 z-20 m-2 flex h-[calc(100dvh-16px)] shrink-0 flex-col rounded-[22px] py-3 transition-[width] duration-200 ${collapsed ? "w-[60px] px-2" : "w-[224px] px-2.5"}`}>
      <div className={`mb-3 flex items-center gap-1.5 ${collapsed ? "flex-col" : ""}`}>
        {collapsed ? <button type="button" onClick={spotlight.open} aria-label="Search" className={icon}><Search className="size-4" /></button> : (
          <button type="button" onClick={spotlight.open} className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-full bg-foreground/[0.06] px-3 text-[13px] text-muted outline-none hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-accent/50">
            <Search className="size-3.5 shrink-0" /> Search <kbd className="ml-auto font-sans text-[11px] opacity-70">{/Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>
          </button>
        )}
        <button type="button" onClick={onToggle} aria-label={collapsed ? "Show the sidebar" : "Hide the sidebar"} className={icon}><PanelLeft className="size-4" /></button>
      </div>
      <nav aria-label="Pages" className="flex flex-1 flex-col overflow-y-auto">
        {shownSections(data).map((section, i) => (
          <div key={section.title} className="mb-3">
            {collapsed ? (i > 0 ? <div className="mx-2 my-2 h-px bg-separator" /> : null) : <div className="px-2 pb-1 text-[11px] font-semibold text-muted">{section.title}</div>}
            <div className="flex flex-col gap-0.5">{section.hubs.map(h => <SidebarLink key={h.id} hub={h} active={hub === h.id} collapsed={collapsed} />)}</div>
          </div>
        ))}
      </nav>
      {collapsed ? null : <HolderStatus />}
    </aside>
  );
}

function HolderStatus() {
  const { data } = useOverview();
  if (!data) return null;
  const s = data.service;
  const back = s?.recovering || s?.starting;
  const leader = s?.leading ? data?.name : s?.leader || s?.leader_addr?.split(":")[0];
  return (
    <a href={pageHref("/accounts")} onClick={e => openPage(e, "/accounts")} className="mt-2 flex items-center gap-2 rounded-[10px] px-2 py-1.5 text-xs text-muted outline-none hover:bg-foreground/[0.05] focus-visible:ring-2 focus-visible:ring-accent/60">
      {back ? <Spinner size="sm" color="current" /> : <Dot tone={leader ? "success" : "warning"} />}
      <span className="truncate">{back ? "Bringing the accounts back" : leader ? `Accounts on ${leader}` : data?.installed === false ? "Not set up" : "No holder yet"}</span>
    </a>
  );
}

/** Every page not in the tab bar, as iOS Settings lists them. */
function MorePage() {
  const { data } = useOverview();
  return (
    <>
      <LargeTitle title="More" actions={<Button size="md" variant="secondary" isIconOnly aria-label="Search" onPress={spotlight.open} icon={<Search />} />} />
      {shownSections(data).map(section => {
        const rest = section.hubs.filter(h => !h.tab);
        return rest.length ? (
          <Group key={section.title} title={section.title}>
            {rest.map(h => <Row key={h.id} icon={<BrandTile brand={h.brand} icon={h.icon} color={h.color} />} title={h.label} to={h.views[0].path} />)}
          </Group>
        ) : null;
      })}
    </>
  );
}

const tabItems = [
  ...tabHubs.map(h => ({ value: h.id, label: h.label, icon: <h.icon strokeWidth={1.9} /> })),
  { value: MORE, label: "More", icon: <Ellipsis strokeWidth={1.9} /> },
];

/** iOS 26's tab bar: press a tab, or drag the lens along the bar. */
function TabBar({ active }: { active: string }) {
  return (
    <div className="mobile-dock pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center">
      <GlassTabBar aria-label="Pages" items={tabItems} value={active} className="pointer-events-auto w-full max-w-[440px]"
        onValueChange={id => navigate(id === MORE ? MORE : tabHubs.find(h => h.id === id)!.views[0].path)} />
    </div>
  );
}
