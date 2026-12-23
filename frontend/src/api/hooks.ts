import { useEffect } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { api } from "./client";
import type {
  AdminChange,
  AdminMe,
  AdminOverview,
  PermissionKey,
  Protection,
  InfraEdge, InfraNode,
  Incident, IncidentOverview, IncidentTimelineEntry, ProbesReport, ProbeInstance, AvailabilityReport,
  Role,
  TechScope,
  ResourceGrant,
  ManagedUser,
  IntegrationState,
  HouseholdInfo,
  HouseholdMember,
  HostStatus,
  ServiceStatus,
  ContainerInfo,
  EventRow,
  AuditEntryRow,
  ProxmoxGuest,
  Pool,
  Dataset,
  Disk,
  Snapshot,
  Backup,
  BackupKind,
  AdGuardStats,
  NpmProxy,
  NpmCertificate,
  WireguardPeer,
  FrigateStatus,
  ContainerUpdateInfo,
  AutomationRule,
  TriggerKind,
  NotificationChannel,
  NotificationKind,
  UptimeKumaMonitor,
  AnomalyInfo,
  CapacityThresholds,
  CapacityView,
} from "./types";

/** A response that took longer than a newer WebSocket push must not put an OLDER observation back: keep whichever is more recent. */
export function newest<T extends { generatedAt?: string }>(cur: T | undefined, next: T): T {
  return cur?.generatedAt && next.generatedAt && Date.parse(cur.generatedAt) > Date.parse(next.generatedAt) ? cur : next;
}

export function useHosts() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["hosts"],
    queryFn: async () => newest(qc.getQueryData<{ hosts: HostStatus[]; generatedAt: string }>(["hosts"]), await api.get<{ hosts: HostStatus[]; generatedAt: string }>("/hosts")),
    refetchInterval: 15_000,
  });
}

export function useHost(id: string | undefined) {
  return useQuery({
    queryKey: ["hosts", id],
    queryFn: () => api.get<{ host: HostStatus; services: ServiceStatus[] }>(`/hosts/${id}`),
    enabled: !!id,
    refetchInterval: 15_000,
  });
}

export function useServices() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["services"],
    queryFn: async () => newest(qc.getQueryData<{ services: ServiceStatus[]; generatedAt: string }>(["services"]), await api.get<{ services: ServiceStatus[]; generatedAt: string }>("/services")),
    refetchInterval: 15_000,
  });
}

export function useContainers() {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["containers"],
    queryFn: async () => newest(qc.getQueryData<{ containers: ContainerInfo[]; generatedAt: string }>(["containers"]), await api.get<{ containers: ContainerInfo[]; generatedAt: string }>("/containers")),
    refetchInterval: 15_000,
  });
}

export function useContainerLogs(id: string | undefined) {
  return useQuery({
    queryKey: ["containers", id, "logs"],
    queryFn: () => api.get<{ logs: string }>(`/containers/${id}/logs?tail=300`),
    enabled: !!id,
  });
}

export function useContainerAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: string }) =>
      api.post(`/containers/${id}/actions`, { action }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["containers"] });
      qc.invalidateQueries({ queryKey: ["services"] });
    },
  });
}

export function useEvents(limit = 200) {
  return useQuery({
    queryKey: ["events", limit],
    queryFn: () => api.get<{ events: EventRow[] }>(`/events?limit=${limit}`),
    refetchInterval: 15_000,
  });
}

export function useAlerts() {
  return useQuery({
    queryKey: ["alerts"],
    queryFn: () => api.get<{ alerts: EventRow[] }>("/events/alerts"),
    // critical before warnings everywhere (home, cockpit, custom widgets); stable inside a severity
    select: (d) => ({ ...d, alerts: [...d.alerts].sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical")) }),
    refetchInterval: 10_000,
  });
}

export function useAuditLog(enabled: boolean) {
  return useQuery({
    queryKey: ["audit"],
    queryFn: () => api.get<{ entries: AuditEntryRow[] }>("/events/audit"),
    enabled,
    refetchInterval: 20_000,
  });
}

export function useProxmoxGuests(enabled = true) {
  return useQuery({
    queryKey: ["proxmox", "guests"],
    queryFn: () => api.get<{ guests: ProxmoxGuest[] }>("/proxmox/guests"),
    refetchInterval: 15_000,
    enabled,
  });
}
// Topology (nodes + relations + live state), filtered server-side for the signed-in user.
export function useInfra() {
  return useQuery({
    queryKey: ["infra"],
    queryFn: () => api.get<{ nodes: InfraNode[]; edges: InfraEdge[]; generatedAt: string; canManage: boolean }>("/infra"),
    refetchInterval: 15_000,
  });
}

export type InfraPatch = Partial<{ name: string; role: string; address: string; kind: string; groupName: string | null; critical: boolean; parentId: string | null;
  expected: "running" | "stopped"; maintenanceUntil: string | null; maintenanceReason: string | null; review: "accepted" | "hidden" | "archived"; layout: { x: number; y: number } | null }>;
export function usePatchInfraNode() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, patch }: { id: string; patch: InfraPatch }) => api.patch(`/infra/nodes/${encodeURIComponent(id)}`, patch), onSuccess: () => qc.invalidateQueries({ queryKey: ["infra"] }) });
}
export function useCreateInfraNode() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (b: { type: "host" | "service" | "device"; kind: string; name: string; role?: string; address?: string; parentId?: string | null; groupName?: string | null }) => api.post<{ id: string }>("/infra/nodes", b), onSuccess: () => qc.invalidateQueries({ queryKey: ["infra"] }) });
}
export function useMergeInfraNode() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, into }: { id: string; into: string }) => api.post(`/infra/nodes/${encodeURIComponent(id)}/merge`, { into }), onSuccess: () => qc.invalidateQueries({ queryKey: ["infra"] }) });
}
export function useInfraDiscover() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.post<{ proposed: number; refreshed: number; matched: number }>("/infra/discover"), onSuccess: () => qc.invalidateQueries({ queryKey: ["infra"] }) });
}

export interface SeriesResponse {
  kind: "host" | "container"; available: boolean; reason?: string; period: string; stepSeconds: number; generatedAt: string;
  series: { key: string; label: string; unit: import("../lib/series").Unit; points: { t: number; v: number }[]; compare?: { t: number; v: number }[];
    stats: { min: number; max: number; avg: number; last: number } | null; lastSampleAt: string | null; ageSeconds: number | null; stale: boolean }[];
}
// One request per resource + period; the server caches and shares the Prometheus calls. Slow periods refresh slowly.
export function useInfraSeries(id: string, period: string, compare: boolean, enabled: boolean) {
  return useQuery({
    queryKey: ["infra", "series", id, period, compare],
    queryFn: () => api.get<SeriesResponse>(`/infra/${encodeURIComponent(id)}/series?period=${period}${compare ? "&compare=1" : ""}`),
    enabled, retry: false, placeholderData: (prev) => prev,
    refetchInterval: period === "1h" ? 30_000 : period === "6h" ? 60_000 : 300_000,
  });
}

