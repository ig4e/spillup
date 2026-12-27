import { PageBar } from "../components/PageBar";
import { Sections } from "../components/Sections";
import { ExternalLink, Globe, KeyRound, Network, Waypoints } from "lucide-react";
import { useOverview } from "../lib/overview";
import { Button } from "../components/Button";
import { Dot, Group, GroupSkeleton, IconTile, Mono, Problem, Row, osName } from "../components/ui";
import { BrandTile, OsTile } from "../components/brand";
import { Scan } from "../components/Scan";
import { api } from "../lib/api";
import { relative } from "../lib/format";
import { useQuery } from "../lib/hooks";

export function TailscalePage() {
  const { data } = useOverview();
  const machines = useQuery(api.machines, 10000);
  const all = machines.data?.machines ?? [];
  const self = all.find((m) => m.is_self);
  const expiring = all.filter((m) => m.key_expiry && new Date(m.key_expiry).getTime() - Date.now() < 21 * 86400_000);

  return (
    <>
      <PageBar title="Network" />
      {machines.error || machines.data?.problem ? (
        <Problem title="Tailscale didn’t answer" action={<Button variant="secondary" onPress={machines.reload}>Try Again</Button>}>{machines.error?.message ?? machines.data?.problem}</Problem>
      ) : null}
      {machines.loading ? (
        <GroupSkeleton rows={3} />
      ) : machines.data ? (
        <Sections page="network" items={[
          { id: "here", title: "This Machine", node: <Group footer={machines.refreshError ? "Showing the last available network status." : undefined}>
            <Row icon={<BrandTile brand="tailscale" icon={Waypoints} />} title="This machine" value={<span className="flex items-center gap-1.5"><Dot tone={self?.online ? "success" : "danger"} /> {self?.name ?? data?.name ?? "—"}</span>} />
            <Row icon={<IconTile icon={Globe} color="blue" />} title="Address" value={self?.ip ? <Mono copy>{self.ip}</Mono> : <span className="text-muted">—</span>} />
            {self?.dns_name ? <Row icon={<IconTile icon={Network} color="teal" />} title="Name" value={<Mono copy>{self.dns_name}</Mono>} /> : null}
            <Row icon={<IconTile icon={ExternalLink} color="gray" />} title="Admin Console" tone="accent" onPress={() => window.open("https://login.tailscale.com/admin/machines", "_blank", "noopener")} />
          </Group> },
          expiring.length > 0 && { id: "expiring", title: "Logins Ending Soon", urgent: true, node: <Group title="Logins Ending Soon">
              {expiring.map((m) => (
                <Row key={m.name} icon={<IconTile icon={KeyRound} color="orange" />} title={m.name} value={`expires ${relative(m.key_expiry)}`} accessory={<Button variant="secondary" onPress={() => window.open(`https://login.tailscale.com/admin/machines/${m.ip}`, "_blank", "noopener")}>Turn Off Expiry</Button>} />
              ))}
            </Group> },
          { id: "devices", title: "Devices", node: <Group title="Devices" footer={`${all.filter((m) => m.online).length} of ${all.length} online`}>
            {all.map((m) => {
              return (
                <Row
                  key={m.name}
                  icon={<OsTile os={m.os} dim={!m.online} />}
                  title={m.name}
                  subtitle={`${osName(m.os)} · ${m.ip ?? "—"}`}
                  value={<span className="flex items-center gap-1.5"><Dot tone={m.expired ? "danger" : m.online ? "success" : "muted"} /> {m.expired ? "Key expired" : m.online ? "Online" : relative(m.last_seen)}</span>}
                />
              );
            })}
          </Group> },
          { id: "scan", title: "Find spillup", node: <Scan /> },
        ]} />
      ) : null}
    </>
  );
}
