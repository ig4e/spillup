import { clearDeniedData, dashboardClient, dashboardKey, invalidateDashboard } from "./query-cache";
import { whileAsking, type Refusal } from "./approval";
import type { AccessMode, AccessState, Capability, FileListing, T3Startup, T3Usage, ToolUse, T3Code, T3Links, FleetPreview, HealthObservation, JobRecord, QuotaSummary, T3Phones } from "./types";
import type { SetupPreview, ActivityEntry, App, Device, SSHState, RemoteState, Stats, PowerAction, ProcessDetail, Doctor, SetupProgress, Done, Keys, LoginStatus, Machines, Overview, OwnState, SignIn, SignInStatus, SkillSharingAction, Skills, T3State, UpdateProgress, UpdateState } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly refusal?: Refusal,
  ) {
    super(message);
  }
}

const hostname = window.location.hostname;
export const localDashboard = hostname === "localhost" || hostname === "[::1]" || /^127\./.test(hostname);

const mocked = import.meta.env.VITE_MOCK === "1";

// The machine whose dashboard this one shows; null is this machine. Its calls travel through this
// machine's service, which adds the keys.
const machineInURL = () => new URLSearchParams(window.location.search).get("machine") || null;
let remote = machineInURL();
const remoteListeners = new Set<() => void>();

function publishRemote(machine: string | null) {
  if (remote === machine) return;
  remote = machine;
  remoteListeners.forEach(listener => listener());
}

/** Follows the address: a page about the whole fleet leaves the machine that was picked. */
export const syncRemote = () => publishRemote(machineInURL());
window.addEventListener("popstate", syncRemote);

export function setRemote(machine: string | null) {
  const url = new URL(window.location.href);
  if (machine) url.searchParams.set("machine", machine);
  else url.searchParams.delete("machine");
  window.history.replaceState(window.history.state, "", url);
  publishRemote(machine);
}

export function subscribeRemote(l: () => void) {
  remoteListeners.add(l);
  return () => {
    remoteListeners.delete(l);
  };
}

export const currentRemote = () => remote;

export const queryPath = (path: string, machine: string | null) => machine ? `remote/${encodeURIComponent(machine)}/${path}` : path;
const routed = (path: string, local?: boolean) => queryPath(path, local ? null : remote);

export type DashboardRead<T> = (() => Promise<T>) & { queryPath: (machine: string | null) => string; fetchPath: (path: string) => Promise<T> };

export function read<T>(path: string, local = false, validate?: (data: T, previous?: T) => void): DashboardRead<T> {
  const key = (machine: string | null) => queryPath(path, local ? null : machine);
  const fetchPath = async (target: string) => {
    const data = await call<T>("GET", target, undefined, true);
    if (validate) validate(data, dashboardClient.getQueryData<T>(dashboardKey(target)));
    return data;
  };
  return Object.assign(() => fetchPath(key(currentRemote())), { queryPath: key, fetchPath });
}

function checkMachines(data: Machines) {
  if (data.problem && !data.machines?.length) throw new Error(data.problem);
}

function checkOverview(data: Overview, previous?: Overview) {
  if (data.installed && data.service_problem && !data.service && previous?.service) throw new Error(data.service_problem);
}

function checkRemote(data: RemoteState, previous?: RemoteState) {
  if (data.web_installed && !data.web_running && data.problem && previous?.web_running) throw new Error(data.problem);
}

/** A machine that only just started reading may have nothing yet, and an older spillup says so with null. */
function fillStats(data: Stats) {
  data.history ??= [];
  data.processes ??= [];
}

