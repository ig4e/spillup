import { SetupPreview } from "../components/SetupPreview";
import { Button } from "../components/Button";
import { Crown, RefreshCw, Users } from "lucide-react";
import { useState } from "react";
import { useOverview } from "../App";
import { Choice, Group, GroupSkeleton, IconTile, LargeTitle, Row } from "../components/ui";
import { Board, BoardActions, useBoard, type Widget } from "../components/Board";
import { AccountsWidget, ChecksWidget, DownloadsWidget, LimitsWidget, LinksWidget, MachinesWidget, ToolsWidget, UsageWidget } from "../components/widgets";
import { OverviewActivity } from "../components/OverviewActivity";
import { TaskLog } from "../components/TaskProgress";
import { api } from "../lib/api";
import type { Placed } from "../lib/board";
import { useTaskProgress } from "../lib/hooks";
import type { Overview } from "../lib/types";

export function OverviewPage() {
  const overview = useOverview();
  if (overview.data && !overview.data.installed) return <NotSetUp />;
  if (!overview.data) return <><LargeTitle title="Home" />{overview.loading ? <GroupSkeleton rows={4} /> : <Group><Row title={overview.error?.message ?? "This machine didn’t answer"} accessory={<Button variant="secondary" onPress={overview.reload}>Try Again</Button>} /></Group>}</>;
  return <Home host={overview.data} />;
}

const original: Placed[] = [
  { id: "accounts", size: "m" }, { id: "checks", size: "m" }, { id: "load", size: "l" }, { id: "machines", size: "l" }, { id: "usage", size: "m" }, { id: "limits", size: "m" }, { id: "links", size: "m" },
];

/** Your fleet at a glance: widgets you arrange yourself. */
function Home({ host }: { host: Overview }) {
  const widgets: Widget[] = [
    { id: "accounts", title: "Accounts", sizes: ["m", "l"], render: () => <AccountsWidget host={host} /> },
    { id: "checks", title: "Doctor", sizes: ["m", "s"], render: () => <ChecksWidget /> },
    { id: "load", title: "This Machine", sizes: ["l"], render: () => <OverviewActivity host={host} /> },
    { id: "machines", title: "Machines", sizes: ["l", "m"], render: () => <MachinesWidget /> },
    { id: "usage", title: "AI Usage", sizes: ["m", "l"], render: () => <UsageWidget /> },
    { id: "limits", title: "Limits", sizes: ["m", "l"], render: () => <LimitsWidget /> },
    { id: "links", title: "T3 Code Links", sizes: ["m", "s"], render: () => <LinksWidget /> },
    { id: "downloads", title: "Newest Downloads", sizes: ["m", "l"], render: () => <DownloadsWidget /> },
    { id: "tools", title: "Most Used Tools", sizes: ["m", "l"], render: () => <ToolsWidget /> },
  ];
  const board = useBoard("home", widgets, original);
  return <>
    <LargeTitle title="Home" actions={<BoardActions board={board} />} />
    <Board board={board} />
  </>;
}

function NotSetUp() {
  const { reload } = useOverview();
  const [name, setName] = useState("");
  const [role, setRole] = useState<"hub" | "standby" | "use">("standby");
  const { progress, setProgress, connectionError } = useTaskProgress("setup");
  const [problem, setProblem] = useState<string | null>(null);
  const valid = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name);


  const start = async () => {
    try {
      await api.setup(name, role);
      setProblem(null);
      setProgress({ running: true, done: false, log: [] });
    } catch (e) {
      setProblem((e as Error).message);
    }
  };

  const roles = [
    { id: "hub", icon: Crown, color: "yellow", title: "Main", subtitle: "Works, and holds the logins for every machine. Pick the one that’s on the most." },
    { id: "standby", icon: RefreshCw, color: "blue", title: "Worker + Standby", subtitle: "Works with the accounts, and takes over holding them while the main machine is off." },
    { id: "use", icon: Users, color: "gray", title: "Worker", subtitle: "Works with the accounts through the main machine and keeps no copy of the logins." },
  ] as const;

  return (
    <>
      <LargeTitle title="Welcome to spillup" subtitle="Every machine works with your accounts at the same time; one of them holds the logins. Set this machine up and spillup installs Tailscale, the accounts service, T3 Code's link and your skills, and starts them at boot." />
      {progress ? (
        <TaskLog
          progress={progress}
          connectionError={connectionError}
          hint="Approve any administrator prompt, and sign in to Tailscale when the link appears."
          onRetry={() => setProgress(null)}
          onDone={() => void reload()}
        />
      ) : (
        <>
          <Group title="This Machine's Name" footer="Its address on your network: lowercase letters, digits and dashes.">
            <div className="px-4 py-2.5">
              <input
                aria-label="This machine's name"
                value={name}
                onChange={(e) => setName(e.target.value.toLowerCase())}
                placeholder="my-desktop"
                className="w-full bg-transparent text-[14px] outline-none placeholder:text-muted"
              />
            </div>
          </Group>
          <Group title="Role">
            {roles.map((r) => (
              <Choice key={r.id} icon={<IconTile icon={r.icon} color={r.color} />} title={r.title} subtitle={r.subtitle} chosen={role === r.id} onChoose={() => setRole(r.id)} />
            ))}
          </Group>
          {valid ? <SetupPreview key={`${name}/${role}`} name={name} role={role} /> : null}
          {problem ? <p className="mb-4 px-1 text-sm text-danger">{problem}</p> : null}
          <Button isDisabled={!valid} onPress={start}>
            Set Up This Machine
          </Button>
        </>
      )}
    </>
  );
}