export interface DockerSummaryData { total: number; running: number; stopped: number; degraded: number; restarting: number; paused: number; unhealthy: number }
export interface AbnormalContainer { id: string; name: string; reason: "ram_near_limit" | "cpu_high" | "restarting" | "unhealthy" | "stopped_unexpectedly"; detail: string }
// The summary is computed server-side from what THIS account may see; every widget that needs it shares this one query.
export function useDockerSummary() {
  return useQuery({ queryKey: ["containers", "summary"], queryFn: () => api.get<{ summary: DockerSummaryData; abnormal: AbnormalContainer[]; thresholds: { ramOfLimitPercent: number; cpuPercent: number }; generatedAt: string }>("/containers/summary"), refetchInterval: 15_000 });
}
export interface DockerUsageData { images: { count: number; sizeBytes: number; unusedCount: number; reclaimableBytes: number; unused: { id: string; tags: string[]; sizeBytes: number }[] }; buildCache: { count: number; sizeBytes: number; reclaimableBytes: number }; volumes: { count: number; sizeBytes: number; unusedCount: number; reclaimableBytes: number }; measuredAt: string }
export function useDockerUsage(enabled = true) {
  return useQuery({ queryKey: ["containers", "usage"], queryFn: () => api.get<{ available: boolean; reason?: string; usage?: DockerUsageData; note?: string }>("/containers/usage"), enabled, retry: false, refetchInterval: 300_000 });
}
export interface ContainerDetailData { restartCount: number; restartPolicy?: string; startedAt: string | null; finishedAt: string | null; exitCode: number | null; oomKilled: boolean; health: { status: string; failingStreak: number; lastCheckAt: string | null } | null; image: string; imageId: string; memoryLimitMb: number | null; cpuLimitCores: number | null; mounts?: { type: string; name: string | null; destination: string; rw: boolean }[]; networks?: { name: string; ip: string | null }[]; ports?: string[] }
export function useContainerDetail(ref: string | undefined) {
  return useQuery({ queryKey: ["containers", "detail", ref], queryFn: () => api.get<{ available: boolean; reason?: string; detail?: ContainerDetailData }>(`/containers/${encodeURIComponent(ref!)}/detail`), enabled: !!ref, retry: false, refetchInterval: 60_000 });
}
type Sec<T> = { ok: true; items: T[] } | { ok: false; error: string };
export interface ProxmoxOverview {
  available: boolean; reason?: string; generatedAt?: string;
  node?: { status: string; uptime: number; cpu: number; memory: { used: number; total: number }; rootfs: { used: number; total: number } } | null;
  guests?: { vmid: number; name: string; type: "qemu" | "lxc"; status: string; lock: string | null; uptime: number; allocated: { memBytes: number | null; diskBytes: number | null }; consumed: { cpuPercent: number; memBytes: number; diskBytes: number }; snapshots: number | null; backupsKnown: boolean; lastBackupAt: string | null }[];
  storages?: Sec<{ id: string; type: string; content: string[]; usedBytes: number | null; totalBytes: number | null; active: boolean; shared: boolean }>;
  backups?: { ok: true; count: number } | { ok: false; error: string };
  tasks?: Sec<{ upid: string; type: string; id: string; user: string; status: string | null; startedAt: string | null; endedAt: string | null; failed: boolean }>;
}
export function useProxmoxOverview(enabled = true) {
  return useQuery({ queryKey: ["proxmox", "overview"], queryFn: () => api.get<ProxmoxOverview>("/proxmox/overview"), enabled, retry: false, refetchInterval: 60_000 });
}

export function useGuestAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ vmid, type, action }: { vmid: number; type: "qemu" | "lxc"; action: string }) =>
      api.post(`/proxmox/guests/${vmid}/actions`, { type, action }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["proxmox", "guests"] }),
  });
}

export function useSearch(query: string) {
  return useQuery({
    queryKey: ["search", query],
    queryFn: () =>
      api.get<{ hosts: HostStatus[]; services: ServiceStatus[]; containers: ContainerInfo[]; pages: { id: string; label: string; path: string }[] }>(
        `/search?q=${encodeURIComponent(query)}`
      ),
    enabled: query.trim().length > 0,
  });
}

// --- TrueNAS / Storage -----------------------------------------------------

export function useTruenasAvailable() {
  return useQuery({
    queryKey: ["truenas", "available"],
    queryFn: () => api.get<{ available: boolean }>("/truenas/available"),
    staleTime: 60_000,
  });
}

export function usePools() {
  return useQuery({
    queryKey: ["truenas", "pools"],
    queryFn: () => api.get<{ pools: Pool[] }>("/truenas/pools"),
    refetchInterval: 30_000,
  });
}

export function useDatasets() {
  return useQuery({
    queryKey: ["truenas", "datasets"],
    queryFn: () => api.get<{ datasets: Dataset[] }>("/truenas/datasets"),
    refetchInterval: 60_000,
  });
}

export function useDisks() {
  return useQuery({
    queryKey: ["truenas", "disks"],
    queryFn: () => api.get<{ disks: Disk[] }>("/truenas/disks"),
    refetchInterval: 60_000,
  });
}

export function useSnapshots() {
  return useQuery({
    queryKey: ["truenas", "snapshots"],
    queryFn: () => api.get<{ snapshots: Snapshot[] }>("/truenas/snapshots"),
    refetchInterval: 60_000,
  });
}

export function useCreateSnapshot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ dataset, name }: { dataset: string; name: string }) =>
      api.post("/truenas/snapshots", { dataset, name }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["truenas", "snapshots"] }),
  });
}

export function useRunSmartTest() {
  return useMutation({
    mutationFn: ({ disk, type }: { disk: string; type: "SHORT" | "LONG" }) =>
      api.post(`/truenas/disks/${encodeURIComponent(disk)}/smart-test`, { type }),
  });
}

export function useRunScrub() {
  return useMutation({
    mutationFn: (poolId: number) => api.post(`/truenas/pools/${poolId}/scrub`),
  });
}

// --- Backups (section 12) --------------------------------------------------

export function useBackups() {
  return useQuery({
    queryKey: ["backups"],
    queryFn: () => api.get<{ backups: Backup[] }>("/backups"),
    refetchInterval: 30_000,
  });
}

export function useCreateBackup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { label: string; kind: BackupKind; targetRef?: string; triggerUrl?: string }) =>
      api.post("/backups", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["backups"] }),
  });
}

