import { Clock, FolderGit2, Heart, Network, Palette, Server, ShieldCheck, Undo2 } from "lucide-react";
import { useOverview } from "../App";
import { SetupPreview } from "../components/SetupPreview";
import { QR } from "../components/QR";
import { BrandTile } from "../components/brand";
import { Group, GroupSkeleton, IconTile, LargeTitle, Mono, Row, Segmented, holdName, osName } from "../components/ui";
import { useRemote, useTheme } from "../lib/hooks";

export function SettingsPage() {
  const { data } = useOverview();
  const [theme, setTheme] = useTheme();
  const remote = useRemote();
  return (
    <>
      <LargeTitle title="Settings" />

      <Group title="Appearance">
        <Row
          icon={<IconTile icon={Palette} color="blue" />}
          title="Appearance"
          accessory={
            <Segmented
              label="Appearance"
              value={theme}
              onChange={setTheme}
              options={[
                { id: "system", label: "Auto" },
                { id: "light", label: "Light" },
                { id: "dark", label: "Dark" },
              ]}
            />
          }
        />
      </Group>

      {remote ? null : <DevicesGroup />}

      <Group
        title="Accounts Service"
        footer={
          <>
            Choose the main machine on the Machines page, and where the logins live on the Accounts page.
          </>
        }
      >
        <Row icon={<IconTile icon={Server} color="green" />} title="Role" value={data ? holdName[data.hold] : "—"} to="/machines" />
        <Row icon={<IconTile icon={Network} color="teal" />} title="Address" value={data?.router_url ? <Mono copy>{data.router_url}</Mono> : data ? "Unavailable" : "—"} />
        <Row icon={<IconTile icon={Clock} color="orange" />} title="Fail over after" value={data ? `${Math.round(data.settings.failover_after_seconds / 60)} minutes offline` : "—"} />
        <Row icon={<IconTile icon={Undo2} color="indigo" />} title="Hand back to the main machine" value={data ? (data.settings.auto_failback ? "Automatically" : "Manually") : "—"} />
      </Group>

      {remote || !data?.installed ? null : <SetupPreview />}

      <Group title="About">
        <Row icon={<img src="/icon.svg" alt="" className="size-7 rounded-[7px]" />} title="spillup" value={data ? `${data.version} · ${osName(data.os)}` : "—"} />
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
      </Group>
    </>
  );
}

/** Where your phone and other devices open this dashboard. */
function DevicesGroup() {
  const { data, loading } = useOverview();
  const s = data?.settings;
  if (!s) return loading ? <GroupSkeleton rows={2} /> : null;
  return (
    <Group title="Your Devices" footer="Install Tailscale on it and sign in with the same account. It then works at home and away, and nobody else’s device can reach it.">
      {s.device_access !== false && s.device_url ? (
        <div className="flex flex-col items-center gap-4 px-4 py-4 sm:flex-row sm:items-center">
          <QR value={s.device_url} size={148} />
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="text-[15px] font-semibold">Open on Your Phone</div>
            <div className="mt-1 text-[13px] text-muted">Point your phone’s camera here, then Share → Add to Home Screen for an app icon.</div>
            <div className="mt-2.5 flex justify-center sm:justify-start"><Mono copy>{s.device_url}</Mono></div>
          </div>
        </div>
      ) : null}
      <Row icon={<IconTile icon={ShieldCheck} color="blue" />} title="What your devices may do" subtitle={s.device_access === false ? "They can’t open this dashboard now" : "Dashboard, terminals, files, screen and clipboard"} to="/security" />
    </Group>
  );
}
