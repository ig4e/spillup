import { PageBar } from "../components/PageBar";
import { ActionMenu } from "../components/Menu";
import { ProgressLine } from "../components/Progress";
import { Check, ExternalLink, Layers, Server } from "lucide-react";
import { useState } from "react";
import { useOverview } from "../lib/overview";
import { Group, GroupSkeleton, IconTile, Row } from "../components/ui";
import { api } from "../lib/api";
import { useQuery, useRemote } from "../lib/hooks";

const mocked = import.meta.env.VITE_MOCK === "1";

/** One CLIProxyAPI the page can show: whose it is, and which logins it holds. */
interface Source {
  id: "shared" | "own";
  machine: string;
  /** The machine to fetch it through, or null for this one. */
  via: string | null;
  label: string;
}

/** CLIProxyAPI's own dashboard, window-sized and signed in, with every source named by the machine it runs on. */
export function ProxyPage() {
  const overview = useOverview();
  const data = overview.data;
  const remote = useRemote();
  const local = useQuery(api.localOverview);
  const own = useQuery(api.own);
  const [picked, setPicked] = useState<Source["id"] | null>(null);

  const viewed = data?.name ?? "";
  const here = remote ? local.data?.name : viewed;
  const s = data?.service;
  const holder = s?.leading ? viewed : s?.leader || "";

  const sources: Source[] = [];
  if (holder && here && (s?.leading || holder !== viewed)) {
    sources.push({
      id: "shared",
      machine: holder,
      via: holder === here ? null : holder,
      label: "Shared accounts",
    });
  }
  if (viewed && own.data?.running && (here || !holder)) {
    sources.push({
      id: "own",
      machine: viewed,
      via: remote,
      label: "Own sign-ins",
    });
  }
  const source = sources.find((x) => x.id === picked) ?? sources[0];
  const back = !!s && !s.leading && (s.recovering || s.starting || (!!s.leader && s.leader === viewed));
  const src = source ? `/cpa/${source.id}/${source.via ? `?machine=${encodeURIComponent(source.via)}` : ""}` : "";
  const loading = overview.loading || (remote && local.loading) || own.loading;
  const problem = overview.error?.message ?? data?.service_problem ?? (remote ? local.error?.message : undefined) ?? own.error?.message;

  return (
    <>
      <PageBar title="CLIProxyAPI" actions={source ? <ActionMenu label="More" actions={[
        ...(sources.length > 1 ? sources.map(x => ({ id: x.id, label: `${x.label} on ${x.machine}`, icon: x.id === source.id ? <Check /> : <Layers />, onSelect: () => setPicked(x.id) })) : []),
        { id: "tab", label: "Open in a New Tab", icon: <ExternalLink />, onSelect: () => window.open(src, "_blank", "noopener") },
      ]} /> : undefined} />

      {back && source?.id !== "own" ? (
        <div role="status" className="pane">
          <h2>Bringing CLIProxyAPI back</h2>
          <p>{s?.waiting || `It is starting on ${viewed}.`}</p>
          <div className="w-56"><ProgressLine label="Bringing CLIProxyAPI back" /></div>
        </div>
      ) : !source && loading ? <GroupSkeleton rows={2} /> : !source && problem ? (
        <Group><Row wrap title="Couldn’t locate CLIProxyAPI" subtitle={problem} /></Group>
      ) : !source ? (
        <div className="mx-auto w-full max-w-[640px]">
          <Group footer="No machine holds the accounts right now.">
            <Row icon={<IconTile icon={Server} color="gray" />} title={<span className="text-muted">No CLIProxyAPI to show</span>} />
          </Group>
        </div>
      ) : mocked ? (
        <div className="pane">
          CLIProxyAPI on {source.machine} ({source.id === "shared" ? "shared accounts" : "own sign-ins"}) fills this space.
        </div>
      ) : (
        <iframe
          key={src}
          title={`CLIProxyAPI on ${source.machine}`}
          src={src}
          className="full-frame"
        />
      )}
    </>
  );
}
