import type { Machine } from "./types";

export const mobilePeer = (machine: Machine) => /^(android|ios|ipados)$/i.test(machine.os ?? "");

export function agentHosts(json?: string): Set<string> {
  const hosts = new Set<string>();
  let rows: unknown;
  try { rows = JSON.parse(json || "[]"); } catch { return hosts; }
  if (!Array.isArray(rows)) return hosts;
  for (const link of rows) {
    if (!link || link.status === "expired") continue;
    for (const endpoint of [link.url, ...(Array.isArray(link.urls) ? link.urls : [])]) {
      if (typeof endpoint !== "string") continue;
      try {
        const host = new URL(endpoint).hostname;
        if (host) hosts.add(normalizeHost(host));
      } catch { /* A link can have multiple advertised endpoints. */ }
    }
  }
  return hosts;
}

const normalizeHost = (host: string) => host.toLowerCase().replace(/^\[|\]$|\.$/g, "");

export function hasAgentLink(machine: Machine, hosts: Set<string>) {
  return [machine.name, machine.ip, machine.ipv6, machine.dns_name].some(host => host && hosts.has(normalizeHost(host)));
}

const DAY = 86_400_000;

/** How long something keeps working if nobody uses it; T3 starts its 30 days again on every use. */
export function timeLeft(expires: string, now = Date.now()): { text: string; tone: "success" | "warning" | "danger" } {
  const left = new Date(expires).getTime() - now;
  if (left <= 0) return { text: "Ended", tone: "danger" };
  const days = Math.floor(left / DAY);
  if (days >= 1) return { text: `${days} day${days === 1 ? "" : "s"} left`, tone: days < 5 ? "warning" : "success" };
  const hours = Math.floor(left / 3_600_000);
  return { text: hours >= 1 ? `${hours} h left` : `${Math.max(1, Math.round(left / 60_000))} min left`, tone: "warning" };
}

/** What a phone's camera, or T3 Code's address field, takes to pair with one machine. */
export const pairingLink = (address: string, code: string) => `${address.replace(/\/$/, "")}/pair#token=${encodeURIComponent(code)}`;

/** Opens T3 Code's own form for a new machine. Its store builds ignore a code in the link, so the link is pasted. */
export const T3_ADD_MACHINE = "t3code://settings/environment-new";
