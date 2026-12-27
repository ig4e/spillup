import { api } from "../lib/api";
import { useQuery } from "../lib/hooks";
import type { Stats } from "../lib/types";

const LOW = 20;

/** The battery as an iPhone's status bar draws it: how full, and a bolt while it charges. */
export function Battery({ battery }: { battery: NonNullable<Stats["battery"]> }) {
  const percent = Math.round(battery.percent);
  const color = battery.charging ? "var(--success)" : percent <= LOW ? "var(--danger)" : "currentColor";
  return (
    <span className="battery" role="img" aria-label={`Battery ${percent}%${battery.charging ? ", charging" : ""}`}>
      <svg viewBox="0 0 27 13" aria-hidden>
        <rect x="0.5" y="0.5" width="23" height="12" rx="3.8" fill="none" stroke="currentColor" opacity="0.4" />
        <path d="M25 4.4v4.2c.9-.35 1.5-1.2 1.5-2.1s-.6-1.75-1.5-2.1Z" fill="currentColor" opacity="0.45" />
        <rect x="2" y="2" width={Math.max(1.5, percent / 100 * 20)} height="9" rx="2.4" fill={color} />
        {battery.charging ? <path d="M13.2.9 8.3 7h3.3l-1 5.2L15.7 6h-3.4z" fill="var(--foreground)" stroke="var(--surface)" strokeWidth="1.1" paintOrder="stroke" strokeLinejoin="round" /> : null}
      </svg>
      {percent}%
    </span>
  );
}

/** The battery of one of your machines; nothing for one that runs from the wall alone. */
export function BatteryOf({ target }: { target: string | null }) {
  const { data } = useQuery(api.statsOf(target), 20_000);
  return data?.battery ? <Battery battery={data.battery} /> : null;
}
