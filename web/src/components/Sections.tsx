import { ChevronDown, ChevronUp, Eye, EyeOff } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { arranged, readArrangement, shift, toggle, untouched, type Arrangement } from "../lib/sections";
import { Button } from "./Button";
import { Sheet } from "./Sheet";
import { Group, Row } from "./ui";

/** `urgent` shows it even when it was put away: something in it needs you. */
export interface PageSection { id: string; title: string; node: ReactNode; urgent?: boolean }

/** A page's parts in the order you like, without the ones you don't need. Its Edit button is at the end, as in Today View. */
export function Sections({ page, items }: { page: string; items: (PageSection | null | false | undefined)[] }) {
  const key = `sections:${page}`;
  const [now, setNow] = useState<Arrangement>(() => { try { return readArrangement(JSON.parse(localStorage.getItem(key) ?? "null")); } catch { return untouched; } });
  const [editing, setEditing] = useState(false);
  const save = (next: Arrangement) => {
    setNow(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Kept while this page is open. */ }
  };
  const all = items.filter((i): i is PageSection => !!i);
  const ids = all.map(i => i.id);
  const order = arranged(ids, now).map(id => all.find(i => i.id === id)!);
  return <>
    {order.map(s => now.hidden.includes(s.id) && !s.urgent ? null : <Fragment key={s.id}>{s.node}</Fragment>)}
    <div className="mt-2 mb-4 flex justify-center"><Button variant="secondary" onPress={() => setEditing(true)}>Edit</Button></div>
    <Sheet open={editing} onClose={() => setEditing(false)} title="Edit Page">
      <Group>
        {order.map((s, i) => (
          <Row key={s.id} title={now.hidden.includes(s.id) ? <span className="text-muted">{s.title}</span> : s.title} accessory={<span className="-mr-2 flex items-center">
            <button type="button" className="round-icon" aria-label={`Move ${s.title} up`} disabled={i === 0} onClick={() => save(shift(ids, now, s.id, -1))}><ChevronUp /></button>
            <button type="button" className="round-icon" aria-label={`Move ${s.title} down`} disabled={i === order.length - 1} onClick={() => save(shift(ids, now, s.id, 1))}><ChevronDown /></button>
            <button type="button" className="round-icon" aria-label={`Show ${s.title}`} aria-pressed={!now.hidden.includes(s.id)} onClick={() => save(toggle(now, s.id, now.hidden.includes(s.id)))}>{now.hidden.includes(s.id) ? <EyeOff className="text-muted" /> : <Eye className="text-accent" />}</button>
          </span>} />
        ))}
      </Group>
    </Sheet>
  </>;
}
