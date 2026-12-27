import { AppWindow, SquareTerminal } from "lucide-react";
import { memo, type CSSProperties } from "react";
import brave from "simple-icons/icons/brave.svg?raw";
import bun from "simple-icons/icons/bun.svg?raw";
import discord from "simple-icons/icons/discord.svg?raw";
import docker from "simple-icons/icons/docker.svg?raw";
import figma from "simple-icons/icons/figma.svg?raw";
import firefox from "simple-icons/icons/firefoxbrowser.svg?raw";
import git from "simple-icons/icons/git.svg?raw";
import go from "simple-icons/icons/go.svg?raw";
import chrome from "simple-icons/icons/googlechrome.svg?raw";
import hyprland from "simple-icons/icons/hyprland.svg?raw";
import node from "simple-icons/icons/nodedotjs.svg?raw";
import postgres from "simple-icons/icons/postgresql.svg?raw";
import python from "simple-icons/icons/python.svg?raw";
import qemu from "simple-icons/icons/qemu.svg?raw";
import redis from "simple-icons/icons/redis.svg?raw";
import rust from "simple-icons/icons/rust.svg?raw";
import spotify from "simple-icons/icons/spotify.svg?raw";
import steam from "simple-icons/icons/steam.svg?raw";
import telegram from "simple-icons/icons/telegram.svg?raw";
import { BrandTile } from "../brand";

interface Mark { test: RegExp; svg: string; color: string }

const marks: Mark[] = [
  { test: /^(chrome|google-chrome|chromium)/, svg: chrome, color: "#4285f4" }, { test: /^firefox/, svg: firefox, color: "#ff7139" }, { test: /^brave/, svg: brave, color: "#fb542b" },
  { test: /^(node|npm|npx)\b/, svg: node, color: "#5fa04e" }, { test: /^bunx?\b/, svg: bun, color: "#8a7a6a" }, { test: /^python/, svg: python, color: "#3776ab" },
  { test: /^(go|gopls|compile|link)$/, svg: go, color: "#00add8" }, { test: /^(cargo|rustc|rust-analyzer)/, svg: rust, color: "#a85532" }, { test: /^git\b/, svg: git, color: "#f05032" },
  { test: /^(docker|containerd|com\.docker)/, svg: docker, color: "#2496ed" }, { test: /^postgres/, svg: postgres, color: "#4169e1" }, { test: /^redis/, svg: redis, color: "#ff4438" }, { test: /^qemu/, svg: qemu, color: "#ff6600" },
  { test: /^discord/, svg: discord, color: "#5865f2" }, { test: /^spotify/, svg: spotify, color: "#1db954" }, { test: /^telegram/, svg: telegram, color: "#26a5e4" }, { test: /^steam/, svg: steam, color: "#1b4a72" }, { test: /^figma/, svg: figma, color: "#a259ff" },
  { test: /^hypr/, svg: hyprland, color: "#2f9fae" },
];
const brands: [RegExp, string][] = [
  [/^t3/, "t3"], [/^claude/, "claude"], [/^codex/, "codex"], [/^tailscale/, "tailscale"], [/^(cursor)/, "cursor"], [/^opencode/, "opencode"], [/^gemini/, "gemini"],
  [/^(explorer|dwm|svchost|csrss|lsass|taskmgr|wmiprvse|services|winlogon|system)\b/, "windows"],
];

/** The app's own mark in front of its name; what has none is a window on Windows and a command elsewhere. */
export const ProcessIcon = memo(function ProcessIcon({ name }: { name: string }) {
  const low = name.toLowerCase();
  if (/^(spinup|spillup)/.test(low)) return <img src="/icon.svg" alt="" className="process-icon" />;
  const brand = brands.find(([test]) => test.test(low));
  const plain = low.endsWith(".exe") ? AppWindow : SquareTerminal;
  if (brand) return <span className="process-icon"><BrandTile brand={brand[1]} icon={plain} size="sm" /></span>;
  const mark = marks.find(m => m.test.test(low));
  if (!mark) { const Icon = plain; return <span className="process-icon tile tile--plain" aria-hidden><Icon strokeWidth={2} /></span>; }
  return <span className="process-icon tile" style={{ "--tile": mark.color } as CSSProperties} aria-hidden dangerouslySetInnerHTML={{ __html: mark.svg.replace(/<title>.*?<\/title>/, "") }} />;
});
