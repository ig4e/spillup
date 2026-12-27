import { Activity, Check, House, Settings2, ShieldCheck, Sparkles } from "lucide-react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { setLook, useLook, type Look } from "../lib/look";
import { Group, IconTile, Row } from "./ui";

const themes: { id: Look["theme"]; name: string }[] = [{ id: "system", name: "Auto" }, { id: "light", name: "Light" }, { id: "dark", name: "Dark" }];
const icons: { id: Look["icons"]; name: string }[] = [{ id: "default", name: "Default" }, { id: "dark", name: "Dark" }, { id: "clear", name: "Clear" }, { id: "tinted", name: "Tinted" }];
const accents: { id: Look["accent"]; name: string; color: string }[] = [
  { id: "blue", name: "Blue", color: "#0a84ff" }, { id: "purple", name: "Purple", color: "#af52de" }, { id: "pink", name: "Pink", color: "#ff2d55" }, { id: "red", name: "Red", color: "#ff3b30" },
  { id: "orange", name: "Orange", color: "#ff9500" }, { id: "green", name: "Green", color: "#28a745" }, { id: "graphite", name: "Graphite", color: "#8e8e93" },
];
const glasses: { id: Look["glass"]; name: string }[] = [{ id: "clear", name: "Clear" }, { id: "regular", name: "Regular" }, { id: "frosted", name: "Frosted" }];

/** How spillup looks on this device, as macOS's Appearance settings offer it: pictures to choose from, not names. */
export function Appearance() {
  const look = useLook();
  return <>
    <Group title="Appearance">
      <Pictures label="Appearance" options={themes} value={look.theme} onChange={theme => setLook({ theme })} draw={id => <WindowPicture theme={id} />} />
    </Group>
    <Group title="Icons">
      <Pictures label="Icon style" options={icons} value={look.icons} onChange={style => setLook({ icons: style })} draw={id => (
        <span className={`icon-picture ${id === "default" ? "" : "icon-picture--styled"}`} data-icons={id}>
          <IconTile icon={House} color="blue" size="sm" /><IconTile icon={Sparkles} color="purple" size="sm" /><IconTile icon={Activity} color="teal" size="sm" /><IconTile icon={ShieldCheck} color="green" size="sm" />
        </span>
      )} />
    </Group>
    <Group title="Color and Glass">
      <Row title="Color" accessory={
        <span role="radiogroup" aria-label="Accent color" className="swatches" onKeyDown={arrowKeys}>
          {accents.map(a => <button key={a.id} type="button" role="radio" aria-checked={look.accent === a.id} tabIndex={look.accent === a.id ? 0 : -1} aria-label={a.name} title={a.name} style={{ background: a.color }} onClick={() => setLook({ accent: a.id })}>{look.accent === a.id ? <Check strokeWidth={3.2} aria-hidden /> : null}</button>)}
        </span>} />
      <Pictures label="Glass" options={glasses} value={look.glass} onChange={glass => setLook({ glass })} draw={id => <span className="glass-picture" data-look={id}><i /><b><Settings2 aria-hidden /></b></span>} />
    </Group>
  </>;
}

function arrowKeys(e: KeyboardEvent<HTMLElement>) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!by) return;
  e.preventDefault();
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]")];
  const next = all[(all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length];
  next.click();
  next.focus();
}

function Pictures<T extends string>({ label, options, value, onChange, draw }: { label: string; options: { id: T; name: string }[]; value: T; onChange: (v: T) => void; draw: (id: T) => ReactNode }) {
  return (
    <div role="radiogroup" aria-label={label} className="pictures" style={{ "--count": options.length } as CSSProperties} onKeyDown={arrowKeys}>
      {options.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} tabIndex={value === o.id ? 0 : -1} onClick={() => onChange(o.id)}>
          <span className="picture">{draw(o.id)}</span><span>{o.name}</span>
        </button>
      ))}
    </div>
  );
}

/** A small window, light, dark, or half of each. */
function WindowPicture({ theme }: { theme: Look["theme"] }) {
  const half = (dark: boolean) => <span className="mini-window" data-dark={dark || undefined}><i /><span><b /><b /><b /></span></span>;
  return theme === "system" ? <>{half(false)}<span className="mini-half">{half(true)}</span></> : half(theme === "dark");
}
