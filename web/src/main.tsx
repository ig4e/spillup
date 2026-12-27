import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { readyGlass } from "./lib/glass-ready";
import { dashboardClient } from "./lib/query-cache";
import { keep, restore } from "./lib/saved";
import App from "./App";
import "./index.css";

try {
  restore(dashboardClient, window.localStorage);
  keep(dashboardClient, window.localStorage);
} catch { /* Without storage, pages wait for the machine. */ }

const bar = document.getElementById("boot-bar");
readyGlass(part => { if (bar) bar.style.transform = `scaleX(${part})`; }).catch(() => {}).then(() => createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={dashboardClient}><App /></QueryClientProvider>
  </StrictMode>,
));
