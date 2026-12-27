import { Button } from "../components/Button";
import { CloudDownload, Package, RefreshCw, RotateCcw, Share2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { BrandTile } from "../components/brand";
import { useConfirm } from "../components/Confirm";
import { ProgressLine } from "../components/Progress";
import { TaskLog } from "../components/TaskProgress";
import { Group, GroupSkeleton, IconTile, Row, Toggle } from "../components/ui";
import type { FleetPreview } from "../lib/types";
import { useOptimisticSetting } from "../lib/useOptimisticSetting";
import { describeUpdate, splitFailure, useSelfUpdate } from "../lib/useSelfUpdate";
import { api, localDashboard } from "../lib/api";
import { useAction, useQuery, useRemote, useTaskProgress } from "../lib/hooks";

export function UpdatesSection() {
  const update = useQuery(api.update);
  const { pending, run } = useAction();
  const auto = useOptimisticSetting(api.update, update.data, api.setAutoUpdate, (previous, enabled) => ({ ...previous, auto: enabled }));
  const remote = useRemote();
  const [asking, setAsking] = useState(false);
  const data = auto.data;
  const newer = data?.latest && data.latest.replace(/^v/, "") !== data.current.replace(/^v/, "");
  const self = useSelfUpdate(update.data?.current, update.reload);
  const updating = self.progress?.running === true;
  const failed = updating ? [] : self.progress?.failed ?? [];
  const { ask, dialog } = useConfirm();
  const start = (t3 = false) => run("update", () => api.startUpdate(t3), self.reload);

  return (
    <>
      {dialog}
      {update.error ? <Group>
        <Row wrap title="Couldn’t check for updates" subtitle={update.error.message} />
        <Row title="Try Again" tone="accent" onPress={() => void update.reload()} />
      </Group> : null}
      {!data && update.error ? null : !data ? (
        <GroupSkeleton rows={2} />
      ) : (
        <>
          <div className="verdict">
            <IconTile icon={updating || newer ? CloudDownload : RefreshCw} color={updating || newer ? "blue" : data.latest ? "green" : "gray"} size="lg" />
            {updating ? <Updating {...describeUpdate(self.progress!, self.restarting)} /> : <>
              <h2>{!data.latest ? "Couldn’t Check for Updates" : newer ? `spillup ${data.latest} Is Available` : "spillup Is Up to Date"}</h2>
              <p>{data.latest ? `This machine runs ${data.current}.` : `GitHub didn’t answer. This machine runs ${data.current}.`}</p>
              {data.latest ? null : <Button size="md" variant="secondary" isPending={asking} onPress={async () => { setAsking(true); try { await update.reload(); } finally { setAsking(false); } }}>Try Again</Button>}
              {newer ? <Button size="md" isPending={pending === "update"} onPress={() => start()}>Update Now</Button> : null}
            </>}
          </div>
          {failed.length ? <Group title="Not Updated">
            {failed.map(splitFailure).map(f => <Row key={f.what} wrap icon={<IconTile icon={TriangleAlert} color="orange" />} title={f.what} subtitle={f.why} />)}
            <Row title="Try Again" tone="accent" busy={pending === "update"} onPress={() => start()} />
          </Group> : null}
          <Group>
            <Row
              icon={<IconTile icon={CloudDownload} color="blue" />}
              title="Automatic Updates"
              accessory={
                <Toggle
                  label="Update automatically"
                  isSelected={data.auto}
                  isDisabled={auto.pending}
                  onChange={auto.save}
                />
              }
            />
          </Group>
          {data.t3 ? <Group>
            <Row icon={<BrandTile brand="t3" icon={Share2} color="graphite" />} title="Update T3 Code…" tone="accent" onPress={updating || pending ? undefined : () => ask({
              title: "Update T3 Code?",
              body: "T3 Code restarts, which stops the agents working in it.",
              confirm: "Update",
              run: () => start(true),
            })} />
          </Group> : null}
          {remote ? null : <FleetRollout />}
          {data.system_managed && localDashboard && !remote ? <SystemUpdates pending={data.system ?? []} reload={update.reload} /> : null}
          <Group>
            <Row
              icon={<IconTile icon={RotateCcw} color="gray" />}
              title={pending === "restart" ? "Restarting…" : "Restart spillup"}
              tone="accent"
              busy={pending === "restart"}
              onPress={pending || updating ? undefined : () => run("restart", api.restart)}
            />
          </Group>
        </>
      )}
    </>
  );
}

function Updating({ text, value }: { text: string; value?: number }) {
  return (
    <>
      <h2>Updating spillup</h2>
      <p role="status" className="tabular-nums">{text}</p>
      <div className="mt-[18px] w-full max-w-72"><ProgressLine label="Update" value={value} /></div>
    </>
  );
}

/** The system's own packages, which own Tailscale, Sunshine and Moonlight here: a full update you start. */
function SystemUpdates({ pending, reload }: { pending: string[]; reload: () => Promise<void> }) {
  const { progress, setProgress, connectionError } = useTaskProgress("update");
  const { pending: busy, run } = useAction();
  if (progress) {
    return (
      <TaskLog
        progress={progress}
        connectionError={connectionError}
        hint="spillup runs a full system update (pacman -Syu), the only kind Arch supports."
        onRetry={() => setProgress(null)}
        onDone={() => {
          setProgress(null);
          void reload();
        }}
      />
    );
  }
  const ours = pending.filter((p) => ["tailscale", "sunshine", "moonlight-qt"].includes(p));
  return (
    <Group
      title="System Packages"
      footer={
        pending.length
          ? "Runs pacman -Syu and asks for your password."
          : undefined
      }
    >
      <Row
        icon={<IconTile icon={Package} color={ours.length ? "orange" : "gray"} />}
        title={pending.length ? `${pending.length} package${pending.length === 1 ? "" : "s"} can update` : "Up to date"}
        subtitle={ours.length ? `Including ${ours.join(", ")}` : undefined}
      />
      {pending.length ? (
        <Row
          icon={<IconTile icon={CloudDownload} color="blue" />}
          title={busy === "system" ? "Starting…" : "Update System"}
          tone="accent"
          busy={busy === "system"}
          onPress={busy ? undefined : async () => {
            if (await run("system", api.updateSystem)) setProgress({ running: true, done: false, log: [] });
          }}
        />
      ) : null}
    </Group>
  );
}

function FleetRollout() {
  const [plan, setPlan] = useState<FleetPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = async () => {
    setBusy(true);
    setError("");
    setPlan(null);
    try {
      setPlan(await api.rolloutPlan());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!localDashboard) return null;

  return (
    <Group title="One Machine at a Time">
      <Row title={busy ? "Checking machines…" : "Preview Order"} tone="accent" busy={busy} onPress={preview} />
      {plan?.output ? <pre className="overflow-x-auto whitespace-pre-wrap break-words px-4 py-3 text-xs">{plan.output}</pre> : null}
      {error || plan?.problem ? <p role="alert" className="px-4 py-2 text-sm text-warning">{error || plan?.problem}</p> : null}
    </Group>
  );
}