async function responseError(path: string, res: Response): Promise<ApiError> {
  const contentType = res.headers.get("Content-Type") || "";
  let message = `${res.status} ${res.statusText}`;
  let refusal: Refusal | undefined;
  if (contentType.includes("application/json")) {
    const problem = await res.json().catch(() => null);
    if (typeof problem?.error?.message === "string") message = problem.error.message;
    if (problem?.access?.capability) refusal = problem.access as Refusal;
  } else if (contentType.includes("text/plain")) {
    const reason = (await res.text().catch(() => "")).trim();
    if (reason) message = reason.slice(0, 512);
  }
  const error = new ApiError(message, res.status, refusal);
  if (!refusal || refusal.capability === "dashboard") clearDeniedData(dashboardClient, path, error);
  return error;
}

const refusalOf = (error: unknown) => error instanceof ApiError ? error.refusal : undefined;

/** The door to knock on: the machine a call was routed to, or the one its answer names, unless that is this one. */
function doorOf(path: string) {
  const routedTo = path.match(/^remote\/([^/]+)\//)?.[1];
  return (refusal: Refusal) => {
    if (routedTo) return decodeURIComponent(routedTo);
    const here = dashboardClient.getQueryData<Machines>(dashboardKey("machines/managed"))?.machines.find(m => m.is_self)?.name;
    return !refusal.machine || !here || refusal.machine === here ? null : refusal.machine;
  };
}

/** A change waits for the other machine's user when they are asked; a read fails, and its page says so. */
export async function call<T>(method: "GET" | "POST", target: string, body?: unknown, local?: boolean): Promise<T> {
  const path = routed(target, local);
  if (method === "GET" || target.endsWith("access/unlock")) return once<T>(method, target, path, body);
  return whileAsking(() => once<T>(method, target, path, body), refusalOf, doorOf(path));
}

/** Reads that take a machine seconds. A browser keeps six connections to one address, so these leave some for the quick ones. */
const slow = /(^|\/)(doctor|t3\/(links|usage)|tools\/usage|accounts\/quotas)(\?|$)/;
const slowLane = lane(3);

function lane(width: number) {
  const queue: (() => void)[] = [];
  let busy = 0;
  return async <T>(work: () => Promise<T>) => {
    if (busy >= width) await new Promise<void>(go => queue.push(go));
    busy++;
    try { return await work(); } finally { busy--; queue.shift()?.(); }
  };
}

const once = <T>(method: "GET" | "POST", target: string, path: string, body?: unknown): Promise<T> =>
  method === "GET" && slow.test(path) ? slowLane(() => ask<T>(method, target, path, body)) : ask<T>(method, target, path, body);

async function ask<T>(method: "GET" | "POST", target: string, path: string, body?: unknown): Promise<T> {
  if (mocked) {
    const { mock } = await import("./mock");
    return mock(method, path, body) as Promise<T>;
  }
  const timeout = target === "setup" && method === "GET" ? 8_000 : method === "GET" ? 45_000 : 90_000;
  const signal = AbortSignal.timeout(timeout);
  try {
    const res = await fetch(`/api/${path}`, {
      method,
      headers: method === "POST" ? { "Content-Type": "application/json" } : undefined,
      body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
      credentials: "same-origin",
      signal,
    });
    if (!res.ok) throw await responseError(path, res);
    if (res.status === 204) return undefined as T;
    const data = res.headers.get("Content-Type")?.includes("application/json") ? await res.json() : undefined;
    if (data === undefined) throw new ApiError("The machine returned an unexpected response.", res.status);
    return data as T;
  } catch (error) {
    if (signal.aborted) {
      throw new ApiError(method === "GET" ? "The machine took too long to respond." : "The machine took too long to respond. Check its status before retrying.", 408);
    }
    throw error;
  }
}

/** Sends a file with its progress; the body is the file itself, so nothing is held in memory twice. */
function upload(path: string, file: File, signal: AbortSignal, progress: (sent: number) => void): Promise<{ name: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/${path}`);
    xhr.responseType = "json";
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = e => progress(e.loaded);
    xhr.onload = () => xhr.status === 200 ? resolve(xhr.response) : reject(new ApiError(xhr.response?.error?.message ?? `The upload failed (${xhr.status}).`, xhr.status, xhr.response?.access));
    xhr.onerror = () => reject(new Error("The connection broke off."));
    xhr.onabort = () => reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    if (signal.aborted) reject(new DOMException("Cancelled", "AbortError"));
    else xhr.send(file);
  });
}

async function post(path: string, body?: unknown, local?: boolean) {
  const result = await call<Done>("POST", path, body, local);
  void invalidateDashboard();
  return result;
}

async function mockUpload(file: File, signal: AbortSignal, progress: (sent: number) => void) {
  for (let i = 1; i <= 20; i++) {
    await new Promise(r => setTimeout(r, 90));
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    progress(file.size * i / 20);
  }
  return { name: file.name };
}

export const api = {
  overview: read<Overview>("overview", false, checkOverview),
  machines: read<Machines>("machines", false, checkMachines),
  localMachines: read<Machines>("machines", true, checkMachines),
  managedMachines: read<Machines>("machines/managed", false, checkMachines),
  localManagedMachines: read<Machines>("machines/managed", true, checkMachines),
  localOverview: read<Overview>("overview", true, checkOverview),
  doctor: read<Doctor>("doctor"),
  doctorOf: (machine: string | null) => read<Doctor>(queryPath("doctor", machine), true),
  skills: read<Skills>("skills"),
  keys: () => call<Keys>("GET", "keys"),

  sharedQuotas: read<QuotaSummary>("accounts/quotas"),
  /** Asks the holder to read every provider again now; it allows this once every 30 seconds. */
  freshQuotas: () => call<QuotaSummary>("GET", "accounts/quotas?fresh=1", undefined, true),
  /** Only a machine that can hold the accounts moves them; via names one when this machine can't. */
  handoff: (to: string, via: string | null = null) => post(queryPath("accounts/handoff", via), { to }, true),
  takeover: () => post("accounts/takeover"),
  restartProxy: () => post("accounts/restart"),
  makeMain: (machine: string, via: string | null = null) => post(queryPath("machines/main", via), { machine }, true),

  access: read<AccessState>("access"),
  localAccess: read<AccessState>("access", true),
  setAccessModes: (modes: Partial<Record<Capability, AccessMode>>) => post("access", { modes }, true),
  answerAccess: (id: string, allow: boolean) => post("access/answer", { id, allow }, true),
  forgetDevice: (device: string) => post("access/forget", { device }, true),
  /** Settles a machine's question before something that can't wait for one, such as a download. */
  askAccess: (machine: string | null, capability: Capability) => call<Done>("POST", queryPath("access/ask", machine), { capability }, true),
  unlockAccess: (machine: string | null, capability: Capability, password: string) =>
    call<Done>("POST", queryPath("access/unlock", machine), { capability, password }, true),

  filesOf: (machine: string | null, path: string) => read<FileListing>(queryPath("files", machine) + "?" + new URLSearchParams({ path }), true),
  downloadURL: (machine: string | null, path: string) => `/api/${queryPath("files/download", machine)}?${new URLSearchParams({ path })}`,
  upload: (machine: string | null, folder: string, file: File, signal: AbortSignal, progress: (sent: number) => void) => {
    if (mocked) return mockUpload(file, signal, progress);
    return upload(queryPath("files/upload", machine) + "?" + new URLSearchParams({ path: folder, name: file.name }), file, signal, progress);
  },

  setMode: (machine: string | null, name: string, auto: boolean) =>
    call<Done>("POST", queryPath("skills/mode", machine), { names: [name], manual: !auto }, true),
  removeSkills: (names: string[]) => post("skills/remove", { names }),
  restoreSkill: (name: string) => post("skills/restore", { name }),
  adoptSkills: (names: string[]) => post("skills/adopt", { names }),
  addSkills: (repo: string, names: string[], manual: boolean, privateCopy = false) =>
    post("skills/add", privateCopy ? { repo, names, manual, private: true } : { repo, names, manual }, privateCopy),
  setSkillSharing: (name: string, action: SkillSharingAction) => post("skills/sharing", { name, action }, true),
  syncSkills: () => post("skills/sync"),

  own: read<OwnState>("own"),
  setOwn: (providers: string[]) => post("own", { providers }),
  signIn: (provider: string) => call<SignIn>("POST", "own/signin", { provider }),
  signInStatus: (state: string) => call<SignInStatus>("GET", `own/signin?state=${encodeURIComponent(state)}`, undefined, true),
  signOut: (name: string) => post("own/signout", { name }),

  apps: read<App[]>("apps"),
  remote: read<RemoteState>("remote", true, checkRemote),
  /** A host's apps, from this machine's moonlight-web, which the dashboard serves at /remote/. */
  remoteApps: async (hostId: number): Promise<{ app_id: number; title: string }[]> => {
    if (mocked) return [{ app_id: 1, title: "Desktop" }, { app_id: 2, title: "Steam Big Picture" }];
    const res = await fetch(`/remote/api/apps?host_id=${hostId}`, { credentials: "same-origin", signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw await responseError("stream/apps", res);
    return ((await res.json()) as { apps: { app_id: number; title: string }[] }).apps;
  },
  /** Asks the machine behind a host to let this device stream it; the player connects right after. */
  openStream: (hostId: number) => call<Done>("POST", "remote/open", { host_id: hostId }, true),
  setRemoteClipboard: (hostId: number, text: string) => call<Done>("POST", "remote/clipboard/write", { host_id: hostId, text }, true),
  remoteClipboard: (hostId: number) => call<{ text: string }>("POST", "remote/clipboard", { host_id: hostId }, true),
  remoteSync: () => post("remote/sync", {}, true),
  remoteSetup: () => post("remote/setup", {}, true),
  /** Confirms the PIN Moonlight shows on machine's Sunshine (null: this machine). */
  sunshinePin: (machine: string | null, pin: string) =>
    post(machine ? `remote/${encodeURIComponent(machine)}/sunshine/pin` : "sunshine/pin", { pin }, true),
  jobsOf: (machine: string | null) => read<JobRecord[]>(queryPath("activity/jobs", machine), true),
  actionsOf: (machine: string | null) => read<ActivityEntry[]>(queryPath("activity", machine), true),
  jobHistory: read<JobRecord[]>("activity/jobs"),
  healthHistory: read<HealthObservation[]>("machines/history"),
  recentActivity: read<ActivityEntry[]>("activity"),
  /** A machine's specs and load: this one, or another by name, whichever dashboard is shown. */
  statsOf: (machine: string | null) => read<Stats>(queryPath("stats", machine), true, fillStats),
  /** The same with every program, for the page that lists them; an older spillup answers with its busiest. */
  processesOf: (machine: string | null) => read<Stats>(queryPath("stats", machine) + "?processes=all", true, fillStats),
  processOf: async (machine: string | null, pid: number) => {
    if (machine) await call<Done>("POST", queryPath("access/ask", machine), { capability: "control" }, true);
    return call<ProcessDetail>("GET", queryPath("processes/detail", machine) + `?pid=${pid}`, undefined, true);
  },
  wake: (machine: string) => call<Done>("POST", "machines/wake", { machine }, true),
  setDeviceHTTPS: (on: boolean) => post("settings/https", { on }, true),
  power: (machine: string | null, action: PowerAction) => call<Done>("POST", queryPath("power", machine), { action }, true),
  /** Asks a program on machine (null: this one) to quit, or with force ends it. */
  endProcess: (machine: string | null, pid: number, force: boolean) =>
    post(machine ? `remote/${encodeURIComponent(machine)}/processes/end` : "processes/end", { pid, force }, true),
  proxyLogins: read<LoginStatus>("proxy/logins"),
  t3: read<T3State>("t3", false, (data, previous) => {
    if (data.installed && data.problem && !data.linked && previous?.linked) throw new Error(data.problem);
  }),
  t3PhonesOf: (machine: string | null) => read<T3Phones>(queryPath("t3/phones", machine), true),
  t3Of: (machine: string | null) => read<T3State>(queryPath("t3", machine), true),
  t3LinksOf: (machine: string | null) => read<T3Links>(queryPath("t3/links", machine), true),
  t3PairOn: (machine: string | null, label: string, minutes: number) =>
    call<T3Code>("POST", queryPath("t3/pair", machine), { label, minutes }, true),
  t3CodeWaiting: (machine: string | null, id: string) =>
    call<{ waiting: boolean }>("GET", queryPath(`t3/pair/${encodeURIComponent(id)}`, machine), undefined, true),
  t3Revoke: (machine: string | null, id: string) => post(queryPath("t3/revoke", machine), { id }, true),
  t3Unlink: (machine: string | null, environment_id: string) => post(queryPath("t3/unlink", machine), { environment_id }, true),
  t3StartupOn: (machine: string | null, startup: T3Startup) => post(queryPath("t3/startup", machine), { startup }, true),
  t3UsageOf: (machine: string | null, days: number) =>
    read<T3Usage>(queryPath("t3/usage", machine) + "?" + new URLSearchParams({ days: String(days), zone: Intl.DateTimeFormat().resolvedOptions().timeZone }), true),
  toolUseOf: (machine: string | null, days: number) => read<ToolUse>(queryPath("tools/usage", machine) + `?days=${days}`, true),
  t3SetupOn: (machine: string | null) => post(queryPath("t3/setup", machine), {}, true),
  t3Desktop: (machine: string) => call<{link: string}>("POST", "t3/desktop", { machine }, true),
  t3Sync: () => post("t3/sync"),
  scan: () => call<Device[]>("GET", "machines/scan"),
  setHubOnly: (hub_only: boolean) => post("accounts/mode", { hub_only }),
  fix: (fix: string) => post("fix", { fix }),
  setup: (name: string, role: string) => post("setup", { name, role }),
  setupPreview: (name: string, role: string) => call<SetupPreview>("GET", "setup/preview?" + new URLSearchParams({ name, role }), undefined, true),
  setupProgress: () => call<SetupProgress>("GET", "setup", undefined, true),
  answerSetup: (password: string, cancel = false) => post("setup/answer", { password, cancel }),
  update: read<UpdateState>("update"),
  rolloutPlan: () => call<FleetPreview>("GET", "update/fleet", undefined, true),
  updateProgress: read<UpdateProgress>("update/progress"),
  startUpdate: (t3 = false) => post("update", { t3 }),
  setAutoUpdate: (machine: string | null, auto: boolean) => call<Done>("POST", queryPath("update/auto", machine), { auto }, true),
  restart: () => post("restart"),
  updateSystem: () => post("update/system"),
  setAccess: (device_access: boolean, terminals: boolean) => post("settings/access", { device_access, terminals }),

  ssh: read<SSHState>("ssh"),
  sshEnable: (on: boolean) => post("ssh/enable", { on }),
  sshSync: () => post("ssh/sync"),

  terminalOn: (machine: string | null) => {
    const path = (endpoint: string) => queryPath(endpoint, machine);
    return {
      start: (cols: number, rows: number) => call<{ id: string }>("POST", path("term"), { cols, rows }, true),
      output: async (id: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array>> => {
        const endpoint = path(`term/${encodeURIComponent(id)}/out`);
        const res = await fetch(`/api/${endpoint}`, { credentials: "same-origin", signal });
        if (!res.ok || !res.body) throw await responseError(endpoint, res);
        return res.body;
      },
      input: (id: string, data: string) => call<void>("POST", path(`term/${encodeURIComponent(id)}/in`), { data }, true),
      resize: (id: string, cols: number, rows: number) => call<void>("POST", path(`term/${encodeURIComponent(id)}/size`), { cols, rows }, true),
      close: (id: string) => call<void>("POST", path(`term/${encodeURIComponent(id)}/close`), {}, true),
    };
  },
};
