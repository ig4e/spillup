// A pretend fleet for `npm run dev:mock`, so the dashboard can be designed without a tailnet.
import type { Doctor, Hold, Keys, Machines, Overview, Skills, UpdateProgress } from "./types";

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const wait = (ms = 350) => new Promise((r) => setTimeout(r, ms));

const fleet = {
  self: "laptop",
  leader: "desktop",
  holds: { desktop: "hub", laptop: "standby" } as Record<string, Hold>,
};

let hubOnly = false;
let updating = 0;

/** A download, a restart that answers nothing, a few parts, and one that couldn't. */
function mockUpdate(): UpdateProgress {
  const s = (Date.now() - updating) / 1000;
  if (!updating) return { running: false, done: false };
  if (s < 3) return { running: true, done: false, phase: "Downloading spillup 0.3.7", step: 1, part: Math.max(0.02, s / 3) };
  if (s < 5) throw new Error("Failed to fetch");
  if (s < 9) return { running: true, done: false, phase: s < 7 ? "Updating CLIProxyAPI" : "Updating skills", step: s < 7 ? 4 : 5, total: 10 };
  return { running: false, done: true, version: "v0.3.6", failed: ["remote desktop: the file is in use"] };
}
const own = { providers: ["claude"] as string[], logins: [{ name: "claude-laptop@example.com.json", type: "claude", refreshed: ago(600) }] };

const skills: Skills = {
  library: "~/.spinup",
  token_estimate: 1840,
  sharing_available: true,
  shared: [
    { name: "frontend-design", source: "anthropics/skills", mode: "auto", installed: true, description_chars: 1420, agents: ["claude", "codex"] },
    { name: "webapp-testing", source: "anthropics/skills", mode: "manual", installed: true, description_chars: 980, agents: ["claude", "codex"] },
    { name: "go-conventions", source: "yours", mode: "auto", installed: true, description_chars: 2210, agents: ["claude", "codex"] },
    { name: "release-notes", source: "yours", mode: "manual", installed: false, description_chars: 640, agents: [] },
    { name: "systematic-debugging", source: "obra/superpowers", mode: "auto", installed: true, description_chars: 1730, agents: ["claude"] },
    { name: "pdf", source: "anthropics/skills", mode: "manual", installed: true, description_chars: 1180, agents: ["claude", "codex"] },
  ],
  only_here: [
    { name: "scratch-notes", agent_own: false, agents: ["claude"] },
    { name: "codex-review", agent_own: true, agents: ["codex"], path: "~/.codex/skills/codex-review" },
  ],
  removed: [{ name: "old-deploy", was: "old-deploy", removed: ago(86400 * 3) }],
};

function overview(): Overview {
  const hold = fleet.holds[fleet.self] ?? "never";
  return {
    installed: true,
    name: fleet.self,
    hold,
    os: "linux",
    version: "v0.2.0-nightly.31",
    can_manage: hold !== "never",
    service: {
      name: fleet.self,
      hold,
      version: "v0.2.0-nightly.31",
      leading: fleet.leader === fleet.self,
      epoch: 14,
      leader: fleet.leader,
      leader_addr: `${fleet.leader}:8317`,
      synced: { epoch: 14, seconds_ago: 2 },
      proxy_running: fleet.leader === fleet.self,
      in_flight: fleet.leader === fleet.self ? 2 : 0,
      hub_only: hubOnly,
      accounts: [
        { name: "claude-work@example.com.json", type: "claude", refreshed: ago(1800) },
        { name: "codex-pro@example.com.json", type: "codex", refreshed: ago(240) },
        { name: "antigravity-personal@example.com.json", type: "antigravity", refreshed: ago(7200) },
        { name: "antigravity-work@example.com.json", type: "antigravity", refreshed: ago(5400) },
      ],
      peers: Object.entries(fleet.holds)
        .filter(([n]) => n !== fleet.self)
        .map(([name, h]) => ({
          name,
          hold: h,
          state: name === fleet.leader ? "leading" : "synced",
          epoch: 14,
          offline_for: 0,
          may_have_led: false,
        })),
    },
    settings: { port: 8317, proxy_port: 8327, failover_after_seconds: 180, auto_failback: true, library: "~/.spinup", device_access: true, terminals: true, device_url: "http://desktop.tail1234.ts.net:8320", can_secure: true, device_https: false },
    router_url: "http://desktop.tail1234.ts.net:8317",
    dashboard_url: "http://desktop.tail1234.ts.net:8317/management.html",
  };
}