export function useRunBackup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/backups/${id}/run`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["backups"] }),
  });
}

export function useRemoveBackup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/backups/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["backups"] }),
  });
}

// --- Network (sections 13-15) -----------------------------------------------

export function useAdGuardStats() {
  return useQuery({
    queryKey: ["network", "adguard"],
    queryFn: () => api.get<{ available: boolean; stats: AdGuardStats | null }>("/network/adguard/stats"),
    refetchInterval: 15_000,
  });
}

export function useToggleAdGuardProtection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enable: boolean) => api.post("/network/adguard/protection", { enable }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["network", "adguard"] }),
  });
}

export function useNpmProxies() {
  return useQuery({
    queryKey: ["network", "npm", "proxies"],
    queryFn: () => api.get<{ available: boolean; proxies: NpmProxy[] }>("/network/npm/proxies"),
    refetchInterval: 60_000,
  });
}

export function useNpmCertificates() {
  return useQuery({
    queryKey: ["network", "npm", "certificates"],
    queryFn: () => api.get<{ available: boolean; certificates: NpmCertificate[] }>("/network/npm/certificates"),
    refetchInterval: 60_000,
  });
}

export function useWireguardPeers() {
  return useQuery({
    queryKey: ["network", "wireguard"],
    queryFn: () => api.get<{ available: boolean; peers: WireguardPeer[] }>("/network/wireguard/peers"),
    refetchInterval: 30_000,
  });
}

// --- Frigate (section 17) ---------------------------------------------------

export function useFrigateStatus() {
  return useQuery({
    queryKey: ["frigate", "status"],
    queryFn: () => api.get<FrigateStatus>("/frigate/status"),
    refetchInterval: 20_000,
  });
}

// --- Updates (section 39) ---------------------------------------------------

export function useUpdates() {
  return useQuery({
    queryKey: ["updates"],
    queryFn: () => api.get<{ updates: ContainerUpdateInfo[]; checkedAt: string | null }>("/updates"),
    refetchInterval: 60_000,
  });
}

// --- Automation rules (section 44) -------------------------------------------

export function useAutomationRules() {
  return useQuery({
    queryKey: ["automation-rules"],
    queryFn: () => api.get<{ rules: AutomationRule[] }>("/automation-rules"),
  });
}

export function useCreateAutomationRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string;
      triggerKind: TriggerKind;
      triggerTarget: string;
      triggerMinutes: number;
      actionKey: string;
      actionTarget: string;
      cooldownMinutes: number;
    }) => api.post("/automation-rules", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automation-rules"] }),
  });
}

export function useSetAutomationRuleEnabled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.post(`/automation-rules/${id}/enabled`, { enabled }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automation-rules"] }),
  });
}

export function useRemoveAutomationRule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/automation-rules/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["automation-rules"] }),
  });
}

// --- Notification channels (section 25) ---------------------------------------

export function useNotificationChannels() {
  return useQuery({
    queryKey: ["notification-channels"],
    queryFn: () => api.get<{ channels: NotificationChannel[] }>("/notification-channels"),
  });
}

export function useCreateNotificationChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind: NotificationKind; target: string; minSeverity: "info" | "warning" | "critical" }) =>
      api.post("/notification-channels", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notification-channels"] }),
  });
}

export function useTestNotificationChannel() {
  return useMutation({
    mutationFn: (id: string) => api.post(`/notification-channels/${id}/test`),
  });
}

export function useRemoveNotificationChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/notification-channels/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notification-channels"] }),
  });
}

// --- Dashboard preferences (section 44) ---------------------------------------

export function useCockpitLayout() {
  return useQuery({
    queryKey: ["preferences", "cockpit-layout"],
    queryFn: () => api.get<{ layout: { id: string; visible: boolean }[] | null }>("/preferences/cockpit-layout"),
  });
}

export function useSetCockpitLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (layout: { id: string; visible: boolean }[]) => api.post("/preferences/cockpit-layout", { layout }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["preferences", "cockpit-layout"] }),
  });
}

export function useMarkNotificationsSeen() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post("/preferences/notifications-seen"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["preferences", "notifications-last-seen"] }),
  });
}

export function useNotificationsLastSeen() {
  return useQuery({
    queryKey: ["preferences", "notifications-last-seen"],
    queryFn: () => api.get<{ lastSeenAt: string | null }>("/preferences/notifications-last-seen"),
  });
}

// --- Uptime Kuma (section 37) -----------------------------------------------

export function useUptimeKumaMonitors() {
  return useQuery({
    queryKey: ["uptime-kuma", "monitors"],
    queryFn: () => api.get<{ available: boolean; monitors: UptimeKumaMonitor[] }>("/uptime-kuma/monitors"),
    refetchInterval: 30_000,
  });
}

// --- Anomaly detection (section 44) -----------------------------------------

export function useAnomalies() {
  return useQuery({
    queryKey: ["anomalies"],
    queryFn: () => api.get<{ anomalies: AnomalyInfo[]; checkedAt: string | null }>("/anomalies"),
    refetchInterval: 60_000,
  });
}

export function useIntegrationsConfig(enabled: boolean) {
  return useQuery({
    queryKey: ["config", "integrations"],
    queryFn: () =>
      api.get<Record<string, { enabled: boolean; baseUrl?: string | null; socketPath?: string; node?: string }>>(
        "/config/integrations"
      ),
    enabled,
  });
}

export function useUsersList(enabled: boolean) {
  return useQuery({
    queryKey: ["config", "users"],
    queryFn: () => api.get<{ users: ManagedUser[] }>(
      "/config/users"
    ),
    enabled,
  });
}

export function useCreateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string; role: Role; displayName: string; techScope?: TechScope }) =>
      api.post("/config/users", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["config", "users"] }),
  });
}

export function useSetUserRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => api.patch(`/config/users/${id}/role`, { role }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["config", "users"] }),
  });
}

export function useSetUserScope() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, techScope, grants, alertsView }: { id: string; techScope: TechScope; grants: ResourceGrant[]; alertsView?: boolean }) =>
      api.put(`/config/users/${id}/scope`, { techScope, grants, alertsView }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["config", "users"] }),
  });
}

export function useRevokeUserSessions() {
  return useMutation({
    mutationFn: (id: string) => api.post<{ ok: true; revoked: number }>(`/config/users/${id}/revoke-sessions`),
  });
}

export function useRemoveUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/config/users/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["config", "users"] }),
  });
}

export interface QuickAction {
  id: string;
  label: string;
  action_key: string;
  target: string;
  level: 1 | 2 | 3;
}

export function useQuickActionsList() {
  return useQuery({
    queryKey: ["quick-actions"],
    queryFn: () => api.get<{ quickActions: QuickAction[] }>("/quick-actions"),
  });
}

export function useRemoveQuickAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/quick-actions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["quick-actions"] }),
  });
}

export function useCreateQuickAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { label: string; actionKey: string; target: string }) => api.post("/quick-actions", input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["quick-actions"] }),
  });
}

export function useRunQuickAction() {
  return useMutation({
    mutationFn: (id: string) => api.post(`/quick-actions/${id}/run`),
  });
}

export function usePrometheusAvailable() {
  return useQuery({
    queryKey: ["metrics", "available"],
    queryFn: () => api.get<{ available: boolean }>("/metrics/available"),
    staleTime: 60_000,
  });
}

export function useMetricRange(promql: string, rangeMinutes: number, stepSeconds: number, enabled = true) {
  return useQuery({
    queryKey: ["metrics", "range", promql, rangeMinutes, stepSeconds],
    queryFn: () =>
      api.get<{ available: boolean; samples: { t: number; v: number }[] }>(
        `/metrics/range?promql=${encodeURIComponent(promql)}&rangeMinutes=${rangeMinutes}&stepSeconds=${stepSeconds}`
      ),
    enabled,
    refetchInterval: 30_000,
  });
}

export function useHomeAssistantEntitiesSummary() {
  return useQuery({
    queryKey: ["home-assistant", "entities-summary"],
    queryFn: () =>
      api.get<{
        available: boolean;
        summary: { totalEntities: number; unavailableCount: number; unavailableEntities: { entityId: string; friendlyName: string }[] } | null;
      }>("/home-assistant/entities-summary"),
    refetchInterval: 30_000,
  });
}

export function useZigbeeDeviceCount() {
  return useQuery({
    queryKey: ["home-assistant", "zigbee-devices"],
    queryFn: () => api.get<{ available: boolean; count: number | null }>("/home-assistant/zigbee-devices"),
    refetchInterval: 60_000,
  });
}

export function useHomeAssistantRestart() {
  return useMutation({
    mutationFn: () => api.post("/home-assistant/restart"),
  });
}

export function useLinks() {
  return useQuery({
    queryKey: ["links"],
    queryFn: () => api.get<{ links: Record<string, string> }>("/links"),
    staleTime: 5 * 60_000,
  });
}

// Live snapshot pushed by the backend over WebSocket; invalidates the
// relevant react-query caches so every page re-renders with fresh data
// without needing to poll aggressively (section 31).
export function useLiveSnapshot() {
  const qc = useQueryClient();
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let attempt = 0;

    function connect() {
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
      ws = socket;

      socket.onopen = () => {
        attempt = 0;
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "snapshot") {
            qc.setQueryData(["hosts"], (cur: any) => newest(cur, { hosts: msg.data.hosts, generatedAt: msg.data.generatedAt }));
            qc.setQueryData(["services"], (cur: any) => newest(cur, { services: msg.data.services, generatedAt: msg.data.generatedAt }));
            qc.setQueryData(["containers"], (cur: any) => newest(cur, { containers: msg.data.containers, generatedAt: msg.data.generatedAt }));
          }
        } catch {
          // ignore malformed frames
        }
      };

      // Reconnect with capped exponential backoff (1s, 2s, 4s, ... up to
      // 30s) rather than giving up silently - the 15s REST refetchInterval
      // fallback covers freshness in the meantime, so there's no rush.
      socket.onclose = () => {
        if (cancelled) return;
        const delay = Math.min(30_000, 1000 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      };
      socket.onerror = () => {
        socket.close();
      };
    }

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [qc]);
}

export function useIntegrationSettings(enabled: boolean) {
  return useQuery({
    queryKey: ["integrations"],
    queryFn: () => api.get<{ integrations: IntegrationState[] }>("/integrations"),
    enabled,
  });
}

export function useSaveIntegration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; enabled?: boolean; config?: Record<string, string | boolean>; secrets?: Record<string, string | null> }) =>
      api.put(`/integrations/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["integrations"] }),
  });
}

export function useTestIntegration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<{ ok: boolean; message: string }>(`/integrations/${id}/test`),
    onSettled: () => qc.invalidateQueries({ queryKey: ["integrations"] }),
  });
}

export function useRotateSecrets() {
  return useMutation({ mutationFn: () => api.post<{ ok: true; keyId: string; reencrypted: number }>("/integrations/secrets/rotate") });
}

export function useHouseholds() {
  return useQuery({
    queryKey: ["households"],
    queryFn: () => api.get<{ households: HouseholdInfo[] }>("/households/me"),
  });
}

