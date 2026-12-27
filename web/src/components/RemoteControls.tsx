import { Clipboard, ClipboardCopy, ClipboardPaste, Ellipsis, FileUp, Gauge, Hand, Keyboard, Maximize, Minimize, MousePointer2, Volume2, VolumeX, X, ZoomOut } from "lucide-react";
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass/glass-button-group";
import { GlassMenu, GlassMenuCheckboxItem, GlassMenuContent, GlassMenuGroup, GlassMenuItem, GlassMenuLabel, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuSeparator, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import type { ControlsPlace } from "../remote/layout";
import type { TouchMode } from "../remote/touch";

export const qualities = {
  saver: { label: "Data Saver", width: 1280, height: 720, fps: 30, kbps: 3_000 },
  balanced: { label: "Balanced", width: 1920, height: 1080, fps: 60, kbps: 10_000 },
  sharp: { label: "Sharp", width: 2560, height: 1440, fps: 60, kbps: 30_000 },
} as const;
export type Quality = keyof typeof qualities;

interface Props {
  place: ControlsPlace;
  machine: string;
  live: boolean;
  typing: boolean;
  muted: boolean;
  full: boolean;
  touch: boolean;
  zoomed: boolean;
  stats: boolean;
  share: boolean;
  touchMode: TouchMode;
  quality: Quality;
  onClose: () => void;
  onKeyboard: () => void;
  onPaste: () => void;
  onCopy: () => void;
  onFiles: () => void;
  onSound: () => void;
  onFull: () => void;
  onFit: () => void;
  onStats: () => void;
  onShare: (on: boolean) => void;
  onTouchMode: (mode: TouchMode) => void;
  onQuality: (quality: Quality) => void;
}

const menuSide = { window: "bottom", edge: "bottom", below: "top", beside: "left" } as const;

/** What can be done with a remote screen. */
export function RemoteControls(c: Props) {
  const small = c.place === "window";
  return <>
    {/* A press keeps the focus where it is, so typing goes on to the remote screen. */}
    <GlassButtonGroup aria-label="Remote desktop" size={small ? "sm" : "lg"} orientation={c.place === "beside" ? "vertical" : "horizontal"} onPointerDown={e => e.preventDefault()}>
      <GlassButtonGroupItem aria-label="Close" onClick={c.onClose}><X /></GlassButtonGroupItem>
      <GlassButtonGroupItem aria-label="Keyboard" aria-pressed={c.typing} disabled={!c.live} onClick={c.onKeyboard}><Keyboard /></GlassButtonGroupItem>
      <GlassButtonGroupItem aria-label={`Paste to ${c.machine}`} disabled={!c.live} onClick={c.onPaste}><ClipboardPaste /></GlassButtonGroupItem>
      <GlassButtonGroupItem aria-label={`Copy from ${c.machine}`} disabled={!c.live} onClick={c.onCopy}><ClipboardCopy /></GlassButtonGroupItem>
      <GlassButtonGroupItem aria-label={`Send files to ${c.machine}`} onClick={c.onFiles}><FileUp /></GlassButtonGroupItem>
    </GlassButtonGroup>
    <GlassMenu tempo="quick">
      <GlassMenuTrigger aria-label="More" className={small ? "!h-9 w-9 !px-0 [&_svg]:!size-4" : "w-12 !px-0"}><Ellipsis /></GlassMenuTrigger>
      <GlassMenuContent align="end" side={menuSide[c.place]} className="[&_svg]:size-4"><div className="menu-scroll">
        <GlassMenuItem onSelect={c.onSound}>{c.muted ? <Volume2 /> : <VolumeX />}{c.muted ? "Turn On Sound" : "Mute"}</GlassMenuItem>
        <GlassMenuItem onSelect={c.onFull}>{c.full ? <Minimize /> : <Maximize />}{c.full ? "Exit Full Screen" : "Full Screen"}</GlassMenuItem>
        {c.zoomed ? <GlassMenuItem onSelect={c.onFit}><ZoomOut />Fit to Screen</GlassMenuItem> : null}
        <GlassMenuItem onSelect={c.onStats}><Gauge />{c.stats ? "Hide Statistics" : "Show Statistics"}</GlassMenuItem>
        <GlassMenuCheckboxItem value="clipboard" checked={c.share} onCheckedChange={on => c.onShare(!!on)}><Clipboard />Share Clipboard</GlassMenuCheckboxItem>
        <GlassMenuSeparator />
        {c.touch ? <GlassMenuGroup>
          <GlassMenuLabel>Touch</GlassMenuLabel>
          <GlassMenuRadioGroup value={c.touchMode} onValueChange={v => c.onTouchMode(v as TouchMode)}>
            <GlassMenuRadioItem value="trackpad"><MousePointer2 />Trackpad</GlassMenuRadioItem>
            <GlassMenuRadioItem value="direct"><Hand />Touch Screen</GlassMenuRadioItem>
          </GlassMenuRadioGroup>
        </GlassMenuGroup> : null}
        <GlassMenuGroup>
          <GlassMenuLabel>Quality</GlassMenuLabel>
          <GlassMenuRadioGroup value={c.quality} onValueChange={v => c.onQuality(v as Quality)}>
            {Object.entries(qualities).map(([id, q]) => <GlassMenuRadioItem key={id} value={id}>{q.label}</GlassMenuRadioItem>)}
          </GlassMenuRadioGroup>
        </GlassMenuGroup>
      </div></GlassMenuContent>
    </GlassMenu>
  </>;
}
