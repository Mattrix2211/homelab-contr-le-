export type Status = "online" | "degraded" | "warning" | "offline" | "unknown";
export type Role = "viewer" | "operator" | "admin";

export type ResourceState = "operational" | "degraded" | "down" | "stopped" | "maintenance" | "unavailable" | "unknown" | "not_configured" | "stale";
// Presented state computed by the server after authorisation (see backend engines/health/resourceState.ts).
export interface ResourceTimestamps { collectedAt: string; lastSuccessAt: string | null; lastSampleAt: string | null; lastChangeAt: string | null; lastConfirmedUpAt: string | null }
export interface StateFields { reasonCode?: string; confirmed?: boolean; timestamps?: ResourceTimestamps; state?: ResourceState; stateReason?: string; lastSeenAt?: string | null; expected?: "running" | "stopped" }

export interface HostStatus extends StateFields {
  id: string;
  name: string;
  role: string;
  ip: string;
  promInstance?: string;
  kind: "proxmox" | "truenas" | "standalone";
  status: Status;
  cpuPercent?: number;
  ramPercent?: number;
  tempC?: number;
  uptimeSeconds?: number;
  unavailableReason?: string;
}

export interface ServiceStatus extends StateFields {
  id: string;
  name: string;
  category: string;
  hostId: string;
  status: Status;
  cpuPercent?: number;
  ramMb?: number;
  uptimeSeconds?: number;
  critical: boolean;
  dependsOn?: string[];
  containerName?: string;
  unavailableReason?: string;
}

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  status: Status;
  state: string;
  health?: string;
  /** seconds since the CURRENT run began (Docker State.StartedAt); undefined = unknown, never derived from createdAt */
  uptimeSeconds?: number;
  startedAt?: string;
  restartCount?: number;
  /** a stopped leftover taken over by a running container (set by the server): not a failure, not counted as expected */
  replacedBy?: string;
  cpuPercent?: number;
  ramMb?: number;
  ramLimitMb?: number;
  ports: string[];
  createdAt: string;
  stack?: string;
  networks?: string[];
  volumes?: string[];
  /** set by the server when interrupting actions must not be offered (protected resource, or Squale cannot tell what it is yet) */
  guard?: { kind: "protected" | "blocked"; reason: string; mandatory: boolean };
}

export interface EventRow {
  id: string;
  category: "alert" | "system" | "action";
  severity: "info" | "warning" | "critical";
  source: string;
  message: string;
  metadata: string | null;
  active: number;
  created_at: string;
  resolved_at: string | null;
}

export interface AuditEntryRow {
  id: string;
  user_display_name: string;
  action: string;
  target: string;
  params: string | null;
  result: "success" | "error" | "denied";
  error: string | null;
  duration_ms: number | null;
  created_at: string;
}

export interface CurrentUser {
  id: string;
  email: string;
  role: Role;
  displayName: string;
  techScope: TechScope;
  /** full scope, or at least one granted resource: otherwise the Homelab does not exist for this account */
  techAccess?: boolean;
  /** may see the alerts of the resources explicitly granted (permission, off by default) */
  alertsView?: boolean;
}

export type TechScope = "all" | "restricted";
export type GrantLevel = "view" | "operate";
export type GrantResourceType = "host" | "service" | "container";
export interface ResourceGrant {
  resourceType: GrantResourceType;
  resourceId: string;
  level: GrantLevel;
}
export interface ManagedUser {
  id: string;
  email: string;
  role: Role;
  displayName: string;
  lastLoginAt: string | null;
  techScope: TechScope;
  alertsView?: boolean;
  grants: ResourceGrant[];
}

export interface ProxmoxGuest {
  vmid: number;
  name: string;
  type: "qemu" | "lxc";
  status: "running" | "stopped" | "paused" | "unknown";
  cpu: number;
  mem: number;
  maxmem: number;
  disk: number;
  maxdisk: number;
  uptime: number;
}

