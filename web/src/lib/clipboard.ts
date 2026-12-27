/** Copies text also where the browser has no clipboard API: spillup on a phone is plain HTTP over Tailscale. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* Refused without a recent tap: the older way may still work. */ }
  return copyWithSelection(text);
}

function copyWithSelection(text: string) {
  const focused = document.activeElement as HTMLElement | null;
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.setAttribute("aria-hidden", "true");
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  // Inside an open dialog, focus outside it would be taken back before the copy.
  (focused?.closest('[role="dialog"],[role="alertdialog"]') ?? document.body).append(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let copied = false;
  try { copied = document.execCommand("copy"); } catch { /* Reported by the return value. */ }
  area.remove();
  focused?.focus?.({ preventScroll: true });
  return copied;
}

/** The device's clipboard, or null where the browser won't show it. */
export async function readLocalText(): Promise<string | null> {
  try { return (await navigator.clipboard?.readText?.()) ?? null; } catch { return null; }
}