export function useHouseholdMembers(id: string | undefined) {
  return useQuery({
    queryKey: ["households", id, "members"],
    queryFn: () => api.get<{ members: HouseholdMember[] }>(`/households/${id}/members`),
    enabled: !!id,
  });
}

export function useHouseholdMutations(id: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["households"] });
  return {
    addMember: useMutation({ mutationFn: (email: string) => api.post(`/households/${id}/members`, { email }), onSuccess: refresh }),
    removeMember: useMutation({ mutationFn: (userId: string) => api.delete(`/households/${id}/members/${userId}`), onSuccess: refresh }),
    setPermission: useMutation({
      mutationFn: (v: { userId: string; moduleId: string; level: "none" | "read" | "write" }) =>
        api.put(`/households/${id}/members/${v.userId}/permissions`, { moduleId: v.moduleId, level: v.level }),
      onSuccess: refresh,
    }),
    setModule: useMutation({
      mutationFn: (v: { moduleId: string; enabled: boolean }) => api.put(`/households/${id}/modules/${v.moduleId}`, { enabled: v.enabled }),
      onSuccess: refresh,
    }),
    rename: useMutation({ mutationFn: (name: string) => api.patch(`/households/${id}`, { name }), onSuccess: refresh }),
    setRole: useMutation({ mutationFn: (v: { userId: string; role: "owner" | "member" }) => api.put(`/households/${id}/members/${v.userId}/role`, { role: v.role }), onSuccess: refresh }),
    transfer: useMutation({ mutationFn: (userId: string) => api.post(`/households/${id}/transfer-ownership`, { userId }), onSuccess: refresh }),
    deleteHousehold: useMutation({ mutationFn: (confirmName: string) => api.delete(`/households/${id}`, { confirmName }), onSuccess: refresh }),
  };
}

export interface HomeWidgetPref {
  id: string;
  visible: boolean;
  size: "s" | "m" | "l";
  /** grid position/size (react-grid-layout, 12 columns); absent for layouts saved before the grid existed */
  x?: number; y?: number; w?: number; h?: number;
}
export function useHomeLayout() {
  return useQuery({
    queryKey: ["preferences", "home-layout"],
    queryFn: () => api.get<{ layout: { widgets: HomeWidgetPref[]; mobileOrder?: string[] } | null }>("/preferences/home-layout"),
  });
}
export function useSetHomeLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (l: { widgets: HomeWidgetPref[]; mobileOrder?: string[] }) => api.put("/preferences/home-layout", l),
    onMutate: (l) => qc.setQueryData(["preferences", "home-layout"], { layout: l }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["preferences", "home-layout"] }),
  });
}

// ---------- Finance (per space; every call is authorised server-side) ----------
export interface FinanceSpace { spaceId: string; householdId: string; household: string; kind: "common" | "private"; name: string; canWrite: boolean }
export interface FinanceAccount { id: string; name: string; offbudget: boolean; balance: number }
export interface FinanceTx { id: string; date: string; amount: number; payee: string; category: string | null; notes: string; transfer: boolean; starting: boolean }
export interface FinanceGroup { id: string; name: string; isIncome: boolean; categories: { id: string; name: string }[] }
export interface BudgetMonth {
  month: string; toBudget: number; totalBudgeted: number; totalIncome: number; totalSpent: number;
  groups: { id: string; name: string; categories: { id: string; name: string; budgeted: number; spent: number; balance: number }[] }[];
}
export interface CsvMappingInput {
  dateCol: number; dateFormat: "DMY" | "YMD" | "MDY"; amountMode: "single" | "split";
  amountCol?: number; debitCol?: number; creditCol?: number; labelCol: number; notesCol?: number;
  decimal: "," | "."; hasHeader: boolean;
}
export interface MonthStats { month: string; startingBalances: number; income: number; expenses: number; expensesUncategorized: number; savings: number; transfers: number }
export interface FinanceStats { months: MonthStats[]; categories: { name: string; amount: number }[] }
export interface Forecast { balance: number; series: { month: string; balance: number }[]; upcoming: { date: string; name: string; amount: number }[] }
export type ScheduleKind = "subscription" | "contract" | "income" | "loan" | "other";
export interface FinanceSchedule { id: string; name: string; accountId: string; account: string; amount: number; nextDate: string; frequency: "weekly" | "monthly" | "yearly"; interval: number; kind: ScheduleKind; yearlyCostCents: number }
export interface FinanceRule { id: string; field: string; op: string; value: string; categoryId: string }
export interface SavingsGoal { id: string; kind: "savings"; name: string; targetCents: number; accountId: string; deadline: string | null; currentCents: number; pct: number; missingCents: number; monthlyNeededCents: number | null }
export interface LoanGoal { id: string; kind: "loan"; name: string; principalCents: number; annualRatePct: number; months: number; startDate: string; monthlyPaymentCents: number; totalInterestCents: number; totalCostCents: number; paymentsDone: number; remainingCents: number; endDate: string }
export interface ImportPreview {
  header: string[]; sample: string[][]; rowCount: number;
  parsed: { ok: number; errorCount: number; errors: { line: number; reason: string }[]; rows: { date: string; amount: number; payee: string }[] } | null;
}

export function useFinanceSpaces() {
  return useQuery({ queryKey: ["finance", "spaces"], queryFn: () => api.get<{ spaces: FinanceSpace[] }>("/finance/spaces") });
}
export function useFinanceAccounts(spaceId: string | undefined) {
  return useQuery({ queryKey: ["finance", spaceId, "accounts"], enabled: !!spaceId, queryFn: () => api.get<{ accounts: FinanceAccount[] }>(`/finance/${spaceId}/accounts`) });
}
// Open and closed accounts (account management dialog).
export function useFinanceAccountsAll(spaceId: string | undefined, enabled = true) {
  return useQuery({ queryKey: ["finance", spaceId, "accounts-all"], enabled: !!spaceId && enabled, queryFn: () => api.get<{ accounts: (FinanceAccount & { closed: boolean })[] }>(`/finance/${spaceId}/accounts?closed=1`) });
}
export interface AccountDuplicateGroup { name: string; accounts: (FinanceAccount & { usage: { transactions: number; userTransactions: number; schedules: number }; links: string[] })[] }
export interface AccountReview {
  account: { id: string; name: string; balance: number; offbudget: boolean; closed: boolean };
  entries: { id: string; date: string; amount: number; payee: string; kind: "starting" | "operation" | "transfer" }[];
  operations: number; startingCents: number; links: string[]; schedules: number; eligible: boolean; reasons: string[];
  budgetTotalBefore: number; budgetTotalAfter: number;
}
export function useAccountReview(spaceId: string | undefined, id: string | undefined) {
  return useQuery({ queryKey: ["finance", spaceId, "account-review", id], enabled: !!spaceId && !!id, queryFn: () => api.get<AccountReview>(`/finance/${spaceId}/accounts/${id}/review`) });
}
export function useAccountDuplicates(spaceId: string | undefined) {
  return useQuery({ queryKey: ["finance", spaceId, "account-duplicates"], enabled: !!spaceId, queryFn: () => api.get<{ duplicates: AccountDuplicateGroup[] }>(`/finance/${spaceId}/accounts/duplicates`) });
}
export function useFinanceCategories(spaceId: string | undefined) {
  return useQuery({ queryKey: ["finance", spaceId, "categories"], enabled: !!spaceId, queryFn: () => api.get<{ groups: FinanceGroup[] }>(`/finance/${spaceId}/categories`) });
}
export function useFinanceTransactions(spaceId: string | undefined, accountId: string | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ["finance", spaceId, "tx", accountId, from, to], enabled: !!spaceId && !!accountId,
    queryFn: () => api.get<{ transactions: FinanceTx[] }>(`/finance/${spaceId}/transactions?accountId=${encodeURIComponent(accountId!)}&from=${from}&to=${to}`),
  });
}
export function useBudgetMonth(spaceId: string | undefined, month: string) {
  return useQuery({ queryKey: ["finance", spaceId, "budget", month], enabled: !!spaceId, queryFn: () => api.get<BudgetMonth>(`/finance/${spaceId}/budget/${month}`) });
}
export function useFinanceMutations(spaceId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["finance", spaceId] });
  return {
    // `key` is generated once per form attempt: a retry or a double click replays the first result on the server.
    createAccount: useMutation({ mutationFn: (v: { name: string; openingBalance: number; offbudget?: boolean; key?: string }) => { const { key, ...body } = v; return api.post(`/finance/${spaceId}/accounts`, body, key ? { "Idempotency-Key": key } : undefined); }, onSuccess: refresh }),
    updateAccount: useMutation({ mutationFn: (v: { id: string; name?: string; offbudget?: boolean }) => { const { id, ...body } = v; return api.patch(`/finance/${spaceId}/accounts/${id}`, body); }, onSuccess: refresh }),
    closeAccount: useMutation({ mutationFn: (v: { id: string; transferAccountId?: string }) => api.post(`/finance/${spaceId}/accounts/${v.id}/close`, v.transferAccountId ? { transferAccountId: v.transferAccountId } : {}), onSuccess: refresh }),
    reopenAccount: useMutation({ mutationFn: (id: string) => api.post(`/finance/${spaceId}/accounts/${id}/reopen`, {}), onSuccess: refresh }),
    deleteAccount: useMutation({ mutationFn: (v: { id: string; confirmName: string; startingCents: number }) => api.delete(`/finance/${spaceId}/accounts/${v.id}`, { confirmName: v.confirmName, startingCents: v.startingCents }), onSuccess: refresh }),
    createCategory: useMutation({ mutationFn: (v: { group: string; name: string }) => api.post(`/finance/${spaceId}/categories`, v), onSuccess: refresh }),
    addTransaction: useMutation({
      mutationFn: (v: { accountId: string; date: string; amount: number; payee: string; categoryId: string | null }) => api.post(`/finance/${spaceId}/transactions`, v),
      onSuccess: refresh,
    }),
    setBudget: useMutation({ mutationFn: (v: { month: string; categoryId: string; amount: number }) => api.put(`/finance/${spaceId}/budget`, v), onSuccess: refresh }),
    preview: useMutation({ mutationFn: (v: { csv: string; mapping?: CsvMappingInput }) => api.post<ImportPreview>(`/finance/${spaceId}/import/preview`, v) }),
    importCsv: useMutation({
      mutationFn: (v: { accountId: string; csv: string; mapping: CsvMappingInput }) => api.post<{ added: number; duplicates: number; updated: number }>(`/finance/${spaceId}/import`, v),
      onSuccess: refresh,
    }),
  };
}

