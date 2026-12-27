import type { CSSProperties, ReactNode } from "react";

const RADIUS = 44, LENGTH = 2 * Math.PI * RADIUS;

/** A gauge like the ones in Apple's Batteries widget: how full something is, around what it is. */
export function Ring({ value, label, size = 56, color, children }: { value?: number; label: string; size?: number; color?: string; children?: ReactNode }) {
  const part = Math.max(0, Math.min(1, value ?? 0));
  return (
    <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} className="dial" style={{ width: size, "--ring": color } as CSSProperties}>
      <svg viewBox="0 0 100 100" className="dial-arc" aria-hidden>
        <circle className="dial-track" cx="50" cy="50" r={RADIUS} strokeWidth="11" />
        <circle className="dial-value" cx="50" cy="50" r={RADIUS} strokeWidth="11" strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - part)} opacity={part ? 1 : 0} />
      </svg>
      {children}
    </span>
  );
}

/** A ring over its number and its name. */
export function Gauge({ value, name, text, icon, color, size }: { value?: number; name: string; text?: string; icon: ReactNode; color?: string; size?: number }) {
  return (
    <span className="gauge">
      <Ring value={value} label={name} color={color} size={size}>{icon}</Ring>
      <b>{text ?? (value === undefined ? "—" : `${Math.round(value * 100)}%`)}</b>
      <small>{name}</small>
    </span>
  );
}

/** Green while there is room, orange when it gets tight, red when it's nearly gone. */
export const levelColor = (used: number) => used >= 0.9 ? "var(--danger)" : used >= 0.75 ? "var(--warning)" : "var(--success)";
