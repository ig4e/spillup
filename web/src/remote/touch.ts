import type { DesktopInput } from "./input";

export type TouchMode = "trackpad" | "direct";

interface Finger { x: number; y: number }

export interface TouchTarget {
  mode: () => TouchMode;
  /** Where a touch is on the host's screen, 0 to 1. */
  locate: (p: Finger) => { x: number; y: number } | null;
  /** Zooms and pans the picture on this device only. */
  zoom: (factor: number, center: Finger, dx: number, dy: number) => void;
  zoomed: () => boolean;
}

const TAP_MOVE = 9;
const TAP_MS = 260;
const HOLD_MS = 480;
const PINCH = 18;

const middle = (f: Finger[]) => ({ x: (f[0].x + f[1].x) / 2, y: (f[0].y + f[1].y) / 2 });
const apart = (f: Finger[]) => Math.hypot(f[0].x - f[1].x, f[0].y - f[1].y);

/**
 * Fingers as a laptop's trackpad reads them: one moves, a tap clicks, two taps drag, two fingers scroll or
 * pinch, a two-finger tap is the right button. In direct mode the pointer jumps under the finger instead.
 */
export class TouchPad {
  private fingers = new Map<number, Finger>();
  private start: Finger = { x: 0, y: 0 };
  private startedAt = 0;
  private moved = false;
  private dragging = false;
  private most = 0;
  private lastTap = 0;
  private hold: ReturnType<typeof setTimeout> | undefined;
  private pair: { apart: number; middle: Finger; kind: "undecided" | "scroll" | "pinch" } | null = null;
  private rest = { x: 0, y: 0 };
  private input: DesktopInput;
  private target: TouchTarget;
  private now: () => number;

  constructor(input: DesktopInput, target: TouchTarget, now: () => number = () => performance.now()) {
    this.input = input;
    this.target = target;
    this.now = now;
  }

  down(id: number, p: Finger) {
    this.fingers.set(id, p);
    this.most = Math.max(this.most, this.fingers.size);
    clearTimeout(this.hold);
    if (this.fingers.size === 1) {
      this.start = p;
      this.startedAt = this.now();
      this.moved = false;
      this.most = 1;
      if (this.target.mode() === "direct") this.point(p);
      // A second tap that stays down drags, as on a trackpad.
      if (this.startedAt - this.lastTap < TAP_MS) {
        this.dragging = true;
        this.input.button(0, true);
      } else {
        this.hold = setTimeout(() => {
          if (this.moved || this.fingers.size !== 1) return;
          this.moved = true;
          if (this.target.mode() === "direct") this.input.click(2);
          else { this.dragging = true; this.input.button(0, true); }
        }, HOLD_MS);
      }
      return;
    }
    if (this.dragging) this.letGo();
    if (this.fingers.size === 2) {
      const both = [...this.fingers.values()];
      this.pair = { apart: apart(both), middle: middle(both), kind: "undecided" };
    }
  }

  move(id: number, p: Finger) {
    const before = this.fingers.get(id);
    if (!before) return;
    this.fingers.set(id, p);
    if (this.fingers.size >= 2 && this.pair) { this.two(); return; }
    if (this.most > 1) return;
    if (!this.moved && Math.hypot(p.x - this.start.x, p.y - this.start.y) < TAP_MOVE) return;
    if (!this.moved) {
      this.moved = true;
      clearTimeout(this.hold);
      if (this.target.mode() === "direct" && !this.dragging) { this.dragging = true; this.input.button(0, true); }
    }
    if (this.target.mode() === "direct") this.point(p);
    else this.slide(p.x - before.x, p.y - before.y);
  }

  up(id: number, cancelled = false) {
    if (!this.fingers.delete(id)) return;
    clearTimeout(this.hold);
    if (this.fingers.size) return;
    const quick = this.now() - this.startedAt < TAP_MS;
    const tapped = !cancelled && quick && !this.moved && (!this.pair || this.pair.kind === "undecided");
    if (this.dragging) {
      this.letGo();
      this.lastTap = 0;
    } else if (tapped && this.most === 1) {
      this.input.click(0);
      this.lastTap = this.now();
    } else if (tapped && this.most === 2) this.input.click(2);
    else if (tapped && this.most === 3) this.input.click(1);
    this.pair = null;
    this.most = 0;
  }

  reset() {
    clearTimeout(this.hold);
    this.fingers.clear();
    this.pair = null;
    this.most = 0;
    if (this.dragging) this.letGo();
  }

  private letGo() {
    this.dragging = false;
    this.input.button(0, false);
  }

  private point(p: Finger) {
    const at = this.target.locate(p);
    if (at) this.input.point(at.x, at.y);
  }

  /** Slow fingers are precise and quick ones cross the screen; the fraction left over is kept for the next move. */
  private slide(dx: number, dy: number) {
    const speed = Math.min(3.2, 1.1 + Math.hypot(dx, dy) / 14);
    this.rest.x += dx * speed;
    this.rest.y += dy * speed;
    const x = Math.trunc(this.rest.x), y = Math.trunc(this.rest.y);
    this.rest.x -= x;
    this.rest.y -= y;
    this.input.move(x, y);
  }

  private two() {
    const pair = this.pair!;
    const both = [...this.fingers.values()].slice(0, 2);
    const gap = apart(both), mid = middle(both);
    const dx = mid.x - pair.middle.x, dy = mid.y - pair.middle.y;
    if (pair.kind === "undecided") {
      if (Math.abs(gap - pair.apart) > PINCH) pair.kind = "pinch";
      else if (Math.hypot(dx, dy) > TAP_MOVE) pair.kind = "scroll";
      else return;
    }
    if (pair.kind === "pinch" || this.target.zoomed()) this.target.zoom(gap / pair.apart, mid, dx, dy);
    else {
      this.input.scroll(-dy * 4, false);
      this.input.scroll(-dx * 4, true);
    }
    pair.apart = gap;
    pair.middle = mid;
  }
}
