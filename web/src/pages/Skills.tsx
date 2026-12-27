import { ArchiveRestore, FolderGit2, HardDrive, Plus, RefreshCw, Share2, Sparkles, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { BrandTile } from "../components/brand";
import { Button } from "../components/Button";
import { useConfirm } from "../components/Confirm";
import { DocumentHistory } from "../components/DocumentHistory";
import { ActionMenu } from "../components/Menu";
import { PageBar } from "../components/PageBar";
import { Sections } from "../components/Sections";
import { ProgressLine } from "../components/Progress";
import { Segmented } from "../components/Segmented";
import { Sheet } from "../components/Sheet";
import { Group, GroupSkeleton, IconTile, Problem, Row, Toggle } from "../components/ui";
import { api, localDashboard } from "../lib/api";
import { capitalize, relative } from "../lib/format";
import { useAction, useQuery, useRemote } from "../lib/hooks";
import type { RemovedSkill, SharedSkill, SkillSharingAction, Skills } from "../lib/types";
import { useOptimisticSetting } from "../lib/useOptimisticSetting";

type SkillScope = { name: string; kind: "private" | "shared" | "unmanaged"; fleet?: boolean; path?: string };

const scopeLabels: Record<SkillSharingAction | "adopt", string> = {
  private: "Keep local copy", resume: "Use shared copy", publish: "Publish local copy", adopt: "Share with library",
};
const scopeDetails: Record<SkillSharingAction | "adopt", string> = {
  private: "This machine will keep its own editable copy when the library changes.",
  resume: "Replace this machine’s edits with the current shared skill and follow future changes.",
  publish: "Publish this machine’s skill files to the library for your other machines to use.",
  adopt: "Add this skill to the shared library for your other machines.",
};

const TOKEN_BUDGET = 8000;

export function SkillsPage() {
  const skills = useQuery(api.skills);
  const { pending, run } = useAction();
  const [adding, setAdding] = useState(false);
  const [scope, setScope] = useState<SkillScope | null>(null);
  const mode = useOptimisticSetting(api.skills, skills.data,
    (machine, edit: { name: string; auto: boolean }) => api.setMode(machine, edit.name, edit.auto),
    (previous, edit): Skills => ({
      ...previous,
      shared: previous.shared.map(skill => skill.name === edit.name ? { ...skill, mode: edit.auto ? "auto" : "manual" } : skill),
    }));
  const data = mode.data;
  const local = localDashboard && !useRemote();
  const canScope = local && !!data?.sharing_available;
  const manage = canScope ? setScope : undefined;
  const switchMode = (name: string, auto: boolean) => mode.save({ name, auto });

  return (
    <>
      <PageBar title="Skills" actions={local ? <Button icon={<Plus />} isDisabled={!data || !!skills.refreshError} onPress={() => setAdding(true)}>Add</Button> : undefined} />

      {skills.error ? <Problem title="Couldn’t read your skills" action={<Button variant="secondary" onPress={skills.reload}>Try Again</Button>}>{skills.error.message}</Problem> : null}
      {data?.clashes?.map(c => <Problem key={c.name} title={`Two skills are called “${c.name}”`}>Agents reach only one of them ({c.folders.join(", ")}). Rename one, or remove it.</Problem>)}

      {data ? <Sections page="skills" items={[
        { id: "cost", title: "Cost per Session", node: <Cost data={data} /> },
        { id: "library", title: "In Your Library", node: <SharedList skills={data.shared.filter(s => !s.private)} reload={skills.reload} saving={mode.pending} setMode={switchMode} manage={manage} /> },
        data.only_here.length + data.shared.filter(s => s.private).length > 0 && { id: "here", title: "Only on This Machine", node: <HereList data={data} reload={skills.reload} saving={mode.pending || !canScope} setMode={switchMode} manage={manage} local={local} /> },
        { id: "sync", title: "Sync", node: <Group><Row icon={<IconTile icon={RefreshCw} color="blue" />} title="Sync Now" tone="accent" busy={pending === "sync"} onPress={pending ? undefined : () => run("sync", api.syncSkills, skills.reload)} /></Group> },
        data.removed.length > 0 && { id: "removed", title: "Recently Removed", node: <RemovedList skills={data.removed} reload={skills.reload} /> },
        local && { id: "history", title: "Revision History", node: <DocumentHistory onRestored={skills.reload} /> },
      ]} /> : skills.loading ? <><GroupSkeleton rows={1} /><GroupSkeleton rows={6} title="In Your Library" /></> : null}

      {local ? <AddSkills canScope={canScope} open={adding && !!data} onClose={() => setAdding(false)} onAdded={skills.reload} /> : null}
      {scope && canScope ? <ScopeDialog skill={scope} close={() => setScope(null)} reload={skills.reload} /> : null}
    </>
  );
}

function Cost({ data }: { data: Skills }) {
  const auto = data.shared.filter(s => s.mode === "auto").length;
  const part = data.token_estimate / TOKEN_BUDGET;
  return (
    <Group footer={`${auto} run on their own. Switched off, a skill runs only when you call it.`}>
      <div className="grid gap-2.5 px-4 py-4 text-[17px] tracking-[-0.02em] lg:px-3.5 lg:text-[13.5px]">
        <div className="flex items-baseline justify-between gap-3"><span>Cost per session</span><span className="text-muted tabular-nums">{data.token_estimate.toLocaleString()} tokens</span></div>
        <ProgressLine label="Tokens per session" value={part} tone={part > 0.9 ? "danger" : "accent"} />
      </div>
    </Group>
  );
}

function SharedList({ skills, reload, saving, setMode, manage }: {
  skills: SharedSkill[]; reload: () => Promise<void>; saving: boolean; setMode: (name: string, auto: boolean) => void; manage?: (skill: SkillScope) => void;
}) {
  const { pending, run } = useAction();
  const { ask, dialog } = useConfirm();
  const remove = (name: string) => ask({
    title: `Remove ${name} from every machine?`, body: "It moves to Recently Removed, where you can bring it back.", confirm: "Remove",
    run: () => run("remove", () => api.removeSkills([name]), reload),
  });
  return (
    <Group title="In Your Library">
      {skills.map(s => (
        <Row key={s.name} title={s.name}
          icon={<BrandTile brand={s.source === "yours" ? undefined : "github"} icon={s.source === "yours" ? HardDrive : FolderGit2} color={s.source === "yours" ? "indigo" : "purple"} />}
          subtitle={<>{s.installed ? null : <span className="text-warning">Not here · </span>}{s.source === "yours" ? "Your own" : s.source}</>}
          accessory={<span className="flex items-center gap-2">
            <Toggle label={`${s.name} runs on its own`} isSelected={s.mode === "auto"} isDisabled={saving || !!pending} onChange={auto => setMode(s.name, auto)} />
            <ActionMenu label={`More for ${s.name}`} actions={[
              manage && { id: "sharing", label: "Sharing…", icon: <Share2 />, onSelect: () => manage({ name: s.name, kind: "shared" }) },
              { id: "remove", label: "Remove…", icon: <Trash2 />, destructive: true, onSelect: () => remove(s.name) },
            ]} />
          </span>} />
      ))}
      {skills.length ? null : <Row icon={<IconTile icon={Sparkles} color="gray" />} title={<span className="text-muted">No skills yet. Add some from GitHub.</span>} />}
      {dialog}
    </Group>
  );
}

/** Skills only this machine has: private copies, and ones an agent brought. */
function HereList({ data, reload, saving, setMode, manage, local }: {
  data: Skills; reload: () => Promise<void>; saving: boolean; setMode: (name: string, auto: boolean) => void; manage?: (s: SkillScope) => void; local: boolean;
}) {
  const { pending, run } = useAction();
  const own = data.shared.filter(s => s.private);
  if (!own.length && !data.only_here.length) return null;
  const sharing = (skill: SkillScope) => manage ? <ActionMenu label={`More for ${skill.name}`} actions={[{ id: "sharing", label: "Sharing…", icon: <Share2 />, onSelect: () => manage(skill) }]} /> : null;
  return (
    <Group title="Only on This Machine">
      {own.map(s => (
        <Row key={s.name} icon={<IconTile icon={HardDrive} color="indigo" />} title={s.name} subtitle={s.path ?? "Your private copy"}
          accessory={<span className="flex items-center gap-2">
            <Toggle label={`${s.name} runs on its own`} isSelected={s.mode === "auto"} isDisabled={saving} onChange={auto => setMode(s.name, auto)} />
            {sharing({ name: s.name, kind: "private", fleet: s.shared_available, path: s.path })}
          </span>} />
      ))}
      {data.only_here.map(s => (
        <Row key={s.name} icon={<IconTile icon={HardDrive} color="orange" />} title={s.name} subtitle={s.agent_own ? `${s.agents.map(capitalize).join(", ")}’s own${s.path ? ` · ${s.path}` : ""}` : "Installed here"}
          accessory={sharing({ name: s.name, kind: "unmanaged", path: s.path })
            ?? (local ? <Button variant="secondary" isPending={pending === s.name} onPress={() => run(s.name, () => api.adoptSkills([s.name]), reload)}>Keep Everywhere</Button> : undefined)} />
      ))}
    </Group>
  );
}

function RemovedList({ skills, reload }: { skills: RemovedSkill[]; reload: () => Promise<void> }) {
  const { pending, run } = useAction();
  if (!skills.length) return null;
  return (
    <Group title="Recently Removed">
      {skills.map(s => (
        <Row key={s.name} icon={<IconTile icon={ArchiveRestore} color="gray" />} title={s.was} subtitle={`Removed ${relative(s.removed)}`}
          accessory={<Button variant="secondary" isPending={pending === s.name} onPress={() => run(s.name, () => api.restoreSkill(s.name), reload)}>Restore</Button>} />
      ))}
    </Group>
  );
}

function AddSkills({ open, onClose, onAdded, canScope }: { open: boolean; onClose: () => void; onAdded: () => Promise<void>; canScope: boolean }) {
  const [place, setPlace] = useState<"here" | "shared">("here");
  const [repo, setRepo] = useState("");
  const [names, setNames] = useState("");
  const [auto, setAuto] = useState(true);
  const { pending, run } = useAction();
  const list = names.split(/[\s,]+/).filter(Boolean);
  const valid = /^[\w.-]+\/[\w.-]+$/.test(repo.trim()) && list.length > 0;
  const add = async () => {
    if (!valid || !await run("add", () => api.addSkills(repo.trim(), list, !auto, canScope && place === "here"), onAdded)) return;
    setRepo(""); setNames("");
    onClose();
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void add(); };
  return (
    <Sheet open={open} busy={pending === "add"} onClose={onClose} title="Add Skills from GitHub" actions={<Button size="lg" className="w-full" isDisabled={!valid} isPending={pending === "add"} onPress={add}>Add</Button>}>
      <form onSubmit={submit} className="grid gap-4 pt-1 pb-2 text-[14px]">
        <label>Repository<input className="field mt-1 w-full" value={repo} onChange={e => setRepo(e.target.value)} placeholder="anthropics/skills" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
        <label>Skills<input className="field mt-1 w-full" value={names} onChange={e => setNames(e.target.value)} placeholder="frontend-design, pdf" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><small className="mt-1 block opacity-60">Folder names in that repository</small></label>
        {canScope ? <Segmented label="Add them to" value={place} onChange={setPlace} options={[{ id: "here", label: "This Machine" }, { id: "shared", label: "Every Machine" }]} /> : null}
        <div className="flex items-center justify-between gap-3"><span>Run on their own</span><Toggle label="Run on their own" isSelected={auto} onChange={setAuto} /></div>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function ScopeDialog({ skill, close, reload }: { skill: SkillScope; close: () => void; reload: () => Promise<void> }) {
  const [action, setAction] = useState<SkillSharingAction | "adopt" | null>(null);
  const { pending, run } = useAction();
  const actions: (SkillSharingAction | "adopt")[] = skill.kind === "shared" ? ["private"] : skill.kind === "unmanaged"
    ? ["private", "adopt"] : skill.fleet ? ["publish", "resume"] : ["publish"];
  const apply = async () => {
    if (!action) return;
    const mutate = action === "adopt" ? () => api.adoptSkills([skill.name]) : () => api.setSkillSharing(skill.name, action);
    if (await run(action, mutate, reload)) close();
  };
  return (
    <Sheet open busy={!!pending} onClose={close} title={skill.name} actions={action ? <Button size="lg" className="w-full" isPending={!!pending} onPress={() => void apply()}>{scopeLabels[action]}</Button> : undefined}>
      <div className="grid min-w-0 gap-3 pb-1 text-[14px]">
        {action ? <p>{scopeDetails[action]}</p> : <>
          <p>{skill.kind === "shared" ? "This machine follows the shared skill." : skill.kind === "private" ? "Edits stay on this machine." : "Installed only on this machine."}</p>
          {skill.path ? <code className="block text-xs [overflow-wrap:anywhere]">{skill.path}</code> : null}
          <div className="flex flex-wrap gap-2">{actions.map(a => <Button key={a} size="sm" variant="secondary" onPress={() => setAction(a)}>{scopeLabels[a]}</Button>)}</div>
        </>}
      </div>
    </Sheet>
  );
}
