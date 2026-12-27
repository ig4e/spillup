// Mirrors internal/webui/wire.go and internal/api (snake_case on the wire).

export type Hold = "hub" | "standby" | "never";

export type PeerState = "offline" | "silent" | "standing" | "synced" | "starting" | "leading";

export interface Peer {
  name: string;
  hold: Hold;
  state: PeerState;
  epoch: number;
  offline_for: number; // nanoseconds
  may_have_led: boolean;
}

export interface Account {
  name: string;
  type?: string;
  refreshed: string;
}

export type Capability = "dashboard" | "control" | "terminal" | "files" | "desktop" | "clipboard";
export type AccessMode = "trust" | "local" | "once" | "always" | "off";

export interface AccessState {
  machine: string;
  modes: Record<Capability, AccessMode>;
  waiting: { id: string; device: string; capability: Capability; asked: string }[];
  remembered: { device: string; capability: Capability; since: string }[];
  editable: boolean;
}

export interface FileEntry {
  name: string;
  folder?: boolean;
  size?: number;
  modified: string;
}

export interface FileListing {
  path: string;
  entries: FileEntry[];
  more?: number;
}

export type T3Startup = "service" | "app" | "off";

/** T3 Code's own count of what agents used on one machine. */
export interface T3Usage {
  buckets: { day: string; provider: string; model: string; input: number; cached: number; written: number; output: number; cost_usd: number; sessions: number; requests: number }[];
  incomplete?: string[];
  refreshing?: boolean;
  sources: string[];
}

export interface ToolUse {
  days: Record<string, { tools: Record<string, number>; servers: Record<string, number> }>;
  updated: string;
  reading: boolean;
  progress: number;
}

export interface CheckAction {
  kind: "run" | "repair" | "open" | "page";
  label: string;
  target?: string;
}

export interface T3Client {
  id: string;
  kind: "phone" | "tablet" | "desktop" | "agents";
  label?: string;
  os?: string;
  device?: string;
  connected?: boolean;
  since: string;
  last_used?: string;
  expires: string;
}

export interface T3Link {
  environment_id: string;
  label: string;
  device?: string;
  urls: string[];
  access: string;
  status: string;
  last_used?: string;
  expires: string;
}

export interface T3Links {
  clients: T3Client[];
  links: T3Link[];
  codes: { id: string; label?: string; expires: string }[];
}

export interface T3Code {
  code: string;
  id?: string;
  expires?: string;
}

export interface Report {
  name: string;
  hold: Hold;
  version: string;
  leading: boolean;
  starting?: boolean;
  epoch: number;
  leader: string;
  leader_addr?: string;
  synced?: { epoch: number; seconds_ago: number };
  proxy_running: boolean;
  managed_proxy_port?: number;
  waiting?: string;
  recovering?: boolean;
  in_flight?: number;
  accounts?: Account[];
  peers?: Peer[];
  own?: string[];
  own_running?: boolean;
  hub_only?: boolean;
}

export interface Overview {
  installed: boolean;
  name: string;
  hold: Hold;
  os: string;
  version: string;
  can_manage: boolean;
  service?: Report;
  service_problem?: string;
  settings: {
    port: number;
    proxy_port: number;
    failover_after_seconds: number;
    auto_failback: boolean;
    library?: string;
    device_access?: boolean;
    terminals?: boolean;
    device_url?: string;
  device_https?: boolean;
  can_secure?: boolean;
  };
  router_url: string;
  dashboard_url?: string;
}

export interface Machine {
  yours?: boolean;
  terminals?: boolean;
  name: string;
  dns_name?: string;
  ip?: string;
  ipv6?: string;
  os?: string;
  online: boolean;
  last_seen?: string;
  key_expiry?: string;
  expired?: boolean;
  is_self?: boolean;
  hold?: Hold;
  state?: PeerState;
  leading?: boolean;
  /** It is off, and another machine can wake it. */
  can_wake?: boolean;
}

export interface Machines {
  machines: Machine[];
  problem?: string;
}

export type Level = "ok" | "warn" | "fail";

export interface Doctor {
  sections: { title: string; checks: { id?: string; level: Level; label: string; fix?: string; action?: CheckAction }[] }[];
  failures: number;
}

export type SkillSharingAction = "private" | "resume" | "publish";

export interface SharedSkill {
  private?: boolean;
  shared_available?: boolean;
  path?: string;
  name: string;
  source: string;
  mode: "auto" | "manual";
  installed: boolean;
  description_chars: number;
  agents: string[];
}

export interface LocalSkill {
  name: string;
  agent_own: boolean;
  agents: string[];
  path?: string;
}

export interface RemovedSkill {
  name: string;
  was: string;
  removed: string;
}

export interface Skills {
  sharing_available?: boolean;
  library: string;
  token_estimate: number;
  shared: SharedSkill[];
  only_here: LocalSkill[];
  removed: RemovedSkill[];
  clashes?: { name: string; folders: string[] }[];
}

export interface Keys {
  api_key: string;
  management_password?: string;
}

export interface Done {
  message: string;
}

export interface ProviderInfo {
  id: string;
  name: string;
  sign_in: boolean;
}

export interface OwnState {
  providers: string[];
  available: ProviderInfo[];
  running: boolean;
  logins: Account[];
}

export interface App {
  id: string;
  name: string;
  installed: boolean;
}