function machines(): Machines {
  const base = [
    { name: "laptop", os: "linux", ip: "100.101.12.4", online: true },
    { name: "desktop", os: "windows", ip: "100.88.30.17", online: true },
    { name: "macbook", os: "macOS", ip: "100.70.2.9", online: false, last_seen: ago(3600 * 5) },
    { name: "phone", os: "iOS", ip: "100.99.1.33", online: true },
  ];
  return {
    machines: base.map((m) => ({
      ...m,
      dns_name: `${m.name}.tail1234.ts.net`,
      yours: true,
      is_self: m.name === fleet.self,
      hold: fleet.holds[m.name],
      state: fleet.holds[m.name] ? (m.name === fleet.leader ? "leading" : "synced") : undefined,
      leading: m.name === fleet.leader,
    })),
  };
}

const door: Record<string, string> = { dashboard: "trust", control: "trust", terminal: "once", files: "local", desktop: "always", clipboard: "trust" };
let asking = new URLSearchParams(window.location.search).has("asking");
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000 + 60_000).toISOString();
const today = (back: number) => { const d = new Date(Date.now() - back * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function mockLinks(name: string) {
  const other = name === "laptop" ? "desktop" : "laptop";
  return {
    clients: [
      { id: `${name}-1`, kind: "phone", os: "iOS", device: "phone", connected: name === "desktop", since: ago(86400 * 20), last_used: ago(300), expires: inDays(name === "desktop" ? 29 : 3) },
      ...(name === "desktop" ? [{ id: "tablet", kind: "tablet", os: "Android", device: "tablet", since: ago(86400 * 28), last_used: ago(86400 * 28), expires: inDays(1) }] : []),
      { id: `${name}-2`, kind: "agents", label: "T3 Code", device: other, since: ago(86400 * 5), last_used: ago(3000), expires: inDays(25) },
    ],
    links: [{ environment_id: `env-${other}`, label: other, device: other, urls: [`http://${other}.tail1234.ts.net:3773`], access: "full-access", status: "reachable", last_used: ago(3000), expires: inDays(25) }],
    codes: [],
  };
}

function mockUsage(name: string, days: number) {
  const models: [string, string, number][] = [["claude", "claude-opus-5-6", 9e7], ["codex", "gpt-6.3-astra", 4e7], ["claude", "claude-sonnet-5-6", 2.4e7], ["codex", "gpt-6.2-sol", 1.1e7], ["antigravity", "gemini-3-flash", 4e6], ["grok", "grok-5", 1.5e6]];
  return { sources: [`${name}|claude|/c|1`, `${name}|codex|/x|1`, `${name}|antigravity|/a|1`, `${name}|grok|/g|1`], buckets: Array.from({ length: days }, (_, i) => models.map(([provider, model, n], j) => {
    const size = n * (0.35 + Math.abs(Math.sin(i * 1.7 + j + name.length)) * 0.9);
    return { day: today(i), provider, model, input: size * 0.03, cached: size * 0.9, written: size * 0.05, output: size * 0.02, cost_usd: size / 1.6e6, sessions: 3, requests: Math.round(size / 9e4) };
  })).flat() };
}

const doctor: Doctor = {
  failures: 1,
  sections: [
    { title: "Tools", checks: [{ id: "tools.install", level: "ok", label: "all 14 tools installed" }] },
    {
      title: "Network",
      checks: [
        { id: "network.connection", level: "ok", label: "Tailscale is up as laptop (100.101.12.4)" },
        { id: "network.path", level: "ok", label: "desktop: direct connection" },
        { id: "network.path", level: "warn", label: "macbook: offline for 5 hours", fix: "turn it on, or ignore it if it's away", action: { kind: "page", label: "Show Devices", target: "/machines" } },
      ],
    },
    {
      title: "Accounts",
      checks: [
        { id: "accounts.holder", level: "ok", label: "the service runs here as standby, synced 2s ago" },
        { id: "accounts.logins", level: "ok", label: "4 logins reach localhost:8317 through desktop" },
      ],
    },
    {
      title: "Agents",
      checks: [{ id: "agents.skills", level: "fail", label: "release-notes isn't installed here", fix: "spinup skills sync", action: { kind: "run", label: "Fix", target: "spinup skills sync" } }],
    },
    { title: "spinup", checks: [{ id: "spinup.version", level: "ok", label: "spinup v0.2.0-nightly.31 is the newest" }] },
  ],
};

export async function mock(method: string, fullPath: string, body: any): Promise<unknown> {
  await wait();
  const viewing = fullPath.match(/^remote\/([^/]+)\//)?.[1];
  const path = viewing ? fullPath.slice(fullPath.indexOf("/", 7) + 1) : fullPath;
  if (viewing && method === "GET" && path === "overview") {
    const o = overview();
    const name = decodeURIComponent(viewing);
    const hold = fleet.holds[name] ?? "never";
    return { ...o, name, hold, can_manage: hold !== "never", os: "windows", service: { ...o.service!, name, hold, leading: fleet.leader === name } };
  }
  if (method === "GET" && path.startsWith("setup/preview?")) {
    const query = new URLSearchParams(path.split("?")[1]);
    return { name: query.get("name") || fleet.self, role: query.get("role") === "use" ? "never" : query.get("role") || "standby",
      changes: [{ action: "Update", target: "~/.codex/AGENTS.md", detail: "Install the managed agent configuration" }],
      deferred: "Setup checks live credentials, skills, native packages, remote desktop, T3 peer links and boot services when it runs." };
  }
  if (method === "GET" && path.startsWith("processes/detail")) {
    await wait(250);
    return { pid: Number(path.split("pid=")[1]), name: "t3code", user: "alex", threads: 31, parent: 1, parent_name: "systemd", started: ago(5400), path: "/opt/t3code/t3code", command: "/opt/t3code/t3code --type=renderer --lang=en-US" };
  }
  if (method === "GET" && path.startsWith("own/signin?")) return { status: "ok" };
  if (method === "GET" && /(^|\/)stats(\?|$)/.test(fullPath)) return mockStats(viewing ?? "laptop");
  if (method === "GET" && path.startsWith("files?")) {
    const at = new URLSearchParams(path.slice(6)).get("path") ?? "";
    return { path: at, entries: at === "Downloads" ? [{ name: "Screenshots", folder: true, modified: ago(9000) }, { name: "release-notes.pdf", size: 482_113, modified: ago(700) }, { name: "sunset.jpg", size: 3_910_224, modified: ago(86400) }, { name: "spillup.zip", size: 48_220_113, modified: ago(86400 * 3) }]
      : [{ name: "Documents", folder: true, modified: ago(86400) }, { name: "Downloads", folder: true, modified: ago(700) }, { name: "Pictures", folder: true, modified: ago(86400 * 9) }] };
  }
  if (method === "GET" && path.startsWith("t3/usage?")) return mockUsage(viewing ?? fleet.self, Number(new URLSearchParams(path.split("?")[1]).get("days")));
  if (method === "GET" && path.startsWith("tools/usage?")) return { updated: ago(20), reading: false, progress: 1, days: { [today(0)]: { tools: { Bash: 412, Read: 230, Edit: 188, Write: 64, WebSearch: 21 }, servers: { plane: 48, "t3-code": 33, context7: 12 } } } };
  if (method === "GET" && path.startsWith("t3/pair/")) return { waiting: Date.now() - Number(path.split("code-")[1]) < 5000 };
  if (method === "GET") {
    switch (path) {
      case "overview":
        return overview();
      case "machines":
        return machines();
      case "machines/managed":
        return { machines: [...machines().machines.filter(m => m.online && m.hold).map(m => ({
          ...m, terminals: true, is_self: m.name === (viewing ?? fleet.self),
        })), { name: "nas", os: "linux", ip: "100.80.4.2", online: false, last_seen: ago(7200), yours: true, hold: "never", can_wake: true }] };
      case "doctor":
        await wait(900);
        return doctor;
      case "library/revisions": return [];
      case "skills": {
        const view = structuredClone(skills);
        view.sharing_available = !viewing;
        if (viewing) {
          view.shared = view.shared.filter(skill => !skill.private);
          view.token_estimate = Math.floor(view.shared.reduce((sum, skill) => sum + (skill.mode === "auto" && skill.installed ? skill.description_chars : 0), 0) / 4);
        }
        return view;
      }
      case "own":
        return {
          providers: own.providers,
          available: [
            { id: "claude", name: "Claude", sign_in: true },
            { id: "codex", name: "ChatGPT & Codex", sign_in: true },
            { id: "antigravity", name: "Google Antigravity", sign_in: true },
            { id: "kimi", name: "Kimi", sign_in: true },
            { id: "xai", name: "Grok (xAI)", sign_in: true },
            { id: "devin", name: "Devin", sign_in: true },
            { id: "meta", name: "Meta AI", sign_in: true },
          ],
          running: own.providers.length > 0,
          logins: own.logins,
        };
      case "apps":
        return [
          { id: "claude", name: "Claude Code", installed: true },
          { id: "codex", name: "Codex", installed: true },
          { id: "t3", name: "T3 Code", installed: true },
          { id: "gemini", name: "Gemini CLI", installed: false },
          { id: "opencode", name: "OpenCode", installed: true },
          { id: "ccp", name: "ccp", installed: true },
        ];
      case "accounts/quotas":
      case "accounts/quotas?fresh=1":
        return {
          checked_at: new Date().toISOString(),
          accounts: [
            {
              provider: "claude", state: "ready", plan: "Max 20x", observed_at: new Date().toISOString(),
              windows: [
                { label: "5-hour", used_percent: 21, resets_at: new Date(Date.now() + 3 * 3600_000).toISOString() },
                { label: "7-day", used_percent: 74, resets_at: new Date(Date.now() + 58 * 3600_000).toISOString() },
                { label: "7-day · Opus", used_percent: 100, limited: true, resets_at: new Date(Date.now() + 58 * 3600_000).toISOString() },
              ],
              credits: [{ label: "Extra usage this month", unit: "USD", used: 12.4, limit: 50, note: "Turned on" }],
              shares: [{ label: "Claude Code", percent: 92 }, { label: "Chats", percent: 8 }],
            },
            {
              provider: "codex", state: "ready", plan: "Pro", observed_at: new Date().toISOString(),
              windows: [{ label: "7-day", used_percent: 42, resets_at: new Date(Date.now() + 6 * 86400_000).toISOString() }],
              credits: [
                { label: "Credits", unit: "credits", balance: 49836, note: "about 12,459–64,787 local messages" },
                { label: "Limit resets", unit: "resets", balance: 4, note: "0 usable now" },
              ],
            },
            {
              provider: "antigravity", state: "limited", plan: "Google AI Pro", observed_at: new Date().toISOString(),
              models: ["Claude Opus 5.5", "Claude Sonnet 5.5", "Gemini 3 Flash", "GPT-OSS 120B"].map((label, i) => ({ label, used_percent: [100, 35, 0, 80][i], limited: i === 0, resets_at: new Date(Date.now() + 5 * 3600_000).toISOString() })),
            },
          ],
        };
      case "proxy/logins":
        return {
          logins: [
            { name: "claude-work@example.com.json", status: "active", status_message: "", unavailable: false, disabled: false },
            { name: "codex-pro@example.com.json", status: "active", status_message: "", unavailable: false, disabled: false },
            { name: "antigravity-personal@example.com.json", status: "error", status_message: "429 quota exhausted, resets in 2h", unavailable: true, disabled: false },
            { name: "antigravity-work@example.com.json", status: "active", status_message: "", unavailable: false, disabled: false },
          ],
        };
      case "remote":
        return {
          sunshine_installed: true, sunshine_running: true, moonlight_installed: true, web_installed: true, web_running: true,
          hosts: [{ id: 1, name: "DESKTOP-7Q2", machine: "desktop", paired: true, state: "Free" }, { id: 2, name: "nas", machine: "nas", paired: false, state: "Free" }],
        };
      case "machines/scan":
        await wait(900);
        return [
          { name: "desktop", ip: "100.88.30.17", os: "windows", online: true, yours: true, spillup: true, hold: fleet.holds.desktop },
          { name: "macbook", ip: "100.70.2.9", os: "macOS", online: false, yours: true, spillup: false },
          { name: "phone", ip: "100.99.1.33", os: "iOS", online: true, yours: true, spillup: false },
          { name: "nas", ip: "100.80.4.2", os: "linux", online: true, yours: true, spillup: true, hold: "never" },
        ];
      case "machines/history":
        return [{ machine: "desktop", check: "Tailscale", state: "Online", since: ago(300), last: ago(0) }];
      case "activity/jobs":
        return [{ task: "setup", state: "completed", started: ago(300), updated: ago(60), step: 9, total: 9 }];
      case "activity":
        return [];
      case "setup":
        return { running: false, done: false, log: [] };
      case "access": return { machine: viewing ?? fleet.self, editable: !viewing, modes: door, waiting: asking && !viewing ? [{ id: "q1", device: "phone", capability: "terminal", asked: ago(4) }] : [], remembered: [{ device: "phone", capability: "files", since: ago(86400 * 2) }] };
      case "t3/links": return mockLinks(viewing ?? fleet.self);
      case "t3/phones":
        return { phones: viewing === "desktop" ? [{ name: "phone", kind: "phone", count: 1 }] : [] };
      case "t3":
        return { installed: true, app: true, has_app: true, startup: viewing ? "app" : "service", port: 3773, address: `http://${viewing ?? fleet.self}.tail1234.ts.net:3773`, linked: '[{"url":"http://100.88.30.17:3773","label":"desktop"}]' };
      case "update/fleet":
        return { output: "Fleet rollout to v0.4.1\n[1/2] laptop (v0.4.0)  ready to update\n[2/2] desktop (v0.4.0)  active account holder deferred" };
      case "update/progress":
        return mockUpdate();
      case "update":
        return { current: updating && !mockUpdate().running ? "v0.3.7" : "v0.3.6", latest: "v0.3.7", auto: true, t3: true, system_managed: true, system: ["tailscale", "linux", "mesa"] };
      case "ssh":
        return { server: "openssh", on: true, user: "you", address: "desktop.tail1234.ts.net", hosts: ["laptop", "nas"], key: "ssh-ed25519 AAAAC3Nza… you@desktop (spillup)" };
      case "keys":
        return { api_key: "sk-spinup-3f9c1e7a52b84d06a1c2e9f0", management_password: "m-81b2c4d6e8f0a1b3" } satisfies Keys;
    }
  }
  if (path.startsWith("own/signin?")) return { status: "ok" };
  switch (path) {
    case "access": Object.assign(door, body.modes); return { message: "Saved." };
    case "access/answer": asking = false; return { message: body.allow ? "Allowed phone." : "Refused phone." };
    case "access/ask": case "access/forget": case "access/unlock": case "remote/open": case "remote/clipboard/write": case "t3/revoke": case "t3/unlink": case "t3/startup":
      return { message: "Done." };
    case "t3/desktop":
      throw new Error("Open the live dashboard to connect your desktop app.");
    case "own":
      own.providers = body.providers;
      return { message: body.providers.length ? `This machine now signs in to ${body.providers.join(", ")} by itself.` : "Every provider uses the shared accounts again." };
    case "remote/clipboard": return {text:"Sample text"};
    case "remote/sync":
      await wait(1200);
      return { message: "1 machine(s) newly paired for remote desktop." };
    case "remote/setup":
      return { message: "Setting up remote desktop…" };
    case "sunshine/pin":
      return { message: "Paired." };
    case "accounts/mode":
      hubOnly = body.hub_only;
      return { message: body.hub_only ? "Only the main machine keeps the logins now." : "Standbys keep copies again." };
    case "fix":
      await wait(1000);
      return { message: "12 skills for claude, codex." };
    case "t3/setup":
      await wait(1200);
      return { message: "T3 Code starts at boot now, with linking on." };
    case "t3/sync":
      await wait(1200);
      return { message: "T3 Code on 3 machine(s); 1 new link(s)." };
    case "update":
      updating = Date.now();
      return { message: "Updating." };
    case "restart":
      return { message: "Restarting spillup. This page reconnects in a few seconds." };
    case "machines/wake":
      await wait(600);
      return { message: "Waking nas." };
    case "settings/https":
      await wait(900);
      return { message: "Your devices use HTTPS now." };
    case "power":
      await wait(600);
      return { message: "Going to sleep." };
    case "processes/end":
      return { message: body.force ? "Ended it." : "Asked it to quit." };
    case "ssh/enable":
      return { message: body.on ? "Turning SSH on…" : "Turning SSH off…" };
    case "ssh/sync":
      await wait(800);
      return { message: "`ssh <name>` reaches 2 machine(s) from here; 2 key(s) let in." };
    case "settings/access":
      return { message: "Saved." };
    case "t3/pair":
      return { code: "MOCKPAIR42", id: `code-${Date.now()}`, expires: new Date(Date.now() + (body.minutes ?? 10) * 60_000).toISOString() };
    case "update/auto":
      return { message: body.auto ? "spillup now updates itself when a new version is out." : "Automatic updates are off." };
    case "own/signin":
      own.logins.push({ name: `${body.provider}-laptop2@example.com.json`, type: body.provider, refreshed: new Date().toISOString() });
      return { url: "about:blank", state: "mock" };
    case "own/signout":
      own.logins = own.logins.filter((l) => l.name !== body.name);
      return { message: "Signed out on this machine." };
    case "machines/main": {
      for (const n of Object.keys(fleet.holds)) fleet.holds[n] = "standby";
      fleet.holds[body.machine] = "hub";
      setTimeout(() => (fleet.leader = body.machine), 2500);
      return { message: `${body.machine} is the hub now. The accounts move to it between requests.` };
    }
    case "accounts/handoff":
      await wait(1500);
      fleet.leader = body.to;
      return { message: `${body.to} holds the accounts.` };
    case "accounts/restart":
      await wait(1200);
      return { message: "CLIProxyAPI restarted; the accounts stayed here." };
    case "accounts/takeover":
      throw new Error("another machine holds the accounts right now (desktop)");
    case "skills/mode":
      for (const s of skills.shared) if (body.names.includes(s.name)) s.mode = body.manual ? "manual" : "auto";
      return { message: `${body.names.join(", ")} ${body.manual ? "manual" : "auto"} now.` };
    case "skills/sharing": {
      if (viewing) throw new Error("Open the local dashboard.");
      let entry = skills.shared.find(s => s.name === body.name);
      if (!entry) {
        const installed = skills.only_here.find(s => s.name === body.name);
        if (!installed || body.action !== "private") throw new Error("Skill unavailable.");
        skills.only_here = skills.only_here.filter(s => s !== installed);
        entry = { name: installed.name, source: "yours", mode: "auto", installed: true,
          description_chars: 0, agents: installed.agents, private: true, shared_available: false };
        skills.shared.push(entry);
      } else if (body.action === "resume" && !entry.shared_available) throw new Error("Shared copy unavailable.");
      else if (!entry.private) entry.shared_available = true;
      entry.private = body.action === "private";
      if (!entry.private) entry.shared_available = true;
      entry.path = entry.private ? "~/.spinup/private/skills/" + entry.name : undefined;
      return { message: entry.private ? "Local copy saved." : "Shared copy selected." };
    }
    case "skills/remove":
      skills.shared = skills.shared.filter((s) => {
        if (!body.names.includes(s.name)) return true;
        skills.removed.unshift({ name: s.name, was: s.name, removed: new Date().toISOString() });
        return false;
      });
      return { message: `Removed ${body.names.join(", ")} from every machine.` };
    case "skills/restore": {
      skills.removed = skills.removed.filter((r) => r.name !== body.name);
      skills.shared.push({ name: body.name, source: "yours", mode: "auto", installed: true, description_chars: 800, agents: ["claude", "codex"] });
      return { message: `${body.name} is back in your library, on every machine.` };
    }
    case "skills/adopt":
      skills.only_here = skills.only_here.filter((s) => !body.names.includes(s.name));
      for (const n of body.names) skills.shared.push({ name: n, source: "yours", mode: "auto", installed: true, description_chars: 500, agents: ["claude", "codex"] });
      return { message: `${body.names.join(", ")} in your library now.` };
    case "skills/add":
      await wait(1500);
      for (const n of body.names) skills.shared.push({ name: n, source: body.repo, mode: body.manual ? "manual" : "auto", installed: true, description_chars: 900, agents: ["claude", "codex"], private: !!body.private, shared_available: !body.private });
      return { message: `Added ${body.names.join(", ")} from ${body.repo}.` };
    case "skills/sync":
      await wait(1500);
      for (const s of skills.shared) s.installed = true;
      return { message: `${skills.shared.length} skills installed for claude, codex.` };
  }
  throw new Error(`mock: no ${method} ${path}`);
}

const statSeeds: Record<string, { cpu: number; cores: number; mem: number; model: string; os: string }> = {
  laptop: { cpu: 18, cores: 16, mem: 32, model: "AMD Ryzen 7 7840U", os: "linux" },
  desktop: { cpu: 42, cores: 24, mem: 64, model: "AMD Ryzen 9 7950X3D", os: "windows" },
  nas: { cpu: 6, cores: 4, mem: 16, model: "Intel N100", os: "linux" },
};
const readBefore = new Set<string>();
function mockStats(name: string) {
  const first = !readBefore.has(name);
  readBefore.add(name);
  const seed = statSeeds[name] ?? statSeeds.laptop;
  const gb = 1024 ** 3;
  const now = Date.now();
  const history = Array.from({ length: 60 }, (_, i) => {
    const wave = Math.sin((now / 4000 + i) / 4);
    return {
      at: new Date(now - (60 - i) * 2000).toISOString(),
      cpu: Math.max(2, seed.cpu + wave * 12 + Math.random() * 6),
      mem_used: seed.mem * gb * (0.48 + wave * 0.03),
      disk_used: 610 * gb,
      cpu_system: Math.max(1, seed.cpu * 0.3 + wave * 3),
      cpu_user: Math.max(1, seed.cpu * 0.7 + wave * 9),
      cached: 5.2 * gb,
      packets_in: 71204118,
      packets_out: 18902557,
      disk_read: 412 * gb,
      disk_written: 288 * gb,
      swap_used: 1.2 * gb,
      temp: 48 + wave * 6,
      read_rate: 2.1e6 * (1.2 + wave),
      write_rate: 8e5 * (1.2 + wave),
      load1: seed.cores * (seed.cpu / 100) * (1 + wave * 0.2),
      rx_rate: 1.2e6 * (1.5 + wave) + Math.random() * 3e5,
      tx_rate: 3.4e5 * (1.4 + wave) + Math.random() * 1e5,
      rx_total: 48 * gb,
      tx_total: 9 * gb,
      uptime: 3 * 86400 + 4 * 3600,
    };
  });
  const mb = 1024 ** 2;
  const names = seed.os === "windows"
    ? ["t3code.exe", "spinup.exe", "cli-proxy-api.exe", "chrome.exe", "Code.exe", "node.exe", "tailscaled.exe", "explorer.exe", "dwm.exe", "claude.exe"]
    : ["t3code", "spinup", "cli-proxy-api", "chromium", "node", "claude", "codex", "tailscaled", "Hyprland", "go"];
  names.push(...Array.from({ length: 40 }, (_, i) => names[i % names.length]));
  const processes = names.map((n, i) => ({
    pid: 1200 + i * 37,
    name: n,
    cpu: Math.max(0, (seed.cpu / (i + 1.4)) * (1 + Math.sin(now / 3000 + i) * 0.4)),
    mem: (900 / (i + 1)) * mb + (i % 9) * 40 * mb,
    threads: 4 + (i * 7) % 60,
    time: 14000 / (i + 1) + now / 1000 % 60,
    user: i % 5 === 3 ? "root" : "alex",
    read: (52 / (i + 1)) * gb,
    written: (31 / ((i * 3) % 11 + 1)) * gb,
  }));
  return {
    processes,
    process_count: 312,
    threads: 3214,
    links: [{ name: seed.os === "windows" ? "Ethernet" : "wlan0", rx: 48 * gb, tx: 9 * gb, rx_rate: history[59].rx_rate, tx_rate: history[59].tx_rate }, { name: seed.os === "windows" ? "Tailscale" : "tailscale0", rx: 3 * gb, tx: 5 * gb, rx_rate: 42e3, tx_rate: 18e3 }],
    cores: Array.from({ length: seed.cores }, (_, i) => Math.max(1, Math.min(100, seed.cpu * (1 + Math.sin(now / 2500 + i * 1.7))))),
    battery: name === "laptop" ? { percent: 82, charging: true } : undefined,
    volumes: seed.os === "windows" ? [{ name: "C:", used: 610 * gb, total: 1000 * gb }, { name: "D:", used: 1300 * gb, total: 2000 * gb }] : [{ name: "/", used: 610 * gb, total: 1000 * gb }],
    specs: { hostname: name, os: seed.os, arch: "amd64", cpu_model: seed.model, user: "alex", cores: seed.cores, mem_total: seed.mem * gb, disk_total: 1000 * gb, swap_total: 8 * gb },
    now: history[history.length - 1],
    // A machine nobody watched has no past yet, and older ones say null.
    history: first ? null : history,
  };
}
