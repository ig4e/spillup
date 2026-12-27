import { ChevronRight, Download, File, FileUp, Folder, FolderOpen } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../components/Button";
import { ChoiceMenu } from "../components/Menu";
import { LoadingRow } from "../components/Progress";
import { bytes } from "../components/Resources";
import { UploadList } from "../components/Uploads";
import { Group, GroupSkeleton, IconTile, LargeTitle, Row } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { targetOf, useOnlineMachines } from "../lib/fleet";
import { relative } from "../lib/format";
import { navigate, useParam, useQuery } from "../lib/hooks";
import { toast } from "../lib/toast";
import { useUploads } from "../lib/uploads";
import type { FileEntry, Machine } from "../lib/types";

const INBOX = "Downloads";

/** The home folder of any of your machines: take files from it, or drop some in. */
export function FilesPage() {
  const fleet = useOnlineMachines();
  const wanted = useParam("on");
  const [name, setName] = useState("");
  const machine = fleet.machines.find(m => m.name === (name || wanted)) ?? fleet.machines.find(m => !m.is_self) ?? fleet.machines[0];
  useEffect(() => { if (wanted) { setName(wanted); navigate("/files"); } }, [wanted]);
  return (
    <>
      <LargeTitle title="Files" actions={machine && fleet.machines.length > 1 ? (
        <ChoiceMenu label="Machine" value={machine.name} onChange={setName} options={fleet.machines.map(m => ({ id: m.name, label: m.name }))} />
      ) : undefined} />
      {machine ? <Browser key={machine.name} machine={machine} /> : fleet.loading ? <GroupSkeleton rows={6} /> : <Group><Row title="No machine is on right now" /></Group>}
    </>
  );
}

function Browser({ machine }: { machine: Machine }) {
  const target = targetOf(machine);
  const [folder, setFolder] = useState(INBOX);
  const [allowed, setAllowed] = useState(false);
  const [refused, setRefused] = useState("");
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const ask = useCallback(() => {
    setRefused("");
    api.askAccess(target, "files").then(() => setAllowed(true), (e: Error) => {
      // A machine from before Files has nothing to ask.
      setRefused(e instanceof ApiError && e.status === 404 ? `Update spillup on ${machine.name} to use its files.` : e.message);
    });
  }, [target, machine.name]);
  useEffect(ask, [ask]);
  if (refused) return <Group><Row icon={<IconTile icon={Folder} color="gray" />} title={`${machine.name}’s files are closed`} subtitle={refused} accessory={<Button variant="secondary" onPress={ask}>Ask Again</Button>} /></Group>;
  if (!allowed) return <Group><LoadingRow>Opening {machine.name}…</LoadingRow></Group>;
  return <Opened machine={machine} target={target} folder={folder} setFolder={setFolder} over={over} setOver={setOver} picker={picker} />;
}

function Opened({ machine, target, folder, setFolder, over, setOver, picker }: {
  machine: Machine; target: string | null; folder: string; setFolder: (f: string) => void; over: boolean; setOver: (o: boolean) => void; picker: React.RefObject<HTMLInputElement | null>;
}) {
  const list = useQuery(api.filesOf(target, folder), 20_000);
  const uploads = useUploads(target, folder, () => void list.reload());
  const parts = folder ? folder.split("/") : [];
  const get = (e: FileEntry) => {
    const a = document.createElement("a");
    a.href = api.downloadURL(target, [folder, e.name].filter(Boolean).join("/"));
    a.download = e.name;
    a.click();
    toast.success(`Getting ${e.name} from ${machine.name}…`);
  };
  return (
    <div onDragOver={e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={e => { e.preventDefault(); setOver(false); uploads.add([...e.dataTransfer.files]); }}
      className={`rounded-[26px] transition-shadow ${over ? "shadow-[0_0_0_3px_var(--accent)]" : ""}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <nav aria-label="Folder" className="flex min-w-0 items-center gap-0.5 overflow-x-auto text-[14px]">
          {["Home", ...parts].map((part, i) => {
            const last = i === parts.length;
            return <span key={i} className="flex shrink-0 items-center gap-0.5">{i ? <ChevronRight className="size-3.5 text-muted" aria-hidden /> : null}
              {last ? <span aria-current="location" className="px-1.5 font-semibold">{part}</span> : <button type="button" className="rounded-full px-1.5 py-1 text-accent outline-none focus-visible:ring-2 focus-visible:ring-accent/60" onClick={() => setFolder(parts.slice(0, i).join("/"))}>{part}</button>}</span>;
          })}
        </nav>
        <Button size="md" icon={<FileUp />} onPress={() => picker.current?.click()}>Send Files</Button>
        <input ref={picker} type="file" multiple hidden onChange={e => { uploads.add([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>
      {uploads.items.length ? <Group title={`Sending to ${machine.name}`}><div className="px-4 py-3"><UploadList uploads={uploads} /></div></Group> : null}
      {list.error ? <Group><Row title="This folder didn’t open" subtitle={list.error.message} accessory={<Button variant="secondary" onPress={() => setFolder("")}>Go Home</Button>} /></Group>
        : !list.data ? <GroupSkeleton rows={6} />
        : <Group footer={list.data.more ? `${list.data.more} more aren’t shown.` : "Drop files anywhere here to send them. Hidden files and app data stay on the machine."}>
          {list.data.entries.length ? list.data.entries.map(e => e.folder
            ? <Row key={e.name} icon={<IconTile icon={e.name === INBOX ? FolderOpen : Folder} color="blue" />} title={e.name} onPress={() => setFolder([folder, e.name].filter(Boolean).join("/"))} accessory={<ChevronRight className="size-4 text-muted/60" />} />
            : <Row key={e.name} icon={<IconTile icon={File} color="gray" />} title={e.name} subtitle={`${bytes(e.size ?? 0)} · ${relative(e.modified)}`} onPress={() => get(e)} accessory={<Download className="size-4 text-accent" aria-label="Download" />} />)
            : <Row title={<span className="text-muted">This folder is empty</span>} />}
        </Group>}
    </div>
  );
}
