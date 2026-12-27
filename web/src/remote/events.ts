import { keyInput, screenPoint, type DesktopInput } from "./input";
import { TouchPad, type TouchTarget } from "./touch";

export interface Surface extends Omit<TouchTarget, "locate"> {
  /** The element that shows the picture; it carries this device's zoom. */
  screen: () => HTMLElement;
  /** The picture's own size on the host. */
  size: () => [number, number];
  escape: () => void;
  notify: (message: string) => void;
  /** Takes over a paste or a copy, so the text goes through the clipboards instead of being typed. */
  paste: (text: string) => void;
  copied: () => void;
}

export function bindDesktopInput(area: HTMLElement, input: DesktopInput, on: Surface) {
  const handle = (fn: () => void) => { try { fn(); } catch (e) { on.notify((e as Error).message); } };
  const locate = (p: { x: number; y: number }) => screenPoint(on.screen(), { clientX: p.x, clientY: p.y }, ...on.size());
  const inside = (p: { x: number; y: number } | null) => !!p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
  const pad = new TouchPad(input, { ...on, locate: p => { const at = locate(p); return inside(at) ? at : null; } });
  let point: { x: number; y: number } | null = null;
  let frame = 0;
  const flush = () => { frame = 0; if (point) { input.point(point.x, point.y); point = null; } };
  const at = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });

  const down = (e: PointerEvent) => {
    if (e.button < 0) return;
    e.preventDefault();
    if (e.pointerType === "touch") {
      area.setPointerCapture(e.pointerId);
      handle(() => pad.down(e.pointerId, at(e)));
      return;
    }
    const p = locate(at(e));
    if (!inside(p)) return;
    area.focus({ preventScroll: true });
    area.setPointerCapture(e.pointerId);
    point = p;
    handle(() => { flush(); input.button(e.button, true); });
  };
  const move = (e: PointerEvent) => {
    if (e.pointerType === "touch") { handle(() => pad.move(e.pointerId, at(e))); return; }
    const p = locate(at(e));
    if (!p || !area.hasPointerCapture(e.pointerId) && !inside(p)) return;
    point = p;
    if (!frame) frame = requestAnimationFrame(() => handle(flush));
  };
  const up = (e: PointerEvent) => {
    if (e.pointerType === "touch") handle(() => pad.up(e.pointerId, e.type !== "pointerup"));
    else if (e.type === "pointerup") handle(() => { flush(); input.button(e.button, false); });
    else handle(() => input.releaseButtons());
  };
  const key = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    const command = (e.ctrlKey || e.metaKey) && !e.altKey;
    if (command && e.key.toLowerCase() === "v") return; // the paste event follows, with the text
    if (e.key === "Escape") on.escape();
    e.preventDefault();
    const k = keyInput(e);
    handle(() => input.key(k.key, e.type === "keydown", k.modifiers));
    if (command && e.type === "keyup" && /^[cx]$/i.test(e.key)) on.copied();
  };
  const paste = (e: ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (text) on.paste(text);
  };
  const scroll = (e: WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 480 : 1;
    handle(() => { input.scroll(e.deltaY * factor, false); input.scroll(e.deltaX * factor, true); });
  };
  const release = () => {
    point = null;
    handle(() => { pad.reset(); input.release(); input.gamepads([]); });
  };
  let gamepadFrame = 0;
  function pollPads() {
    if (document.activeElement === area && !document.hidden) {
      try { input.gamepads(navigator.getGamepads?.() ?? []); }
      catch { /* Gamepad access may be disabled by the browser. */ }
    }
    gamepadFrame = requestAnimationFrame(pollPads);
  }
  // Reading pads every frame costs battery, so it starts with the first one.
  const padConnected = () => { if (!gamepadFrame) gamepadFrame = requestAnimationFrame(pollPads); };
  const listeners = new AbortController();
  const opt = { signal: listeners.signal };
  if (window.isSecureContext && typeof navigator.getGamepads === "function") {
    if ([...navigator.getGamepads()].some(Boolean)) padConnected();
    window.addEventListener("gamepadconnected", padConnected, opt);
  }
  area.addEventListener("pointerdown", down, opt);
  area.addEventListener("pointerup", up, opt);
  area.addEventListener("pointercancel", up, opt);
  area.addEventListener("lostpointercapture", up, opt);
  area.addEventListener("pointermove", move, opt);
  area.addEventListener("keydown", key, opt);
  area.addEventListener("keyup", key, opt);
  area.addEventListener("paste", paste, opt);
  area.addEventListener("wheel", scroll, { ...opt, passive: false });
  area.addEventListener("contextmenu", e => e.preventDefault(), opt);
  area.addEventListener("blur", release, opt);
  document.addEventListener("visibilitychange", () => { if (document.hidden) release(); }, opt);
  return () => { cancelAnimationFrame(frame); cancelAnimationFrame(gamepadFrame); release(); listeners.abort(); };
}
