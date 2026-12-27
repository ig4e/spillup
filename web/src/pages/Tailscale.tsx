import { Alert } from "@heroui/react";
import { ExternalLink, Globe, KeyRound, Network, Waypoints } from "lucide-react";
import { useOverview } from "../App";
import { Button } from "../components/Button";
import { Dot, Group, GroupSkeleton, IconTile, LargeTitle, Mono, Row, osName } from "../components/ui";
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
      <LargeTitle title="Network" />
      {machines.error || machines.data?.problem ? (
        <Alert status="danger" className="mb-6">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Tailscale didn’t answer</Alert.Title>
            <Alert.Description>{machines.error?.message ?? machines.data?.problem}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {machines.loading ? (
        <GroupSkeleton rows={3} />
      ) : machines.data ? (
        <>
          <Group footer={machines.refreshError ? "Showing the last available network status." : undefined}>
            <Row icon={<BrandTile brand="tailscale" icon={Waypoints} />} title="This machine" value={<span className="flex items-center gap-1.5"><Dot tone={self?.online ? "success" : "danger"} /> {self?.name ?? data?.name ?? "—"}</span>} />
            <Row icon={<IconTile icon={Globe} color="blue" />} title="Address" value={self?.ip ? <Mono copy>{self.ip}</Mono> : <span className="text-muted">—</span>} />
            {self?.dns_name ? <Row icon={<IconTile icon={Network} color="teal" />} title="Name on the tailnet" value={<Mono copy>{self.dns_name}</Mono>} /> : null}
            <Row icon={<IconTile icon={ExternalLink} color="gray" />} title="Admin Console" tone="accent" onPress={() => window.open("https://login.tailscale.com/admin/machines", "_blank", "noopener")} />
          </Group>
          {expiring.length ? (
            <Group title="Keys Expiring Soon" footer="A machine whose key expires drops off the tailnet until someone signs in on it. Disable key expiry for your own machines in the admin console.">
              {expiring.map((m) => (
                <Row key={m.name} icon={<IconTile icon={KeyRound} color="orange" />} title={m.name} value={`expires ${relative(m.key_expiry)}`} accessory={<Button variant="secondary" onPress={() => window.open(`https://login.tailscale.com/admin/machines/${m.ip}`, "_blank", "noopener")}>Turn Off Expiry</Button>} />
              ))}
            </Group>
          ) : null}
          <Group title="Devices" footer={`${all.filter((m) => m.online).length} of ${all.length} online. spillup reads this list from Tailscale; there's nothing to keep up to date.`}>
            {all.map((m) => {
              return (
                <Row
                  key={m.name}
                  icon={<OsTile os={m.os} dim={!m.online} />}
                  title={m.name}
                  subtitle={`${osName(m.os)} · ${m.ip ?? "—"}`}
                  value={<span className="flex items-center gap-1.5"><Dot tone={m.expired ? "danger" : m.online ? "success" : "muted"} /> {m.expired ? "Key expired" : m.online ? "Online" : `Seen ${relative(m.last_seen)}`}</span>}
                />
              );
            })}
          </Group>
          <Scan />
        </>
      ) : null}
    </>
  );
}
