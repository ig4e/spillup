import {
  Activity, ChartColumn, House, KeyRound, MonitorSmartphone, Network, Settings, ShieldCheck, Share2, Sparkles, Stethoscope, type LucideIcon,
} from "lucide-react";
import { lazy, type ComponentType } from "react";
import type { Tint } from "../components/ui";
import type { Overview } from "./types";

export interface View {
  path: string;
  label: string;
  /** The page itself once its code is here, else a stand-in that waits for it. */
  page: () => ComponentType;
  /** Loads the page's code ahead of the press that opens it. */
  load: () => Promise<unknown>;
  /** How much of the window it takes: a column of settings, a wide board, or everything without scrolling. */
  size?: "wide" | "full";
  /** Hides the view while it has nothing to offer. */
  shows?: (o: Overview) => boolean;
}

export interface Hub {
  id: string;
  label: string;
  icon: LucideIcon;
  color: Tint;
  brand?: string;
  /** Has its own button in the phone's tab bar; the rest are under More. */
  tab?: boolean;
  views: View[];
}

function view(path: string, label: string, fetch: () => Promise<Record<string, unknown>>, name: string, more: Partial<View> = {}): View {
  let ready: ComponentType | undefined;
  const load = async () => ready ??= (await fetch())[name] as ComponentType;
  const waiting = lazy(async () => ({ default: await load() }));
  return { path, label, load, page: () => ready ?? waiting, ...more };
}

const home: Hub = { id: "home", label: "Home", icon: House, color: "blue", tab: true, views: [view("/", "Home", () => import("../pages/Overview"), "OverviewPage", { size: "wide" })] };

export const sections: { title: string; hubs: Hub[] }[] = [
  { title: "Your Fleet", hubs: [
    home,
    { id: "devices", label: "Devices", icon: Network, color: "green", tab: true, views: [
      view("/machines", "Devices", () => import("../pages/Machines"), "MachinesPage"),
      view("/tailscale", "Network", () => import("../pages/Tailscale"), "TailscalePage"),
    ] },
    { id: "remote", label: "Remote", icon: MonitorSmartphone, color: "indigo", tab: true, views: [
      view("/desktop", "Desktop", () => import("../pages/Remote"), "RemotePage", { size: "wide" }),
      view("/terminal", "Terminal", () => import("../pages/Terminal"), "TerminalPage", { size: "full" }),
      view("/files", "Files", () => import("../pages/Files"), "FilesPage"),
    ] },
    { id: "activity", label: "Activity", icon: Activity, color: "teal", views: [view("/activity", "Activity", () => import("../pages/Activity"), "ActivityPage", { size: "full" })] },
  ] },
  { title: "AI", hubs: [
    { id: "t3", label: "T3 Code", icon: Share2, color: "graphite", brand: "t3", tab: true, views: [view("/t3", "T3 Code", () => import("../pages/T3"), "T3Page")] },
    { id: "usage", label: "AI Usage", icon: ChartColumn, color: "pink", views: [view("/usage", "AI Usage", () => import("../pages/Usage"), "UsagePage", { size: "wide" })] },
    { id: "accounts", label: "Accounts", icon: KeyRound, color: "orange", views: [
      view("/accounts", "Shared", () => import("../pages/Accounts"), "AccountsPage"),
      view("/sign-in", "Sign-In", () => import("../pages/SignIn"), "SignInPage", { shows: o => !o.service?.hub_only }),
      view("/proxy", "CLIProxyAPI", () => import("../pages/Proxy"), "ProxyPage", { size: "full" }),
    ] },
    { id: "agents", label: "Skills & MCP", icon: Sparkles, color: "purple", views: [
      view("/skills", "Skills", () => import("../pages/Skills"), "SkillsPage"),
      view("/mcp", "MCP Servers", () => import("../pages/MCP"), "MCPPage"),
    ] },
  ] },
  { title: "System", hubs: [
    { id: "security", label: "Security", icon: ShieldCheck, color: "blue", views: [view("/security", "Security", () => import("../pages/Security"), "SecurityPage")] },
    { id: "doctor", label: "Doctor", icon: Stethoscope, color: "red", views: [
      view("/doctor", "Checks", () => import("../pages/Doctor"), "DoctorPage"),
      view("/updates", "Updates", () => import("../pages/Doctor"), "DoctorPage"),
      view("/history", "History", () => import("../pages/History"), "HistoryPage"),
    ] },
    { id: "settings", label: "Settings", icon: Settings, color: "gray", views: [view("/settings", "Settings", () => import("../pages/Settings"), "SettingsPage")] },
  ] },
];

export const hubs = sections.flatMap(s => s.hubs);
export const tabHubs = hubs.filter(h => h.tab);

/** What a machine that isn't set up yet shows: setting it up, and what helps with that. */
const beforeSetup = new Set(["/", "/tailscale", "/doctor", "/updates", "/settings"]);

export function viewShows(v: View, o: Overview | null | undefined) {
  if (!o) return true;
  if (!o.installed) return beforeSetup.has(v.path);
  return v.shows?.(o) ?? true;
}

export function shownSections(o: Overview | null | undefined) {
  return sections
    .map(s => ({ ...s, hubs: s.hubs.map(h => ({ ...h, views: h.views.filter(v => viewShows(v, o)) })).filter(h => h.views.length) }))
    .filter(s => s.hubs.length);
}

export function findView(path: string): { hub: Hub; view: View } {
  for (const hub of hubs) for (const v of hub.views) if (v.path === path) return { hub, view: v };
  return { hub: home, view: home.views[0] };
}

/** Loads a page's code before it is opened; a failed load is retried when it is. */
export const loadPage = (path: string): Promise<unknown> => findView(path).view.load().catch(() => {});
