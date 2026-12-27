import { PanelLeft, Search } from "lucide-react";
import { memo } from "react";
import { useOverview } from "../lib/overview";
import { loadPage, shownSections, type Hub } from "../lib/nav";
import { BrandTile } from "./brand";
import { Spinner } from "./Progress";
import { spotlight } from "./Spotlight";
import { Dot, openPage, pageHref } from "./ui";

const shortcut = /Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K";

/** The window's left edge, as in System Settings: search, every page, and who holds the accounts. */
export const Sidebar = memo(function Sidebar({ hub, narrow, onToggle }: { hub: string; narrow: boolean; onToggle: () => void }) {
  const { data } = useOverview();
  return (
    <aside className={`sidebar ${narrow ? "sidebar--narrow" : ""}`}>
      <div className="sidebar-top">
        {narrow ? <button type="button" className="round-icon" aria-label="Search" onClick={spotlight.open}><Search /></button>
          : <button type="button" className="sidebar-search" onClick={spotlight.open}><Search aria-hidden /> Search <kbd>{shortcut}</kbd></button>}
        <button type="button" className="round-icon" aria-label={narrow ? "Show the sidebar" : "Hide the sidebar"} onClick={onToggle}><PanelLeft /></button>
      </div>
      <nav aria-label="Pages">
        {shownSections(data).map(section => (
          <section key={section.title}>
            {narrow ? null : <h2>{section.title}</h2>}
            {section.hubs.map(h => <SidebarLink key={h.id} hub={h} active={hub === h.id} narrow={narrow} />)}
          </section>
        ))}
      </nav>
      <Holder />
    </aside>
  );
});

function SidebarLink({ hub, active, narrow }: { hub: Hub; active: boolean; narrow: boolean }) {
  const path = hub.views[0].path;
  return (
    <a href={pageHref(path)} className="side-link" onClick={event => openPage(event, path)} onPointerEnter={() => void loadPage(path)}
      aria-current={active ? "page" : undefined} aria-label={narrow ? hub.label : undefined} title={narrow ? hub.label : undefined}>
      <BrandTile brand={hub.brand} icon={hub.icon} color={hub.color} size="sm" />
      {narrow ? null : <span className="truncate">{hub.label}</span>}
    </a>
  );
}

function Holder() {
  const { data } = useOverview();
  const s = data?.service;
  const back = s?.recovering || s?.starting;
  const leader = s?.leading ? data?.name : s?.leader || s?.leader_addr?.split(":")[0];
  return (
    <div className="sidebar-foot">
      <a href={pageHref("/accounts")} onClick={e => openPage(e, "/accounts")} className="side-link !h-11" title="Who holds the accounts">
        <span className="grid size-6 shrink-0 place-items-center">{back ? <Spinner size={16} /> : <Dot tone={leader ? "success" : data ? "warning" : "muted"} />}</span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate">{back ? "Coming back" : leader ?? (data ? data.installed === false ? "Not set up" : "Nobody yet" : " ")}</span>
          <small className="truncate">{data ? "Holds the accounts" : " "}</small>
        </span>
      </a>
    </div>
  );
}
