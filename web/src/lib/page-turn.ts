import { flushSync } from "react-dom";
import { findView, loadPage } from "./nav";

type Way = "forward" | "back";

const still = window.matchMedia("(prefers-reduced-motion: reduce)");
const PATIENCE = 180;

/** A page opened from a tab or a list pushes in from the side; pages next to each other only cross-fade. */
function wayBetween(from: string, to: string, way: Way) {
  const a = findView(from), b = findView(to);
  if (a.hub === b.hub && from !== "/more" && to !== "/more") return undefined;
  const deeper = way === "back" ? a : b;
  const root = way === "back" ? from : to;
  return deeper.hub.tab && deeper.hub.views[0].path === root || root === "/more" ? undefined : way;
}

/** Shows another page as one motion. Its code comes first, so what slides in is the page and not a stand-in. */
export async function turnPage(from: string, to: string, way: Way, change: () => void) {
  await Promise.race([loadPage(to), new Promise(resolve => setTimeout(resolve, PATIENCE))]);
  if (from === to || !document.startViewTransition || still.matches || document.visibilityState !== "visible") return change();
  const root = document.documentElement;
  const go = wayBetween(from, to, way);
  if (go) root.dataset.go = go; else delete root.dataset.go;
  const turn = document.startViewTransition(() => flushSync(change));
  // A second press while a page turns skips to the end, which isn't a failure.
  turn.ready.catch(() => {});
  await turn.finished.catch(() => {});
}