// --- TrueNAS / Storage ---------------------------------------------------

export interface Pool {
  id: number;
  name: string;
  healthy: boolean;
  usedBytes: number;
  totalBytes: number;
}

export interface Dataset {
  id: string;
  name: string;
  usedBytes: number;
  availableBytes: number;
  mountpoint: string | null;
}

export interface Disk {
  name: string;
  model: string | null;
  tempC: number | null;
  smartPassed: boolean | null;
}

export interface Snapshot {
  id: string;
  name: string;
  dataset: string;
  usedBytes: number;
  createdAt: string | null;
}

// --- Backups (section 12) -------------------------------------------------

export type BackupKind = "homeassistant" | "truenas-snapshot" | "custom";
export type BackupStatus = "success" | "error" | "running";

export interface Backup {
  id: string;
  label: string;
  kind: BackupKind;
  target_ref: string | null;
  trigger_url: string | null;
  last_run_at: string | null;
  last_status: BackupStatus | null;
  last_duration_ms: number | null;
  last_size_bytes: number | null;
  last_error: string | null;
  created_at: string;
}

// --- Network (sections 13-15) ---------------------------------------------

export interface AdGuardStats {
  numDnsQueries: number;
  numBlockedFiltering: number;
  blockedPercent: number;
  protectionEnabled: boolean;
  topClients: { name: string; count: number }[];
}

export interface NpmProxy {
  id: number;
  domainNames: string[];
  enabled: boolean;
  forwardHost: string;
  forwardPort: number;
  certificateId: number | null;
}

export interface NpmCertificate {
  id: number;
  niceName: string;
  domainNames: string[];
  expiresAt: string | null;
  provider: string;
}

export interface WireguardPeer {
  id: string;
  name: string;
  enabled: boolean;
  connected: boolean;
  lastHandshakeAt: string | null;
  transferRxBytes: number;
  transferTxBytes: number;
}

// --- Frigate (section 17) --------------------------------------------------

export interface FrigateCamera {
  name: string;
  online: boolean;
  detectionFps: number | null;
}

export interface FrigateEvent {
  id: string;
  camera: string;
  label: string;
  startTime: string;
  hasClip: boolean;
  hasSnapshot: boolean;
}

export interface FrigateStatus {
  available: boolean;
  cameras: FrigateCamera[];
  events: FrigateEvent[];
  cpuPercent: number | null;
  storageUsedBytes: number | null;
}

// --- Updates (section 39) --------------------------------------------------

export interface ContainerUpdateInfo {
  containerId: string;
  containerName: string;
  image: string;
  updateAvailable: boolean | null; // null = could not be determined
  checkedAt: string;
}

// --- Automation rules (section 44) -----------------------------------------

export type TriggerKind = "service_down" | "host_down";

export interface AutomationRule {
  id: string;
  name: string;
  trigger_kind: TriggerKind;
  trigger_target: string;
  trigger_minutes: number;
  action_key: string;
  action_target: string;
  cooldown_minutes: number;
  enabled: number;
  last_triggered_at: string | null;
  created_at: string;
}

// --- Notification channels (section 25) -------------------------------------

export type NotificationKind = "discord" | "homeassistant";

// --- Uptime Kuma (section 37) -----------------------------------------------

export interface UptimeKumaMonitor {
  name: string;
  up: boolean;
  status: "up" | "down" | "pending" | "maintenance";
  responseTimeMs: number | null;
}

export interface NotificationChannel {
  id: string;
  kind: NotificationKind;
  target: string;
  min_severity: "info" | "warning" | "critical";
  enabled: number;
  created_at: string;
}

// --- Anomaly detection (section 44) -----------------------------------------

export interface AnomalyInfo {
  hostId: string;
  hostName: string;
  metric: "cpu" | "ram";
  metricLabel: string;
  current: number;
  baselineMean: number;
  baselineStdDev: number;
  zScore: number;
  detectedAt: string;
}

