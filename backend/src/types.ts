import type { Role, UserRow, SessionRow } from "./db/repo.js";

export type { Role };

export interface AuthContext {
  user: Pick<UserRow, "id" | "email" | "role" | "display_name" | "tech_scope" | "alerts_view">;
  session: SessionRow;
}

declare global {

  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export type Status = "online" | "degraded" | "warning" | "offline" | "unknown";
// WHY a resource has no usable value (set where the status is built, never guessed from a message).
// The five dates that must not be confused: end of the last collection cycle, last successful request, last real measure
// (sample time, null when the source does not give it), last state change, last confirmation that the resource is up.
export interface ResourceTimestamps { collectedAt: string; lastSuccessAt: string | null; lastSampleAt: string | null; lastChangeAt: string | null; lastConfirmedUpAt: string | null }
export type ReasonCode = "not_configured" | "unreachable" | "no_data" | "unconfirmed";
// Presented state of a resource (computed server-side, after authorization filtering).
export type ResourceState = "operational" | "degraded" | "down" | "stopped" | "maintenance" | "unavailable" | "unknown" | "not_configured" | "stale";
// Basis of an "online" status: a live query answered now (the measure IS fresh), or a value read from Prometheus whose sample time is unknown.
export type Freshness = "live" | "unverified";

export interface HostStatus {
  id: string;
  name: string;
  role: string;
  ip: string;
  promInstance?: string; // Prometheus `instance` label for this host's node_exporter
  kind: "proxmox" | "truenas" | "standalone";
  status: Status;
  cpuPercent?: number;
  ramPercent?: number;
  tempC?: number;
  uptimeSeconds?: number;
  dataAge?: number; // ms since last successful sync, if stale
  unavailableReason?: string;
  reasonCode?: ReasonCode;
  freshness?: Freshness;
  confirmed?: boolean;        // false: online but freshness not verifiable (never "fully confirmed")
  timestamps?: ResourceTimestamps;
  state?: ResourceState;      // presented state (see engines/health/resourceState.ts)
  stateReason?: string;
  lastSeenAt?: string | null; // last time the resource was seen online
  expected?: "running" | "stopped";
}

export interface ServiceStatus {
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
  externalUrl?: string;
  containerName?: string;
  unavailableReason?: string;
  reasonCode?: ReasonCode;
  freshness?: Freshness;
  confirmed?: boolean;        // false: online but freshness not verifiable (never "fully confirmed")
  timestamps?: ResourceTimestamps;
  state?: ResourceState;      // presented state (see engines/health/resourceState.ts)
  stateReason?: string;
  lastSeenAt?: string | null; // last time the resource was seen online
  expected?: "running" | "stopped";
}

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  status: Status;
  state: string;
  health?: string;
  /** seconds since the CURRENT run began (Docker State.StartedAt) — never derived from createdAt; undefined = unknown */
  uptimeSeconds?: number;
  /** when the current run began (Docker State.StartedAt) */
  startedAt?: string;
  restartCount?: number;
  cpuPercent?: number;
  ramMb?: number;
  ramLimitMb?: number;
  ports: string[];
  /** set server-side on a STOPPED leftover that a running container took over (rename, recreation, update): not a failure, not counted as expected */
  replacedBy?: string;
  /** when the container was created (a recreation resets it; a restart does not) */
  createdAt: string;
  /** Docker Compose project (label com.docker.compose.project) when the agent reports it */
  stack?: string;
  /** Compose service name (label com.docker.compose.service): stable across container recreation, unlike the container name / id */
  composeService?: string;
  networks?: string[];
  volumes?: string[];
  /** value of the com.squale.role label (Squale's own services) — set by the agent */
  squaleRole?: string;
  /** true on the agent's own container */
  self?: boolean;
  /** why interrupting actions are not offered on this container (computed by the backend, never by the browser) */
  guard?: ContainerGuard;
}
export interface ContainerGuard {
  /** protected: this very container is protected; blocked: every interrupting action is refused for now (identity or inventory unknown) */
  kind: "protected" | "blocked";
  reason: string;
  mandatory: boolean;
}
