import { Network, RefreshCw, SquareTerminal } from "lucide-react";
import { api } from "../lib/api";
import { useAction, useQuery, useRemote, useTaskProgress } from "../lib/hooks";
import { TaskLog } from "./TaskProgress";
import { Group, GroupSkeleton, IconTile, Mono, Row, Toggle } from "./ui";

/** SSH between your machines: this one's server, and `ssh <name>` for every other. */
export function SSHGroup() {
  const ssh = useQuery(api.ssh, 30000);
  const remote = useRemote();
  const { pending, run } = useAction();
  const { progress, setProgress, connectionError } = useTaskProgress("ssh");
  const task = !!progress;
  const st = ssh.data;
  if (!st) return ssh.loading ? <GroupSkeleton rows={2} /> : null;
  const server = st.server === "tailscale" ? "Tailscale SSH" : "OpenSSH Server";
  return (
    <>
      <Group
        title="SSH"
        footer={st.problem || undefined}
      >
        <Row
          icon={<IconTile icon={SquareTerminal} color="graphite" />}
          title={server}
          subtitle={st.on && st.address ? `ssh ${st.user}@${st.address}` : st.on ? "On" : "Off"}
          accessory={
            remote ? (
              <span className="text-[13px] text-muted">{st.on ? "On" : "Off"}</span>
            ) : (
              <Toggle
                label={server}
                isSelected={st.on}
                isDisabled={task}
                onChange={async (on) => {
                  if (await run("ssh", () => api.sshEnable(on))) setProgress({ running: true, done: false, log: [] });
                }}
              />
            )
          }
        />
        {st.hosts.map((h) => (
          <Row key={h} icon={<IconTile icon={Network} color="teal" />} title={h} value={<Mono copy>{`ssh ${h}`}</Mono>} />
        ))}
        <Row
          icon={<IconTile icon={RefreshCw} color="gray" />}
          title={pending === "sync" ? "Asking your machines…" : "Refresh Names and Keys"}
          tone="accent"
          busy={pending === "sync"}
          onPress={pending ? undefined : () => run("sync", api.sshSync, ssh.reload)}
        />
      </Group>
      {progress ? (
        <TaskLog
          progress={progress}
          connectionError={connectionError}
          hint={st.server === "tailscale" ? "Enter your password when asked: Tailscale needs it to change its settings." : "Approve the administrator prompt on this machine."}
          onRetry={() => setProgress(null)}
          onDone={() => {
            setProgress(null);
            void ssh.reload();
          }}
        />
      ) : null}
    </>
  );
}