export interface IntegrationField {
  key: string;
  label: string;
  kind: "url" | "text" | "secret" | "bool" | "select";
  options?: { value: string; label: string }[];
  required: boolean;
  help: string | null;
  value: string | boolean | null;
  secretSet?: boolean;
}
export interface IntegrationState {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
  source: "ui" | "env";
  fields: IntegrationField[];
  lastTest: { at: string; ok: boolean; message: string | null } | null;
}

export interface HouseholdModule {
  id: string;
  label: string;
  description: string;
  implemented: boolean;
  enabled: boolean;
  level: "none" | "read" | "write";
}
export interface HouseholdInfo {
  id: string;
  name: string;
  role: "owner" | "member";
  spaces: { id: string; kind: "common" | "private"; name: string }[];
  modules: HouseholdModule[];
}
export interface HouseholdMember {
  id: string;
  displayName: string;
  role: "owner" | "member";
  email?: string;
  permissions?: Record<string, "none" | "read" | "write">;
}

// Topology as served by the backend, ALREADY filtered for the current user (names, addresses and relations follow the grants).
export interface InfraLive { status: Status; state?: ResourceState; stateReason?: string; lastSeenAt?: string | null; cpuPercent?: number; ramPercent?: number; uptimeSeconds?: number }
export interface InfraNode {
  id: string; type: "host" | "service" | "device"; kind: string; name: string; icon: string | null; role: string; address: string;
  review: "proposed" | "accepted" | "hidden" | "archived"; expected: "running" | "stopped"; critical: boolean; parentId: string | null;
  contextOnly?: boolean; live: InfraLive;
  source?: "registry" | "discovered" | "manual"; groupName?: string | null; externalRef?: string | null; lastSeenAt?: string | null; firstSeenAt?: string;
  maintenanceUntil?: string | null; maintenanceReason?: string | null; duplicateOf?: string | null; meta?: Record<string, unknown>; layout?: { x: number; y: number } | null;
  /** where the state and the measures of this resource really come from (full-technical accounts only) */
  sources?: { id: "prometheus" | "proxmox" | "docker"; label: string }[];
  /** computed by the server from the review state and the absence history (full-technical accounts only) */
  lifecycle?: "discovered" | "proposed" | "confirmed" | "active" | "voluntary_stop" | "temporarily_absent" | "obsolete" | "archived";
}
export interface InfraEdge { id: string; from: string; to: string; kind: "depends_on" | "hosted_on" | "connected_to" }

// ---- B3-05c: incidents and probes
export interface IncidentMember { id: string; name: string; kind: string; firstDownAt: string; recoveredAt: string | null }
export interface Incident {
  id: string; kind: "outage" | "common-dependency" | "probe-disagreement"; status: "open" | "acknowledged" | "resolved"; severity: "warning" | "critical";
  rootNodeId: string | null; rootName: string | null; rootConfirmed: boolean; cause: string; openedAt: string; acknowledgedAt: string | null; acknowledgedBy: string | null;
  acknowledgedNote: string | null; resolvedAt: string | null; durationMs: number; members: IncidentMember[];
  /** downstream of a confirmed outage, state not measurable: affected, never declared failed (full-technical accounts only) */
  impacted?: { id: string; name: string; kind: string }[];
}
export interface IncidentTimelineEntry { at: string; kind: string; detail: string }
export interface IncidentOverview { open: number; acknowledged: number; critical: number; oldestOpenAt: string | null; lastResolved: { resolvedAt: string; durationMs: number } | null }
export interface ProbeInstance {
  id: string; label: string; vantage: "internal" | "independent"; available: boolean; error: string | null; checkedAt: string | null;
  counts: { up: number; down: number; pending: number; maintenance: number }; monitors: { name: string; status: "up" | "down" | "pending" | "maintenance"; responseTimeMs: number | null }[];
}
export interface ProbeDisagreement { nodeId: string; name: string; cause: string; views: { instanceId: string; label: string; vantage: "internal" | "independent"; monitor: string; status: string }[] }
export interface ProbesReport { configured: number; independentConfigured: boolean; instances: ProbeInstance[]; disagreements: ProbeDisagreement[] }
export interface AvailabilityReport { days: number; since: string; recordedSince: string | null; resources: { id: string; name: string; kind: string; observedFrom?: string; observedDays?: number; partialWindow?: boolean; observationEnded?: boolean; downMs: number; outages: number; availability: number | null; indeterminate?: boolean; voluntaryStop?: boolean; excludedMs?: number; observableMs?: number }[]; probes: { instanceId: string; label: string; monitor: string; availability: number | null; excludedMs?: number; resource?: string | null }[] }