export interface LoginState {
  name: string;
  status: string;
  status_message: string;
  unavailable: boolean;
  disabled: boolean;
}

export interface LoginStatus {
  logins: LoginState[];
  problem?: string;
}

export interface T3State {
  installed: boolean;
  app: boolean;
  network_access?: boolean;
  awaits_restart?: boolean;
  address?: string;
  port?: number;
  environment_id?: string;
  linked?: string;
  linking_on?: boolean;
  startup?: T3Startup;
  has_app?: boolean;
  problem?: string;
}

export interface T3Phones {
  phones: { name?: string; kind: "phone" | "tablet"; count: number }[];
}

export interface UpdateState {
  current: string;
  latest?: string;
  auto: boolean;
  t3?: boolean;
  system?: string[];
  system_managed?: boolean;
}

export interface UpdateProgress {
  phase?: string;
  step?: number;
  total?: number;
  /** How much of a download is here, 0 to 1. */
  part?: number;
  running: boolean;
  done: boolean;
  failed?: string[];
  version?: string;
}

export interface SignIn {
  url: string;
  state: string;
}

export interface SignInStatus {
  status: "ok" | "wait" | "error";
  error?: string;
}

export interface Device {
  name: string;
  ip: string;
  os?: string;
  online: boolean;
  yours: boolean;
  spillup: boolean;
  hold?: Hold;
}

export interface HealthObservation {
  machine: string;
  check: string;
  state: string;
  since: string;
  last: string;
}

export interface JobRecord {
  action_id?: string;
  started: string;
  updated: string;
  task: string;
  state: "running" | "failed" | "timed out" | "completed" | "interrupted";
  step?: number;
  total?: number;
}

export interface ActivityEntry {
  id?: string;
  at: string;
  action: string;
  origin: string;
  status: number;
  elapsed_ms: number;
}

export interface SetupProgress {
  task?: string;
  phase?: string;
  step?: number;
  total?: number;
  elapsed_seconds?: number;
  quiet_seconds?: number;
  running: boolean;
  done: boolean;
  failed?: string;
  log: string[];
  prompt?: string;
}

export interface Specs {
  hostname: string;
  os: string;
  arch: string;
  cpu_model?: string;
  cores: number;
  mem_total: number;
  disk_total?: number;
  swap_total?: number;
  user?: string;
}

export interface Sample {
  at: string;
  cpu: number;
  cpu_system?: number;
  cpu_user?: number;
  cached?: number;
  packets_in?: number;
  packets_out?: number;
  disk_read?: number;
  disk_written?: number;
  mem_used: number;
  disk_used?: number;
  swap_used?: number;
  /** The processor's, in °C. */
  temp?: number;
  read_rate?: number;
  write_rate?: number;
  load1?: number;
  rx_rate: number;
  tx_rate: number;
  rx_total: number;
  tx_total: number;
  uptime: number;
}

export interface Process {
  pid: number;
  name: string;
  cpu: number;
  mem: number;
  threads?: number;
  /** Processor time since it started, in seconds. */
  time?: number;
  user?: string;
  read?: number;
  written?: number;
}
export interface NetworkLink {
  name: string;
  rx: number;
  tx: number;
  rx_rate: number;
  tx_rate: number;
}
export interface ProcessDetail {
  pid: number;
  name: string;
  user?: string;
  command?: string;
  path?: string;
  started?: string;
  parent?: number;
  parent_name?: string;
  threads?: number;
}
export type PowerAction = "lock" | "sleep" | "restart" | "shutdown";

export interface Stats {
  specs: Specs;
  now: Sample;
  history: Sample[];
  processes: Process[];
  process_count: number;
  cores?: number[];
  threads?: number;
  links?: NetworkLink[];
  battery?: { percent: number; charging?: boolean };
  volumes?: { name: string; used: number; total: number }[];
}

export interface RemoteHost {
  id: number;
  name: string;
  machine?: string;
  paired: boolean;
  state?: string;
}

export interface RemoteState {
  sunshine_installed: boolean;
  sunshine_running: boolean;
  moonlight_installed: boolean;
  web_installed: boolean;
  web_running: boolean;
  problem?: string;
  hosts: RemoteHost[];
}

export interface SSHState {
  server: "tailscale" | "openssh";
  on: boolean;
  user: string;
  address?: string;
  key?: string;
  hosts: string[];
  problem?: string;
}

export interface SetupPreview {
  name: string;
  role: Hold;
  changes: { action: string; target: string; detail: string }[];
  deferred: string;
}

export interface QuotaWindow {
  label: string;
  used_percent: number;
  resets_at?: string;
  limited?: boolean;
}

/** Money or credits beyond the plan's windows; unit is an ISO currency, "credits" or "resets". */
export interface QuotaCredit {
  label: string;
  unit: string;
  used?: number;
  limit?: number;
  balance?: number;
  note?: string;
}

export interface QuotaAccount {
  provider: string;
  state: "ready" | "sign-in" | "limited" | "disabled" | "unavailable" | "unknown";
  observed_at?: string;
  usage_status?: "refused" | "rate-limited" | "unavailable";
  plan?: string;
  windows?: QuotaWindow[];
  models?: QuotaWindow[];
  credits?: QuotaCredit[];
  shares?: { label: string; percent: number }[];
}

export interface QuotaSummary {
  checked_at: string;
  accounts: QuotaAccount[];
}

export interface FleetPreview {
  output: string;
  problem?: string;
}
