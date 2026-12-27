import { PageBar } from "../components/PageBar";
import { SetupPreview } from "../components/SetupPreview";
import { Button } from "../components/Button";
import { Crown, RefreshCw, Users } from "lucide-react";
import { useState } from "react";
import { useOverview } from "../lib/overview";
import { Choice, Group, GroupSkeleton, IconTile, Problem } from "../components/ui";
import { Board, BoardActions, useBoard, type Widget } from "../components/Board";
import { AccountsWidget, BatteriesWidget, ChecksWidget, FleetLoadWidget, DownloadsWidget, LimitsWidget, LinksWidget, LoadWidget, MachinesWidget, ShortcutsWidget, ToolsWidget, UsageWidget } from "../components/widgets";
import { TaskLog } from "../components/TaskProgress";
import { api } from "../lib/api";
import type { Placed } from "../lib/board";
import { targetOf, useOnlineMachines } from "../lib/fleet";
import { useTaskProgress } from "../lib/hooks";
import type { Overview } from "../lib/types";

export function OverviewPage() {
  const overview = useOverview();
  if (overview.data && !overview.data.installed) return <NotSetUp />;
  if (!overview.data) return <><PageBar title="Home" />{overview.loading ? <GroupSkeleton rows={4} /> : <Problem title="This machine didn’t answer" action={<Button variant="secondary" onPress={overview.reload}>Try Again</Button>}>{overview.error?.message}</Problem>}</>;
  return <Home host={overview.data} />;
}

const original: Placed[] = [
  { id: "accounts", size: "s" }, { id: "checks", size: "s" }, { id: "load", size: "m" }, { id: "usage", size: "l" }, { id: "machines", size: "m" }, { id: "limits", size: "m" },
  { id: "links", size: "m" }, { id: "downloads", size: "m" },
];

/** Your fleet at a glance: widgets you arrange yourself. */
function Home({ host }: { host: Overview }) {
  const { machines } = useOnlineMachines();
  const widgets: Widget[] = [
    { id: "accounts", title: "Accounts", sizes: ["s", "m"], to: "/accounts", render: size => <AccountsWidget host={host} size={size} /> },
    { id: "checks", title: "Doctor", sizes: ["s", "m", "l"], to: "/doctor", render: size => <ChecksWidget size={size} /> },
    { id: "load", title: "Load", sizes: ["m", "l", "x"], to: "/activity", render: size => <FleetLoadWidget size={size} /> },
    { id: "machines", title: "Machines", sizes: ["m", "l"], to: "/machines", render: size => <MachinesWidget size={size} /> },
    { id: "usage", title: "AI Usage", sizes: ["l", "m", "x"], to: "/usage", render: size => <UsageWidget size={size} /> },
    { id: "limits", title: "Limits", sizes: ["m", "l"], to: "/accounts", render: size => <LimitsWidget size={size} /> },
    { id: "links", title: "T3 Code Links", sizes: ["m", "l"], to: "/t3", render: size => <LinksWidget size={size} /> },
    { id: "downloads", title: "Newest Downloads", sizes: ["m", "l"], to: "/files", render: size => <DownloadsWidget size={size} /> },
    { id: "batteries", title: "Batteries", sizes: ["m"], to: "/activity", render: () => <BatteriesWidget /> },
    { id: "shortcuts", title: "Shortcuts", sizes: ["m"], render: () => <ShortcutsWidget /> },
    ...machines.map((m): Widget => ({ id: `load:${m.name}`, title: `Load of ${m.name}`, sizes: ["m", "l"], to: "/activity", render: size => <LoadWidget name={m.name} size={size} target={targetOf(m)} /> })),
    { id: "tools", title: "Most Used Tools", sizes: ["m", "l"], to: "/usage", render: size => <ToolsWidget size={size} /> },
  ];
  const board = useBoard("home", widgets, original);
  return <>
    <PageBar title="Home" actions={<BoardActions board={board} />} />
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
    { id: "hub", icon: Crown, color: "yellow", title: "Main", subtitle: "Holds the logins. Pick one that’s mostly on." },
    { id: "standby", icon: RefreshCw, color: "blue", title: "Worker + Standby", subtitle: "Takes over while the main one is off." },
    { id: "use", icon: Users, color: "gray", title: "Worker", subtitle: "Uses the accounts and keeps no logins." },
  ] as const;

  return (
    <>
      <PageBar title="Welcome to spillup" text="Name this machine and pick its role. spillup sets up the rest." />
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
          <Group title="This Machine's Name" footer="Lowercase letters, digits and dashes.">
            <div className="group-row">
              <input
                aria-label="This machine's name"
                value={name}
                onChange={(e) => setName(e.target.value.toLowerCase())}
                placeholder="my-desktop"
                className="w-full bg-transparent text-[17px] outline-none placeholder:text-muted lg:text-[13.5px]"
              />
            </div>
          </Group>
          <Group title="Role">
            {roles.map((r) => (
              <Choice key={r.id} icon={<IconTile icon={r.icon} color={r.color} />} title={r.title} subtitle={r.subtitle} chosen={role === r.id} onChoose={() => setRole(r.id)} />
            ))}
          </Group>
          {valid ? <SetupPreview key={`${name}/${role}`} name={name} role={role} /> : null}
          {problem ? <p role="alert" className="mb-4 px-4 text-sm text-danger">{problem}</p> : null}
          <Button size="lg" className="w-full lg:w-auto" isDisabled={!valid} onPress={start}>
            Set Up This Machine
          </Button>
        </>
      )}
    </>
  );
}
