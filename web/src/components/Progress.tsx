import type { CSSProperties, ReactNode } from "react";

const SPOKES = 8;

/** Apple's activity indicator. */
export function Spinner({ size = 18, className = "" }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={`spinner ${className}`} style={{ fontSize: size }}>
      {Array.from({ length: SPOKES }, (_, i) => <i key={i} style={{ rotate: `${i / SPOKES}turn`, animationDelay: `${(i / SPOKES - 1) * 0.9}s` } as CSSProperties} />)}
    </span>
  );
}

/** A line that fills as work advances, or sweeps while its length isn't known. */
export function ProgressLine({ value, label, tone = "accent" }: { value?: number; label: string; tone?: "accent" | "success" | "danger" }) {
  const known = value !== undefined && Number.isFinite(value);
  const percent = known ? Math.max(0, Math.min(100, Math.round(value * 100))) : undefined;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      className={`progress-line progress-line--${tone} ${known ? "" : "progress-line--open"}`}>
      <span style={known ? { transform: `scaleX(${percent! / 100})` } : undefined} />
    </div>
  );
}

/** Something on its way: never a bare "Loading". */
export function LoadingRow({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return <div role="status" className="group-row waiting">{icon ?? <Spinner />}<span className="min-w-0 flex-1">{children}</span></div>;
}

export function LoadingPane({ children }: { children: ReactNode }) {
  return <div role="status" className="pane"><Spinner size={26} /><span>{children}</span></div>;
}

export interface Step { id: string; label: string }

/** Where a job with known stages stands: what is done, what runs, what comes. */
export function Steps({ steps, current, failed }: { steps: Step[]; current: number; failed?: boolean }) {
  return (
    <ol className="flex flex-col gap-2.5">
      {steps.map((s, i) => {
        const state = i < current ? "done" : i > current ? "next" : failed ? "failed" : "now";
        return (
          <li key={s.id} aria-current={state === "now" ? "step" : undefined} className={`flex items-center gap-2.5 text-[13px] ${state === "next" ? "opacity-45" : ""}`}>
            <span className={`step-mark step-mark--${state}`} aria-hidden />
            {s.label}
          </li>
        );
      })}
    </ol>
  );
}
