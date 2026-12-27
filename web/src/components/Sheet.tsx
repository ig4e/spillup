import type { ReactNode } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";

/** Something to read or fill in over the page, closed from its foot. */
export function Sheet({ open, onClose, title, children, actions, wide, busy }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; actions?: ReactNode; wide?: boolean;
  /** A change is running, so it stays open until it answers. */
  busy?: boolean;
}) {
  return (
    <GlassDialog open={open} onOpenChange={next => { if (!next && !busy) onClose(); }}>
      <GlassDialogContent className={wide ? "w-[min(44rem,calc(100%-1.5rem))]" : "w-[min(27rem,calc(100%-1.5rem))]"}>
        <GlassDialogTitle>{title}</GlassDialogTitle>
        <div className="max-h-[min(60dvh,40rem)] min-w-0 overflow-y-auto overscroll-contain px-1">{open ? children : null}</div>
        <GlassDialogFooter><GlassDialogClose disabled={busy}>{actions ? "Cancel" : "Done"}</GlassDialogClose>{actions}</GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
