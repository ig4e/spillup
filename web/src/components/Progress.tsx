import { Spinner } from "@heroui/react";
import type { ReactNode } from "react";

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
  return (
    <div role="status" className="group-row relative flex min-h-11 items-center gap-3 px-4 py-2 text-[14px] text-muted">
      {icon ?? <Spinner size="sm" color="current" className="shrink-0" />}
      <span className="min-w-0 flex-1">{children}</span>
    </div>
  );
}

export function LoadingPane({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 py-14 text-center text-[14px] text-muted">
      <Spinner color="current" />
      <span>{children}</span>
    </div>
  );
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
