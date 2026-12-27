import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject } from "react";

/**
 * Where the controls stand, so they never lie on the remote screen: in the window's own bar, under the picture on a
 * phone, beside it on a phone held sideways, or, on a full screen, out of sight past its top edge.
 */
export type ControlsPlace = "window" | "below" | "beside" | "edge";

function useMedia(query: string) {
  return useSyncExternalStore(changed => { const m = matchMedia(query); m.addEventListener("change", changed); return () => m.removeEventListener("change", changed); }, () => matchMedia(query).matches);
}

export function useRemoteWindow(root: RefObject<HTMLElement | null>) {
  const [filled, setFilled] = useState(false);
  const native = useSyncExternalStore(changed => { document.addEventListener("fullscreenchange", changed); return () => document.removeEventListener("fullscreenchange", changed); }, () => !!root.current && document.fullscreenElement === root.current);
  const touch = useMedia("(pointer: coarse)");
  const sideways = useMedia("(orientation: landscape)");
  const full = filled || native;
  const place: ControlsPlace = touch ? (sideways ? "beside" : "below") : full ? "edge" : "window";
  const toggle = async () => {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    if (filled) { setFilled(false); return; }
    try { await root.current!.requestFullscreen(); } catch { setFilled(true); }
  };
  return { place, touch, full, covers: filled || touch, toggle, leave: useCallback(() => setFilled(false), []) };
}

const DWELL = 300, LINGER = 700, HELLO = 2600, REACH = 96;

/** A full screen's controls: shown at first, then only while the pointer rests at the top edge or is near them. */
export function useEdgeReveal(on: boolean, bar: RefObject<HTMLElement | null>) {
  const [shown, setShown] = useState(true);
  const timer = useRef<{ id: ReturnType<typeof setTimeout>; to: boolean } | null>(null);
  const settle = useCallback((to: boolean, after: number) => {
    if (timer.current?.to === to) return;
    if (timer.current) clearTimeout(timer.current.id);
    timer.current = { to, id: setTimeout(() => {
      timer.current = null;
      // A menu that is open is being used, wherever the pointer went.
      if (to || !bar.current?.querySelector('[aria-expanded="true"]')) setShown(to);
    }, after) };
  }, [bar]);
  const stay = useCallback(() => { if (timer.current) clearTimeout(timer.current.id); timer.current = null; }, []);
  useEffect(() => { if (!on) return; setShown(true); settle(false, HELLO); return stay; }, [on, settle, stay]);
  const onPointerMove = (e: PointerEvent) => {
    if (!on || e.pointerType === "touch") return;
    const y = e.clientY;
    if (shown) { if (y > REACH) settle(false, LINGER); else stay(); }
    else if (y <= 2 && !e.buttons) settle(true, DWELL);
    else stay();
  };
  return { shown: !on || shown, onPointerMove };
}
