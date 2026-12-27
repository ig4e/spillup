import { api, currentRemote, type DashboardRead } from "./api";
import { prefetchQuery } from "./hooks";
import { hubs, loadPage } from "./nav";

// Only read data the destination displays immediately. Diagnostics, credentials,
// provider quota requests, streams and terminals stay behind their own controls.
const pageReads: Record<string, DashboardRead<unknown>[]> = {
  "/": [api.localManagedMachines, api.skills],
  "/machines": [api.localManagedMachines, api.machines],
  "/activity": [api.localManagedMachines],
  "/more": [api.localManagedMachines, api.localOverview],
  "/tailscale": [api.machines],
  "/skills": [api.skills],
  "/accounts": [api.apps],
  "/sign-in": [api.own],
  "/proxy": [api.own, api.localOverview],
  "/t3": [api.localManagedMachines],
  "/desktop": [api.localManagedMachines, api.remote],
  "/doctor": [api.doctor],
  "/security": [api.access],
  "/terminal": [api.localManagedMachines, api.localOverview],
};

function mayPreload() {
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  return document.visibilityState === "visible" && navigator.onLine &&
    !connection?.saveData && !connection?.effectiveType?.includes("2g");
}

/** Installed after the selected machine has returned an authenticated overview. */
export function startNavigationPreload() {
  const machine = currentRemote();
  const allowed = () => currentRemote() === machine && mayPreload();
  const warmTarget = (element: EventTarget | null) => {
    if (!allowed() || !(element instanceof Element)) return;
    const link = element.closest<HTMLAnchorElement>("a[href]");
    if (!link || link.origin !== location.origin || link.pathname === location.pathname) return;
    const targetMachine = new URL(link.href).searchParams.get("machine");
    if (targetMachine && targetMachine !== machine) return;
    loadPage(link.pathname);
    for (const read of pageReads[link.pathname] ?? []) void prefetchQuery(read);
  };

  const warmLink = (event: Event) => warmTarget(event.target);
  warmTarget(document.activeElement);

  // Every page's code, one at a time while nothing else happens, so opening one never waits for it.
  const warmTabs = async () => {
    if (!allowed()) return;
    void prefetchQuery(api.localManagedMachines);
    for (const view of hubs.flatMap(h => h.views)) {
      if (!allowed()) return;
      await view.load().catch(() => {});
    }
  };
  const useIdle = typeof window.requestIdleCallback === "function";
  const id = useIdle ? window.requestIdleCallback(() => void warmTabs(), { timeout: 1500 }) : window.setTimeout(() => void warmTabs(), 300);

  document.addEventListener("focusin", warmLink);
  document.addEventListener("pointerover", warmLink, { passive: true });
  document.addEventListener("pointerdown", warmLink, { passive: true });
  return () => {
    if (useIdle) window.cancelIdleCallback(id);
    else window.clearTimeout(id);
    document.removeEventListener("focusin", warmLink);
    document.removeEventListener("pointerover", warmLink);
    document.removeEventListener("pointerdown", warmLink);
  };
}
