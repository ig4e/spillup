import { PageBar } from "../components/PageBar";
import { Sections } from "../components/Sections";
import { Appearance } from "../components/Appearance";
import { Clock, FolderGit2, Heart, Lock, Network, Server, ShieldCheck, Undo2 } from "lucide-react";
import { useOverview } from "../lib/overview";
import { SetupPreview } from "../components/SetupPreview";
import { QR } from "../components/QR";
import { BrandTile } from "../components/brand";
import { Group, GroupSkeleton, IconTile, Mono, Row, Toggle, holdName, osName } from "../components/ui";
import { useConfirm } from "../components/Confirm";
import { api, localDashboard } from "../lib/api";
import { useAction, useRemote } from "../lib/hooks";

export function SettingsPage() {
  const { data } = useOverview();
  const remote = useRemote();
  return (
    <>
      <PageBar title="Settings" />

      <Sections page="settings" items={[
        { id: "look", title: "Appearance", node: <Appearance /> },
        !remote && { id: "devices", title: "Your Devices", node: <DevicesGroup /> },
        { id: "service", title: "Accounts Service", node: <Group
        title="Accounts Service"
      >
        <Row icon={<IconTile icon={Server} color="green" />} title="Role" value={data ? holdName[data.hold] : "—"} to="/machines" />
        <Row icon={<IconTile icon={Network} color="teal" />} title="Address" value={data?.router_url ? <Mono copy>{data.router_url}</Mono> : data ? "Unavailable" : "—"} />
        <Row icon={<IconTile icon={Clock} color="orange" />} title="Take Over After" value={data ? `${Math.round(data.settings.failover_after_seconds / 60)} minutes` : "—"} />
        <Row icon={<IconTile icon={Undo2} color="indigo" />} title="Return to Main" value={data ? (data.settings.auto_failback ? "Automatically" : "Manually") : "—"} />
      </Group> },
        !remote && !!data?.installed && { id: "setup", title: "Setup Preview", node: <SetupPreview /> },
        { id: "about", title: "About", node: <Group title="About">
        <Row icon={<img src="/icon.svg" alt="" className="size-[30px] rounded-[8.5px]" />} title="spillup" value={data ? `${data.version} · ${osName(data.os)}` : "—"} />
        <Row
          icon={<BrandTile brand="github" icon={FolderGit2} />}
          title="Source"
          tone="accent"
          value="ig4e/spillup"
          onPress={() => window.open("https://github.com/ig4e/spillup", "_blank", "noopener")}
        />
        <Row
          icon={<IconTile icon={Heart} color="pink" />}
          title="Built on spinup"
          value="darkyeg/spinup"
          onPress={() => window.open("https://github.com/darkyeg/spinup", "_blank", "noopener")}
        />
      </Group> },
      ]} />
    </>
  );
}

/** Where your phone and other devices open this dashboard. */
function DevicesGroup() {
  const { data, loading, reload } = useOverview();
  const { pending, run } = useAction();
  const { ask, dialog } = useConfirm();
  const s = data?.settings;
  if (!s) return loading ? <GroupSkeleton rows={2} /> : null;
  return (
    <Group title="Your Devices">
      {s.device_access !== false && s.device_url ? (
        <div className="flex flex-col items-center gap-4 px-4 py-4 sm:flex-row sm:items-center">
          <QR value={s.device_url} size={148} />
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="text-[17px] font-semibold tracking-tight lg:text-[15px]">Open on Your Phone</div>
            <div className="mt-1 text-[14px] leading-snug text-muted lg:text-[13px]">Scan it on a phone that’s signed in to your Tailscale.</div>
            <div className="mt-2.5 flex justify-center sm:justify-start"><Mono copy>{s.device_url}</Mono></div>
          </div>
        </div>
      ) : null}
      {localDashboard && s.can_secure && s.device_access !== false ? <Row icon={<IconTile icon={Lock} color="green" />} title="HTTPS" busy={pending === "https"} accessory={
        <Toggle label="HTTPS" isSelected={!!s.device_https} isDisabled={!!pending} onChange={on => on ? ask({
          title: "Use HTTPS?", body: "Tailscale makes a certificate, which puts this machine’s name in a public list.", confirm: "Turn On", run: () => run("https", () => api.setDeviceHTTPS(true), reload),
        }) : void run("https", () => api.setDeviceHTTPS(false), reload)} />} /> : null}
      <Row icon={<IconTile icon={ShieldCheck} color="blue" />} title="Security" value={s.device_access === false ? "Closed" : undefined} to="/security" />
      {dialog}
    </Group>
  );
}
