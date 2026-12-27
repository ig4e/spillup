import { StrictMode, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { glassTakes, onGlass, readyGlass } from "./lib/glass-ready";
import { dashboardClient } from "./lib/query-cache";
import { keep, restore } from "./lib/saved";
import App from "./App";
import "./index.css";

try {
  restore(dashboardClient, window.localStorage);
  keep(dashboardClient, window.localStorage);
} catch { /* Without storage, pages wait for the machine. */ }

/** Glass that comes in later is asked for when a control is first drawn, so all of them are drawn anew. */
const Window = () => <App key={useSyncExternalStore(onGlass, glassTakes)} />;

const bar = document.getElementById("boot-bar");
readyGlass(part => { if (bar) bar.style.transform = `scaleX(${part})`; }).catch(() => {}).then(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={dashboardClient}><Window /></QueryClientProvider>
  </StrictMode>,
));