export function useFinanceStats(spaceId: string | undefined, months: number, endMonth: string) {
  return useQuery({ queryKey: ["finance", spaceId, "stats", months, endMonth], enabled: !!spaceId, queryFn: () => api.get<FinanceStats>(`/finance/${spaceId}/stats?months=${months}&endMonth=${endMonth}`) });
}
export function useFinanceForecast(spaceId: string | undefined, months: number) {
  return useQuery({ queryKey: ["finance", spaceId, "forecast", months], enabled: !!spaceId, queryFn: () => api.get<Forecast>(`/finance/${spaceId}/forecast?months=${months}`) });
}
export function useFinanceSchedules(spaceId: string | undefined) {
  return useQuery({ queryKey: ["finance", spaceId, "schedules"], enabled: !!spaceId, queryFn: () => api.get<{ schedules: FinanceSchedule[]; monthlyCommitmentsCents: number }>(`/finance/${spaceId}/schedules`) });
}
export function useFinanceRules(spaceId: string | undefined) {
  return useQuery({ queryKey: ["finance", spaceId, "rules"], enabled: !!spaceId, queryFn: () => api.get<{ rules: FinanceRule[] }>(`/finance/${spaceId}/rules`) });
}
export function useFinanceGoals(spaceId: string | undefined) {
  return useQuery({ queryKey: ["finance", spaceId, "goals"], enabled: !!spaceId, queryFn: () => api.get<{ goals: (SavingsGoal | LoanGoal)[] }>(`/finance/${spaceId}/goals`) });
}
export function useFinanceMutations2(spaceId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["finance", spaceId] });
  return {
    updateTx: useMutation({ mutationFn: (v: { id: string; patch: { categoryId?: string | null; payee?: string; notes?: string; date?: string; amount?: number } }) => api.patch(`/finance/${spaceId}/transactions/${v.id}`, v.patch), onSuccess: refresh }),
    deleteTx: useMutation({ mutationFn: (id: string) => api.delete(`/finance/${spaceId}/transactions/${id}`), onSuccess: refresh }),
    transfer: useMutation({ mutationFn: (v: { fromAccountId: string; toAccountId: string; date: string; amount: number }) => api.post(`/finance/${spaceId}/transfers`, v), onSuccess: refresh }),
    createRule: useMutation({ mutationFn: (v: { contains: string; categoryId: string }) => api.post(`/finance/${spaceId}/rules`, v), onSuccess: refresh }),
    deleteRule: useMutation({ mutationFn: (id: string) => api.delete(`/finance/${spaceId}/rules/${id}`), onSuccess: refresh }),
    applyRules: useMutation({ mutationFn: () => api.post<{ updated: number }>(`/finance/${spaceId}/rules/apply`), onSuccess: refresh }),
    createSchedule: useMutation({ mutationFn: (v: { name: string; accountId: string; amount: number; start: string; frequency: string; interval: number; kind: ScheduleKind }) => api.post(`/finance/${spaceId}/schedules`, v), onSuccess: refresh }),
    deleteSchedule: useMutation({ mutationFn: (id: string) => api.delete(`/finance/${spaceId}/schedules/${id}`), onSuccess: refresh }),
    createGoal: useMutation({ mutationFn: (v: Record<string, unknown>) => api.post(`/finance/${spaceId}/goals`, v), onSuccess: refresh }),
    deleteGoal: useMutation({ mutationFn: (id: string) => api.delete(`/finance/${spaceId}/goals/${id}`), onSuccess: refresh }),
  };
}

