import { useRef, useState, type ReactNode } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirm: string;
  status?: "accent" | "warning" | "danger";
  run: () => Promise<unknown>;
}

/** One question for every change that can't be taken back; it stays open, busy, until the change answers. */
export function useConfirm() {
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const running = useRef(false);
  const ask = (next: ConfirmRequest) => { setRequest(next); setOpen(true); };
  const dialog = (
    <GlassDialog alert open={open} onOpenChange={next => { if (!running.current) setOpen(next); }}>
      <GlassDialogContent className="w-[min(24rem,calc(100%-2rem))]">
        <GlassDialogTitle>{request?.title}</GlassDialogTitle>
        <GlassDialogDescription>{request?.body}</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose>Cancel</GlassDialogClose>
          <GlassDialogClose variant="solid" action={async () => {
            running.current = true;
            try { await request?.run(); } finally { running.current = false; }
          }}>{request?.confirm}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
  return { ask, dialog };
}
