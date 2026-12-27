type Glass = typeof import("@/components/liquid-glass/glass-toast");

// The toaster's glass takes a slow graphics driver over a second to prepare, so it comes with the first message
// instead of with every page.
let glass: Promise<Glass> | undefined;
let wanted = false;
const listeners = new Set<() => void>();
let next = 1;

function show(say: (toast: Glass["toast"], id: string) => void): string {
  const id = `spillup-${next++}`;
  glass ??= import("@/components/liquid-glass/glass-toast");
  glass.then(({ toast }) => {
    say(toast, id);
    if (!wanted) { wanted = true; listeners.forEach(l => l()); }
  }, () => { glass = undefined; });
  return id;
}

/** Whether anything has been said yet, and so whether the page needs a toaster. */
export const toaster = {
  wanted: () => wanted,
  subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
};

/** The dashboard's messages, on glass. */
export const toast = {
  success: (message: string) => show((t, id) => t.success(message, { id })),
  danger: (message: string) => show((t, id) => t.error(message, { id, duration: 8000 })),
  loading: (message: string) => show((t, id) => t.loading(message, { id, duration: Infinity })),
  close: (id: string) => { void glass?.then(({ toast }) => toast.dismiss(id)); },
};
