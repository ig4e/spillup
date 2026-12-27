import { flushSync } from "react-dom";
import { findView, loadPage } from "./nav";

type Way = "forward" | "back";

const still = window.matchMedia("(prefers-reduced-motion: reduce)");
const PATIENCE = 180;

let last: ViewTransition | undefined;

/** On a phone, a page opened from a list pushes in from the side. */
function wayBetween(from: string, to: string, way: Way) {
  const a = findView(from), b = findView(to);
  const deeper = way === "back" ? a : b;
  const root = way === "back" ? from : to;
  return deeper.hub.tab && deeper.hub.views[0].path === root || root === "/more" ? undefined : way;
}

/** Shows another page as one motion. Its code comes first, so what slides in is the page and not a stand-in. */
export async function turnPage(from: string, to: string, way: Way, change: () => void) {
  await Promise.race([loadPage(to), new Promise(resolve => setTimeout(resolve, PATIENCE))]);
  // Tabs of one place swap their content under a bar that stays (see Swap).
  const beside = from !== "/more" && to !== "/more" && findView(from).hub === findView(to).hub;
  if (beside || !document.startViewTransition || still.matches || document.visibilityState !== "visible") return change();
  const root = document.documentElement;
  const go = wayBetween(from, to, way);
  if (go) root.dataset.go = go; else delete root.dataset.go;
  root.dataset.turning = "";
  const turn = document.startViewTransition(() => flushSync(change));
  last = turn;
  // A second press while a page turns skips to the end, which isn't a failure.
  turn.ready.catch(() => {});
  await turn.finished.catch(() => {});
  if (last === turn) delete root.dataset.turning;
}
