import { useSyncExternalStore } from "react";

/** How the dashboard looks in this browser. public/appearance.js applies it before the first paint. */
export interface Look {
  theme: "system" | "light" | "dark";
  icons: "default" | "dark" | "clear" | "tinted";
  accent: "blue" | "purple" | "pink" | "red" | "orange" | "green" | "graphite";
  glass: "clear" | "regular" | "frosted";
}

const root = document.documentElement;
let look = read();

function read(): Look {
  const { appearance, icons, accent, glass } = root.dataset;
  return { theme: appearance ?? "system", icons: icons ?? "default", accent: accent ?? "blue", glass: glass ?? "regular" } as Look;
}

function subscribe(listener: () => void) {
  const changed = () => { look = read(); listener(); };
  window.addEventListener("spillup:appearance", changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener("spillup:appearance", changed);
    window.removeEventListener("storage", changed);
  };
}

export function setLook(change: Partial<Look>) {
  for (const [key, value] of Object.entries(change)) {
    try { localStorage.setItem(key, value); } catch { /* Kept for this tab. */ }
  }
  window.dispatchEvent(new CustomEvent("spillup:appearance", { detail: change }));
}

export const useLook = () => useSyncExternalStore(subscribe, () => look);
