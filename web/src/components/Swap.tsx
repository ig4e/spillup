import { useLayoutEffect, useRef, type ReactNode } from "react";

/** What a tab shows. A change of `on` brings the new content in from the side its tab is on; the page around it stays. */
export function Swap({ on, at, className, children }: { on: string; at: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const was = useRef({ on, at });
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { on, at };
    if (before.on === on || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = Math.sign(at - before.at) * 22;
    box.current?.animate([{ opacity: 0, translate: `${from}px 0` }, { opacity: 1, translate: "0 0" }], { duration: 260, easing: "cubic-bezier(0.2, 0.9, 0.25, 1)" });
  }, [on, at]);
  return <div ref={box} className={className}>{children}</div>;
}