// ---------- system backups & finance archives (admin) ----------
export interface SystemBackupInfo { name: string; size: number; createdAt: string }
export interface BackupSchedule { enabled: boolean; everyHours: number; keep: number; passphraseSet: boolean }
export interface RemoteBackup { enabled: boolean; url: string; username: string; passwordSet: boolean; last: { at: string; ok: boolean; message: string } | null }
export function useSystemBackups() {
  return useQuery({ queryKey: ["system-backups"], queryFn: () => api.get<{ backups: SystemBackupInfo[]; schedule: BackupSchedule; pendingRestore: boolean; remote?: RemoteBackup }>("/system-backups") });
}
export function useSystemBackupMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["system-backups"] });
  return {
    create: useMutation({ mutationFn: (passphrase: string) => api.post<{ name: string }>("/system-backups", { passphrase }), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (name: string) => api.delete(`/system-backups/${name}`), onSuccess: refresh }),
    stage: useMutation({ mutationFn: (v: { name: string; passphrase: string }) => api.post<{ createdAt: string; spaces: number }>(`/system-backups/${v.name}/stage-restore`, { passphrase: v.passphrase }), onSuccess: refresh }),
    cancel: useMutation({ mutationFn: () => api.delete("/system-backups/restore/pending"), onSuccess: refresh }),
    restart: useMutation({ mutationFn: () => api.post("/system-backups/restart") }),
    schedule: useMutation({ mutationFn: (v: { enabled: boolean; everyHours: number; keep: number; passphrase?: string }) => api.put("/system-backups/schedule", v), onSuccess: refresh }),
    saveRemote: useMutation({ mutationFn: (v: { enabled: boolean; url: string; username: string; password?: string }) => api.put("/system-backups/remote", v), onSuccess: refresh }),
    testRemote: useMutation({ mutationFn: () => api.post<{ ok: boolean; message: string }>("/system-backups/remote/test"), onSettled: refresh }),
    sendRemote: useMutation({ mutationFn: (name: string) => api.post<{ ok: boolean; message: string }>(`/system-backups/${name}/send-remote`), onSettled: refresh }),
  };
}
export function useFinanceArchives() {
  return useQuery({ queryKey: ["finance-archives"], queryFn: () => api.get<{ archives: { id: string; formerOwner: string; reason: string; archivedAt: string; purgedAt: string | null }[] }>("/config/finance-archives") });
}
export function usePurgeArchive() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.delete(`/config/finance-archives/${id}?confirm=PURGE`), onSuccess: () => qc.invalidateQueries({ queryKey: ["finance-archives"] }) });
}
export function useRemoveUserWithFinance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; finance?: "archive" | "purge" }) => api.delete(`/config/users/${v.id}${v.finance ? `?finance=${v.finance}` : ""}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["config", "users"] }); qc.invalidateQueries({ queryKey: ["finance-archives"] }); },
  });
}

// ---------- Food (Grocy stock + shopping, Mealie recipes + plan); household-scoped ----------
export interface StockItem { productId: number; name: string; amount: number; unit: string; location: string; bestBefore: string | null; min: number; status: "ok" | "low" | "out" | "due_soon" | "overdue" }
export interface ShoppingItem { id: number; productId: number | null; name: string; amount: number; unit: string; done: boolean; note: string }
export interface FoodIngredient { name: string; display: string; productId: number | null; inStock: boolean; stockAmount: number; dueSoon: boolean; enough?: "enough" | "partial" | "missing" | "unknown"; need?: string | null; have?: string | null }
export interface FoodRecipe { id: string; slug: string; name: string; totalTime: string | null; servings: number | null; ingredients: FoodIngredient[]; covered: number; total: number; missing: string[]; usesExpiring: number }
export interface PlanEntry { id: number; date: string; entryType: string; recipeId: string | null; slug: string | null; name: string }
export const idemKey = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

export function useFoodHousehold() {
  const { data, isLoading } = useHouseholds();
  const hh = (data?.households ?? []).find((h) => h.modules.some((m) => m.id === "food" && m.enabled && m.level !== "none"));
  const level = hh?.modules.find((m) => m.id === "food")?.level;
  return { householdId: hh?.id, canWrite: level === "write", isLoading };
}
const F = (h: string, p: string) => `/food/${h}${p}`;
export function useFoodStatus(h: string | undefined) {
  return useQuery({ queryKey: ["food", h, "status"], enabled: !!h, queryFn: () => api.get<{ grocy: boolean; mealie: boolean }>(F(h!, "/status")) });
}
export function useFoodStock(h: string | undefined, enabled = true) {
  return useQuery({ queryKey: ["food", h, "stock"], enabled: !!h && enabled, queryFn: () => api.get<{ items: StockItem[] }>(F(h!, "/stock")) });
}
export function useFoodShopping(h: string | undefined, enabled = true) {
  return useQuery({ queryKey: ["food", h, "shopping"], enabled: !!h && enabled, queryFn: () => api.get<{ items: ShoppingItem[] }>(F(h!, "/shopping")) });
}
export function useFoodSuggestions(h: string | undefined, enabled = true) {
  return useQuery({ queryKey: ["food", h, "suggestions"], enabled: !!h && enabled, queryFn: () => api.get<{ suggestions: FoodRecipe[] }>(F(h!, "/recipes/suggestions")) });
}
export function useFoodPlan(h: string | undefined, start: string, end: string, enabled = true) {
  return useQuery({ queryKey: ["food", h, "plan", start, end], enabled: !!h && enabled, queryFn: () => api.get<{ entries: PlanEntry[] }>(F(h!, `/plan?start=${start}&end=${end}`)) });
}
export function useFoodLookups(h: string | undefined) {
  return useQuery({ queryKey: ["food", h, "lookups"], enabled: !!h, queryFn: () => api.get<{ locations: { id: number; name: string }[]; units: { id: number; name: string }[] }>(F(h!, "/lookups")) });
}
export function useFoodUnmapped(h: string | undefined) {
  return useQuery({ queryKey: ["food", h, "unmapped"], enabled: !!h, queryFn: () => api.get<{ ingredients: string[] }>(F(h!, "/mapping/unmapped")) });
}
export function useFoodMutations(h: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["food", h] });
  const k = (key?: string) => ({ "Idempotency-Key": key ?? idemKey() });
  return {
    consume: useMutation({ mutationFn: (v: { productId: number; amount: number; spoiled?: boolean }) => api.post(F(h, `/stock/${v.productId}/consume`), { amount: v.amount, spoiled: v.spoiled }, k()), onSuccess: refresh }),
    add: useMutation({ mutationFn: (v: { productId: number; amount: number; bestBefore?: string }) => api.post(F(h, `/stock/${v.productId}/add`), { amount: v.amount, bestBefore: v.bestBefore }, k()), onSuccess: refresh }),
    addShopping: useMutation({ mutationFn: (v: { productId?: number; note?: string; amount?: number }) => api.post<{ alreadyListed: boolean }>(F(h, "/shopping"), v), onSuccess: refresh }),
    setDone: useMutation({ mutationFn: (v: { id: number; done: boolean }) => api.put(F(h, `/shopping/${v.id}`), { done: v.done }), onSuccess: refresh }),
    removeShopping: useMutation({ mutationFn: (id: number) => api.delete(F(h, `/shopping/${id}`)), onSuccess: refresh }),
    addMissing: useMutation({ mutationFn: () => api.post<{ added: number; alreadyListed: number }>(F(h, "/shopping/add-missing")), onSuccess: refresh }),
    receive: useMutation({ mutationFn: (v: { receiptId: string; lines: { itemId: number; amount?: number; bestBefore?: string }[] }) => api.post<{ received: number; skipped: number; failed: { itemId: number; error: string }[] }>(F(h, "/shopping/receive"), v), onSettled: refresh }),
    createProduct: useMutation({ mutationFn: (v: { name: string; barcode?: string; locationId?: number; unitId?: number; min?: number }) => api.post<{ productId: number }>(F(h, "/products"), v), onSuccess: refresh }),
    addPlan: useMutation({ mutationFn: (v: { date: string; entryType: string; recipeId: string }) => api.post(F(h, "/plan"), v, k()), onSuccess: refresh }),
    removePlan: useMutation({ mutationFn: (id: number) => api.delete(F(h, `/plan/${id}`)), onSuccess: refresh }),
    planToShopping: useMutation({ mutationFn: (v: { start: string; end: string }) => api.post<{ added: number; alreadyListed: number; unmapped: number; recipes: number }>(F(h, "/plan/to-shopping"), v), onSuccess: refresh }),
    setMapping: useMutation({ mutationFn: (v: { ingredient: string; productId: number | null }) => api.put(F(h, "/mapping"), v), onSuccess: refresh }),
  };
}
export async function lookupBarcode(h: string, code: string) {
  return api.get<{ found: false } | { found: true; productId: number; name: string; stockAmount: number }>(F(h, `/barcode/${encodeURIComponent(code)}`));
}

// ---------- Organisation (tasks, projects) ----------
export interface OrgSpace { spaceId: string; householdId?: string; household: string; kind: "common" | "private"; canWrite: boolean }
export interface OrgTask { id: string; projectId: string | null; title: string; notes: string; dueDate: string | null; priority: number; recurrence: "none" | "daily" | "weekly" | "monthly" | "yearly"; remindDays: number; assigneeId: string | null; doneAt: string | null }
export interface OrgProject { id: string; name: string; status: string; dueDate: string | null; budgetCents: number | null; notes: string; tasks: number; tasksDone: number; milestones: number; milestonesDone: number; pct: number; milestoneList: { id: string; title: string; dueDate: string | null; doneAt: string | null }[] }
export function useOrgSpaces() {
  return useQuery({ queryKey: ["org", "spaces"], queryFn: () => api.get<{ spaces: OrgSpace[] }>("/org/spaces") });
}
export function useOrgTasks(spaceId: string | undefined, status: "open" | "done" | "all" = "open") {
  return useQuery({ queryKey: ["org", spaceId, "tasks", status], enabled: !!spaceId, queryFn: () => api.get<{ tasks: OrgTask[] }>(`/org/${spaceId}/tasks?status=${status}`) });
}
export function useOrgOverview(spaceId: string | undefined) {
  return useQuery({ queryKey: ["org", spaceId, "overview"], enabled: !!spaceId, queryFn: () => api.get<{ overdue: number; today: number; next7: number; open: number }>(`/org/${spaceId}/overview`) });
}
export function useOrgProjects(spaceId: string | undefined) {
  return useQuery({ queryKey: ["org", spaceId, "projects"], enabled: !!spaceId, queryFn: () => api.get<{ projects: OrgProject[] }>(`/org/${spaceId}/projects`) });
}
export function useOrgMutations(spaceId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["org", spaceId] });
  return {
    createTask: useMutation({ mutationFn: (v: Partial<Omit<OrgTask, "id" | "doneAt">> & { title: string }) => api.post(`/org/${spaceId}/tasks`, v), onSuccess: refresh }),
    updateTask: useMutation({ mutationFn: (v: { id: string; patch: Record<string, unknown> }) => api.patch(`/org/${spaceId}/tasks/${v.id}`, v.patch), onSuccess: refresh }),
    complete: useMutation({ mutationFn: (v: { id: string; dueDate: string | null }) => api.post<{ done: boolean; nextDue: string | null }>(`/org/${spaceId}/tasks/${v.id}/complete`, { dueDate: v.dueDate }), onSuccess: refresh }),
    reopen: useMutation({ mutationFn: (id: string) => api.post(`/org/${spaceId}/tasks/${id}/reopen`), onSuccess: refresh }),
    deleteTask: useMutation({ mutationFn: (id: string) => api.delete(`/org/${spaceId}/tasks/${id}`), onSuccess: refresh }),
    createProject: useMutation({ mutationFn: (v: { name: string; dueDate?: string | null; budgetCents?: number | null }) => api.post(`/org/${spaceId}/projects`, v), onSuccess: refresh }),
    deleteProject: useMutation({ mutationFn: (id: string) => api.delete(`/org/${spaceId}/projects/${id}`), onSuccess: refresh }),
    addMilestone: useMutation({ mutationFn: (v: { projectId: string; title: string; dueDate?: string | null }) => api.post(`/org/${spaceId}/projects/${v.projectId}/milestones`, { title: v.title, dueDate: v.dueDate }), onSuccess: refresh }),
    setMilestone: useMutation({ mutationFn: (v: { id: string; done: boolean }) => api.put(`/org/${spaceId}/milestones/${v.id}`, { done: v.done }), onSuccess: refresh }),
  };
}

export interface SetupItem { id: string; label: string; path: string; done: boolean }
export function useSetupChecklist() {
  return useQuery({ queryKey: ["setup", "checklist"], queryFn: () => api.get<{ items: SetupItem[]; complete: boolean; dismissed: boolean }>("/setup/checklist") });
}
export function useDismissSetup() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.post("/setup/dismiss"), onSuccess: () => qc.invalidateQueries({ queryKey: ["setup"] }) });
}
export function useRestoreSetup() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.post("/setup/restore"), onSuccess: () => qc.invalidateQueries({ queryKey: ["setup"] }) });
}
export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { current: string; next: string }) => api.post<{ ok: boolean; otherSessionsEnded: number }>("/auth/password", v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["setup"] }),
  });
}

// ---- space selection (personal / common / future consolidated view), per user and per module ----
export type SpaceKind = "private" | "common";
export type SpaceChoiceValue = SpaceKind | "global";
export function useSpaceChoice() {
  return useQuery({ queryKey: ["preferences", "space-choice"], queryFn: () => api.get<{ choice: Record<string, SpaceChoiceValue> }>("/preferences/space-choice"), staleTime: 5 * 60_000 });
}
export function useSetSpaceChoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { module: string; value: SpaceChoiceValue }) => api.put<{ ok: boolean; choice: Record<string, SpaceChoiceValue> }>("/preferences/space-choice", { choice: { [v.module]: v.value } }),
    onSuccess: (r) => qc.setQueryData(["preferences", "space-choice"], { choice: r.choice }),
  });
}

// ---- B3-05c: incidents, probes, availability
export function useIncidents(status: "open" | "resolved" | "all" = "open", limit = 50) {
  return useQuery({ queryKey: ["incidents", status, limit], queryFn: () => api.get<{ incidents: Incident[]; neutral: boolean }>(`/incidents?status=${status}&limit=${limit}`), refetchInterval: 15_000 });
}
export function useIncidentOverview() {
  return useQuery({ queryKey: ["incidents", "overview"], queryFn: () => api.get<IncidentOverview>("/incidents/overview"), refetchInterval: 15_000 });
}
export function useIncident(id: string | null) {
  return useQuery({ queryKey: ["incidents", "one", id], enabled: !!id, queryFn: () => api.get<{ incident: Incident; timeline: IncidentTimelineEntry[]; duration: string }>(`/incidents/${encodeURIComponent(id!)}`) });
}
export function useProbes(enabled = true) {
  return useQuery({ queryKey: ["incidents", "probes"], enabled, queryFn: () => api.get<ProbesReport>("/incidents/probes"), refetchInterval: 20_000 });
}
export function useAvailability(days: number, enabled = true) {
  return useQuery({ queryKey: ["incidents", "availability", days], enabled, queryFn: () => api.get<AvailabilityReport>(`/incidents/availability?days=${days}`), staleTime: 60_000 });
}
export function useAckIncident() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: ({ id, note }: { id: string; note?: string }) => api.post(`/incidents/${encodeURIComponent(id)}/ack`, { note }), onSuccess: () => qc.invalidateQueries({ queryKey: ["incidents"] }) });
}

// --- B3-05d administration ---------------------------------------------------
export function useAdminMe() {
  return useQuery({ queryKey: ["admin", "me"], queryFn: () => api.get<AdminMe>("/administration/me"), staleTime: 60_000 });
}
export function useProtections(enabled = true) {
  return useQuery({ queryKey: ["admin", "protections"], queryFn: () => api.get<{ protections: Protection[] }>("/administration/protections"), enabled, staleTime: 30_000 });
}
export function useAdminOverview(enabled = true) {
  return useQuery({ queryKey: ["admin", "overview"], queryFn: () => api.get<AdminOverview>("/administration/overview"), enabled });
}
export function useAdminMutations() {
  const qc = useQueryClient();
  const done = () => { qc.invalidateQueries({ queryKey: ["admin"] }); };
  return {
    setPermission: useMutation({ mutationFn: (b: { userId: string; permission: PermissionKey; granted: boolean }) => api.put("/administration/permissions", b), onSuccess: done }),
    setSettings: useMutation({ mutationFn: (b: { proxmoxActionsEnabled: boolean }) => api.put("/administration/settings", b), onSuccess: done }),
    addProtection: useMutation({ mutationFn: (b: { kind: "container" | "guest"; ref: string; reason: string }) => api.post("/administration/protections", b), onSuccess: done }),
    removeProtection: useMutation({ mutationFn: (id: string) => api.delete(`/administration/protections/${encodeURIComponent(id)}`), onSuccess: done }),
  };
}
export function useAdminChanges(enabled = true) {
  return useQuery({ queryKey: ["admin", "changes"], queryFn: () => api.get<{ changes: AdminChange[] }>("/administration/changes?limit=120"), enabled, refetchInterval: 30_000 });
}

// --- Capacity: rankings, disk trend and honest saturation forecast (existing collectors only) ---
export function useCapacity(enabled = true) {
  return useQuery({ queryKey: ["capacity"], queryFn: () => api.get<CapacityView>("/capacity"), refetchInterval: 5 * 60_000, enabled });
}
export function useSetCapacityThresholds() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (t: Partial<CapacityThresholds>) => api.put<{ view: CapacityView }>("/capacity/thresholds", t),
    onSuccess: (r) => qc.setQueryData(["capacity"], r.view),
  });
}

// ---- B3-05e: Prometheus targets, inventory life cycle, resume rule, grouped events, Home Assistant entity health
export interface PromTargetView { job: string; instance: string; address: string; health: string; lastScrape: string | null; lastError: string }
export interface PromResourceView { id: string; name: string; address: string; expected: string; status: "confirmed" | "automatic" | "proposed" | "ambiguous" | "none"; instance: string | null; vanished: boolean; reason: string; targetState: string; targetStateLabel: string; candidates: { instance: string; job: string; via: string; health: string }[]; siblings: PromTargetView[] }
export function usePromTargets(enabled = true) {
  return useQuery({ queryKey: ["prom-targets"], enabled, queryFn: () => api.get<{ readable: boolean; error: string | null; checkedAt: string; targets: PromTargetView[]; resources: PromResourceView[] }>("/infra/prometheus/targets"), refetchInterval: 30_000 });
}
export function usePromAssociation() {
  const qc = useQueryClient(); const done = () => { qc.invalidateQueries({ queryKey: ["prom-targets"] }); qc.invalidateQueries({ queryKey: ["infra"] }); qc.invalidateQueries({ queryKey: ["hosts"] }); };
  return {
    associate: useMutation({ mutationFn: ({ id, instance }: { id: string; instance: string }) => api.put(`/infra/prometheus/associations/${encodeURIComponent(id)}`, { instance }), onSuccess: done }),
    dissociate: useMutation({ mutationFn: (id: string) => api.delete(`/infra/prometheus/associations/${encodeURIComponent(id)}`), onSuccess: done }),
  };
}
export type LifecycleKey = "discovered" | "proposed" | "confirmed" | "active" | "voluntary_stop" | "temporarily_absent" | "obsolete" | "archived";
export interface LifecycleItem { id: string; name: string; kind: string; source: string; review: string; critical: boolean; parentId: string | null; lifecycle: LifecycleKey; label: string; absentSince: string | null; lastSeenAt: string | null; duplicateOf: string | null }
export interface LifecycleImpact { id: string; name?: string; ok: boolean; reason?: string; lifecycle?: LifecycleKey; impact?: { children: number; relations: number; permissions: number; incidents: number; prometheusAssociation: number } }
export interface ProposalAdvice { id: string; action: "accept" | "archive" | "check"; certainty: "certain" | "probable" | "to_check"; why: string; matches?: { id: string; name: string }; consequence: string }
export function useLifecycle(enabled = true) {
  return useQuery({ queryKey: ["lifecycle"], enabled, queryFn: () => api.get<{ obsoleteAfterHours: number; counts: Record<string, number>; items: LifecycleItem[]; duplicates: { reason: string; ids: string[] }[]; advice?: ProposalAdvice[] }>("/infra/lifecycle") });
}
export function useLifecycleActions() {
  const qc = useQueryClient();
  return {
    preview: useMutation({ mutationFn: (b: { action: "archive" | "restore"; ids: string[] }) => api.post<{ items: LifecycleImpact[] }>("/infra/lifecycle/preview", b) }),
    apply: useMutation({ mutationFn: (b: { action: "archive" | "restore"; ids: string[] }) => api.post<{ applied: number; refused: number; items: LifecycleImpact[] }>("/infra/lifecycle/apply", b), onSuccess: () => { qc.invalidateQueries({ queryKey: ["lifecycle"] }); qc.invalidateQueries({ queryKey: ["infra"] }); } }),
    mergePreview: useMutation({ mutationFn: ({ id, into }: { id: string; into: string }) => api.post<MergePlanView>(`/infra/nodes/${encodeURIComponent(id)}/merge/preview`, { into }) }),
    merge: useMutation({ mutationFn: ({ id, into, acknowledge }: { id: string; into: string; acknowledge?: boolean }) => api.post<{ ok: boolean; mergeId: string }>(`/infra/nodes/${encodeURIComponent(id)}/merge`, { into, acknowledge }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["lifecycle"] }); qc.invalidateQueries({ queryKey: ["infra"] }); qc.invalidateQueries({ queryKey: ["merges"] }); } }),
    undoMerge: useMutation({ mutationFn: (id: string) => api.post(`/infra/merges/${id}/undo`, {}), onSuccess: () => { qc.invalidateQueries({ queryKey: ["lifecycle"] }); qc.invalidateQueries({ queryKey: ["infra"] }); qc.invalidateQueries({ queryKey: ["merges"] }); } }),
    setRule: useMutation({ mutationFn: (obsoleteAfterHours: number) => api.put("/infra/lifecycle/rule", { obsoleteAfterHours }), onSuccess: () => qc.invalidateQueries({ queryKey: ["lifecycle"] }) }),
  };
}
export interface MergePlanView { ok: boolean; blockers: string[]; risks: string[]; impact: { key: string; label: string; count: number | null; detail: string }[] }
export function useMerges(enabled = true) { return useQuery({ queryKey: ["merges"], enabled, queryFn: () => api.get<{ merges: { id: string; dupName: string; intoName: string; createdAt: string; undoneAt: string | null }[] }>("/infra/merges") }); }
export function useResumeRule() {
  const qc = useQueryClient();
  return {
    rule: useQuery({ queryKey: ["resume-rule"], queryFn: () => api.get<{ graceMinutes: number; max: number }>("/infra/supervision/resume-rule") }),
    save: useMutation({ mutationFn: (graceMinutes: number) => api.put("/infra/supervision/resume-rule", { graceMinutes }), onSuccess: () => qc.invalidateQueries({ queryKey: ["resume-rule"] }) }),
  };
}
export interface EventGroupView { key: string; category: string; severity: "info" | "warning" | "critical"; source: string; message: string; count: number; activeCount: number; firstAt: string; lastAt: string; lastResolvedAt: string | null; status: "active" | "resolved" }
export function useGroupedEvents(enabled = true) { return useQuery({ queryKey: ["events-grouped"], enabled, queryFn: () => api.get<{ groups: EventGroupView[]; activeGroups: number }>("/events/grouped"), refetchInterval: 30_000 }); }
export interface HaGroup { key: string; label: string; total: number; unavailable: number; unknown: number; orphan: number; share: number | null }
export interface HaHealth { available: boolean; readable?: boolean; error?: string; enrichment?: "complete" | "partial" | "none"; totalEntities?: number; problemEntities?: number; counts?: { unavailable: number; unknown: number; orphan: number }; notObservable?: { disabled: string; unused: string };
  byIntegration?: HaGroup[] | null; byDevice?: HaGroup[]; byDomain?: HaGroup[]; byZone?: HaGroup[]; causes?: { id: string; label: string; count: number; certainty: "certaine" | "probable" | "possible" }[] }
export function useHaHealth(enabled = true) { return useQuery({ queryKey: ["ha-health"], enabled, queryFn: () => api.get<HaHealth>("/home-assistant/entities-health"), staleTime: 60_000 }); }

// ---- V4.1: optional recurring schedules per resource
export interface NodeSchedule { id: number; nodeId: string; label: string; mode: "off" | "on"; kind: "weekly" | "once"; days: number[]; start: string | null; end: string | null; tz: string; onceFrom: string | null; onceTo: string | null; graceMinutes: number | null; enabled: boolean; suspendedUntil: string | null }
export interface ScheduleOverview { schedules: NodeSchedule[]; offNow: boolean; offUntil: string | null; next: { from: string; to: string }[]; recent: { from: string; to: string }[]; graceMinutes: number; log?: { at: string; actor: string; action: string; detail: string; scheduleId: number | null }[] }
export interface ScheduleInputBody { label?: string; mode: "off" | "on"; kind: "weekly" | "once"; days?: number[]; start?: string; end?: string; tz?: string; onceFrom?: string; onceTo?: string; graceMinutes?: number | null }
export const useNodeSchedules = (id: string, enabled = true) => useQuery({ queryKey: ["infra", "schedules", id], enabled, queryFn: () => api.get<ScheduleOverview>(`/infra/nodes/${encodeURIComponent(id)}/schedules`), staleTime: 30_000 });
export function useScheduleActions(nodeId: string) {
  const qc = useQueryClient(); const done = () => { void qc.invalidateQueries({ queryKey: ["infra"] }); void qc.invalidateQueries({ queryKey: ["incidents"] }); };
  return {
    create: useMutation({ mutationFn: (b: ScheduleInputBody) => api.post(`/infra/nodes/${encodeURIComponent(nodeId)}/schedules`, b), onSuccess: done }),
    patch: useMutation({ mutationFn: ({ id, patch }: { id: number; patch: { enabled?: boolean; suspendedUntil?: string | null } }) => api.patch(`/infra/schedules/${id}`, patch), onSuccess: done }),
    remove: useMutation({ mutationFn: (id: number) => api.delete(`/infra/schedules/${id}`), onSuccess: done }),
  };
}