// --- B3-05d administration -------------------------------------------------
export type PermissionKey = "logs.view" | "proxmox.actions";
export interface AdminMe { permissions: Record<PermissionKey, boolean>; proxmoxActionsEnabled: boolean }
export interface Protection { id: string; kind: "container" | "guest"; ref: string; label: string; reason: string; mandatory: boolean }
export interface SelfIdentityView { status: "identified" | "stack" | "unknown" | "no_inventory" | "not_containerised"; label: string; signals: string[]; protectedNames: string[]; stacks: string[]; advice: string | null; hostGuestKnown: boolean }
export interface AdminOverview {
  identity?: SelfIdentityView;
  permissions: { key: PermissionKey; label: string; defaults: Record<string, boolean> }[];
  users: { id: string; name: string; role: "viewer" | "operator" | "admin"; permissions: Record<PermissionKey, boolean> }[];
  protections: Protection[];
  maintenance: { id: string; name: string; kind: string; until: string; reason: string | null }[];
  voluntary: { id: string; name: string; kind: string }[];
  settings: { proxmoxActionsEnabled: boolean };
  containers: { id: string; name: string }[];
}
export interface AdminChange { id: string; at: string; by: string; action: string; target: string; result: "success" | "denied" | "error"; error: string | null }

// --- Capacity (mirrors backend/src/engines/capacity.ts + capacityMath.ts) ---
export interface CapacityThresholds { diskWarnPercent: number; diskCritPercent: number; forecastWarnDays: number; minHistoryDays: number }
export interface CapacityForecast {
  kind: "insufficient_history" | "stable" | "shrinking" | "growing" | "unreliable" | "rotating" | "unavailable";
  historyDays: number; points: number; slopePerDay: number | null; daysToFull: number | null;
  daysToFullRange: [number | null, number | null] | null; confidence: "faible" | "moyenne" | "correcte" | null; r2: number | null; note: string;
}
export interface CapacityTrend { recentAvg: number; priorAvg: number; delta: number; abnormal: boolean }
export interface CapacityView {
  checkedAt: string; thresholds: CapacityThresholds; available: boolean; reason: string | null;
  disks: { hostId: string; hostName: string; mountpoint: string; layer?: { kind: string; label: string; device: string; fstype: string }; alsoMountedAt?: string[]; sizeBytes?: number | null; usedBytes?: number | null; availBytes?: number | null; source?: string; usedPercent: number | null; forecast: CapacityForecast; trend: CapacityTrend | null; level: "ok" | "warning" | "critical"; freshness: "live" | "historical"; lastSampleAt: string | null; voluntaryStop: boolean }[];
  unmeasured: { hostId: string; hostName: string; reason: string; code: "no_target" | "target_down" | "voluntary_stop" | "no_series" | "unreadable" | "stale" }[];
  hostTrends: { hostId: string; hostName: string; metric: "cpu" | "ram"; trend: CapacityTrend }[];
  topCpu: { source: "cadvisor" | "agent" | "none"; items: { name: string; value: number }[] };
  topRam: { source: "cadvisor" | "agent" | "none"; items: { name: string; value: number }[] };
  topStorage: { measurable: false; reason: string };
}
