import { PageHeader, Segmented } from "../ds";
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "../api/client";
import { useAnomalies, useCapacity, useHosts, useMetricRange, usePrometheusAvailable, useProbes, useUptimeKumaMonitors } from "../api/hooks";
import { MetricChart, type ChartUnit } from "../components/MetricChart";
import { OpenLinkButton } from "../components/OpenLinkButton";
import { EmptyState } from "../components/EmptyState";
import { StatusBadge } from "../components/StatusBadge";
import { CapacityPanel } from "../components/CapacityPanel";
import { formatRelativeTime } from "../lib/format";
import { VANTAGE_LABEL } from "../lib/incidentText";

function AnomaliesPanel() {
  const { data } = useAnomalies();
  const anomalies = data?.anomalies ?? [];
  if (anomalies.length === 0) return null;
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 12 }}>
        <div className="section-title">Anomalies détectées</div>
        <span className="text-tertiary" style={{ fontSize: 12.5 }}>
          par rapport à {data?.checkedAt ? "la référence sur 14 jours" : "—"}
        </span>
      </div>
      <div className="row-list">
        {anomalies.map((a) => (
          <div className="row" key={`${a.hostId}:${a.metric}`}>
            <span className="row__primary">
              {a.hostName} · {a.metricLabel}
            </span>
            <span className="mono text-tertiary" style={{ width: 150 }}>
              {a.current} % vs {a.baselineMean} % en moyenne (z={a.zScore})
            </span>
            <span className="mono text-tertiary" style={{ width: 90 }}>
              {formatRelativeTime(a.detectedAt)}
            </span>
            <StatusBadge status="warning" />
          </div>
        ))}
      </div>
    </div>
  );
}

function UptimeKumaPanel() {
  const { data } = useUptimeKumaMonitors(); const probes = useProbes();
  if (data?.available === false) {
    return (
      <EmptyState
        title="Uptime Kuma non configuré"
        help="Activez l’intégration Uptime Kuma dans Administration › Intégrations (adresse et identifiants). Réglages d’environnement équivalents : UPTIME_KUMA_ENABLED, UPTIME_KUMA_URL, UPTIME_KUMA_API_KEY."
      />
    );
  }
  const instances = probes.data?.instances ?? [];   // the probes report: one entry per instance with its vantage point, freshness, counters
  if (instances.length > 1) {
    // several instances: never merged — each keeps its vantage point, its freshness and its own failure
    return (
      <div className="card" data-testid="kuma-instances">
        <div className="page__header" style={{ marginBottom: 12 }}>
          <div className="section-title">Uptime Kuma</div>
          <OpenLinkButton linkKey="uptimeKuma" label="Ouvrir Uptime Kuma" />
        </div>
        {instances.map((p) => (
          <div key={p.id} data-testid="kuma-instance" style={{ marginBottom: 14 }}>
            <div className="row__primary"><strong>{p.label}</strong> <span className="text-tertiary">· {VANTAGE_LABEL[p.vantage]}{p.available && p.checkedAt ? ` · ${formatRelativeTime(p.checkedAt)}` : ""}</span></div>
            {!p.available ? <div className="ds-note" role="status">Instance injoignable : {p.error ?? "raison inconnue"}. Ses sondes ne sont pas comptées comme en panne.</div> : (
              <div className="row-list">{p.monitors.map((m) => (
                <div className="row" key={m.name}><span className="row__primary">{m.name}</span><span className="mono text-tertiary" style={{ width: 90 }}>{m.responseTimeMs !== null ? `${Math.round(m.responseTimeMs)} ms` : "—"}</span><StatusBadge status={m.status === "up" ? "online" : m.status === "down" ? "offline" : "unknown"} /></div>
              ))}</div>
            )}
          </div>
        ))}
      </div>
    );
  }
  const monitors = data?.monitors ?? [];
  if (monitors.length === 0) return null;
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 12 }}>
        <div className="section-title">Uptime Kuma</div>
        <OpenLinkButton linkKey="uptimeKuma" label="Ouvrir Uptime Kuma" />
      </div>
      <div className="row-list">
        {monitors.map((m) => (
          <div className="row" key={m.name}>
            <span className="row__primary">{m.name}</span>
            <span className="mono text-tertiary" style={{ width: 90 }}>
              {m.responseTimeMs !== null ? `${Math.round(m.responseTimeMs)} ms` : "—"}
            </span>
            <StatusBadge status={m.up ? "online" : "offline"} />
          </div>
        ))}
      </div>
    </div>
  );
}

const PERIODS: { label: string; minutes: number; step: number }[] = [
  { label: "1H", minutes: 60, step: 15 },
  { label: "6H", minutes: 360, step: 60 },
  { label: "24H", minutes: 1440, step: 300 },
  { label: "7J", minutes: 10080, step: 1800 },
  { label: "30J", minutes: 43200, step: 7200 },
];

// Every query is filtered by the machine's own instance label: a chart can never show another machine's series or a global one.
const NIC = `device!~"lo|veth.*|docker.*|br-.*|virbr.*"`;
const METRICS: { id: string; label: string; unit: ChartUnit; domain?: [number, number]; query: (i: string) => string }[] = [
  { id: "cpu", label: "Processeur", unit: "%", domain: [0, 100], query: (i) => `100 - (avg by (instance) (rate(node_cpu_seconds_total{instance="${i}",mode="idle"}[2m])) * 100)` },
  { id: "ram", label: "Mémoire", unit: "%", domain: [0, 100], query: (i) => `100 * (1 - (node_memory_MemAvailable_bytes{instance="${i}"} / node_memory_MemTotal_bytes{instance="${i}"}))` },
  { id: "net-rx", label: "Réseau reçu", unit: "o/s", query: (i) => `sum by (instance) (rate(node_network_receive_bytes_total{instance="${i}",${NIC}}[2m]))` },
  { id: "net-tx", label: "Réseau émis", unit: "o/s", query: (i) => `sum by (instance) (rate(node_network_transmit_bytes_total{instance="${i}",${NIC}}[2m]))` },
  { id: "disk-r", label: "Disque : lectures", unit: "o/s", query: (i) => `sum by (instance) (rate(node_disk_read_bytes_total{instance="${i}"}[2m]))` },
  { id: "disk-w", label: "Disque : écritures", unit: "o/s", query: (i) => `sum by (instance) (rate(node_disk_written_bytes_total{instance="${i}"}[2m]))` },
  { id: "fs", label: "Stockage utilisé", unit: "%", domain: [0, 100], query: (i) => `max by (instance) (100 * (1 - node_filesystem_avail_bytes{instance="${i}",mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs"} / node_filesystem_size_bytes{instance="${i}",mountpoint="/",fstype!~"tmpfs|overlay|squashfs|ramfs"}))` },
];

export function Monitoring() {
  const { data: hostsData } = useHosts();
  const { data: available } = usePrometheusAvailable();
  const hosts = hostsData?.hosts ?? [];
  // several machines can be compared on the same chart (up to 4): the chips toggle, at least one stays selected
  const [picked, setPicked] = useState<string[] | null>(null);
  // an explicit choice always wins; otherwise the first machine that is really being measured — a voluntarily stopped or unreachable one would open on an empty chart
  const measurable = (h: (typeof hosts)[number]) => h.state === undefined ? h.status !== "offline" && h.status !== "unknown" : h.state === "operational" || h.state === "degraded" || h.state === "stale";
  // "degraded" is not enough: a machine whose Prometheus target is down is degraded AND returns no figure — a chart opened on it would be empty. First choice: a machine that reports a live measure.
  const hasMeasure = (h: (typeof hosts)[number]) => h.cpuPercent !== undefined || h.ramPercent !== undefined;
  const selectedIds = picked ?? [(hosts.find((h) => measurable(h) && hasMeasure(h)) ?? hosts.find(measurable))?.id ?? hosts[0]?.id ?? ""].filter(Boolean);
  const toggleHost = (id: string) => setPicked((cur) => { const base = cur ?? selectedIds; return base.includes(id) ? (base.length > 1 ? base.filter((x) => x !== id) : base) : base.length >= 4 ? base : [...base, id]; });
  const [metricId, setMetricId] = useState<string>("cpu");
  const [period, setPeriod] = useState(PERIODS[1]);
  const selected = selectedIds.map((id) => hosts.find((h) => h.id === id)).filter((h): h is (typeof hosts)[number] => !!h);
  const metric = METRICS.find((m) => m.id === metricId)!;
  const ranges = useQueries({ queries: selected.map((h) => { const promql = metric.query(h.promInstance ?? `${h.ip}:9100`); return {
    queryKey: ["metrics", "range", promql, period.minutes, period.step], enabled: !!available?.available, refetchInterval: 30_000,
    queryFn: () => api.get<{ available: boolean; samples: { t: number; v: number }[] }>(`/metrics/range?promql=${encodeURIComponent(promql)}&rangeMinutes=${period.minutes}&stepSeconds=${period.step}`) }; }) });
  const isLoading = ranges.some((r) => r.isLoading);

  // phone: the page is split in three sections behind tabs whose counters are the summary (on a wide screen everything stays on one page)
  type Sec = "history" | "capacity" | "probes"; const [sec, setSec] = useState<Sec>("history");
  const cap = useCapacity(); const anomalies = useAnomalies(); const kuma = useUptimeKumaMonitors(); const kumaProbes = useProbes();
  const capCount = (cap.data?.disks ?? []).filter((d) => d.level !== "ok").length + (cap.data?.unmeasured?.length ?? 0) + (anomalies.data?.anomalies?.length ?? 0);
  const probeDown = (kumaProbes.data?.instances ?? []).reduce((s, i) => s + i.counts.down + (i.available ? 0 : 1), 0) || (kuma.data?.monitors ?? []).filter((m) => !m.up).length;

  return (
    <div className="page page--wide">
      <PageHeader title="Supervision" actions={<>
          <OpenLinkButton linkKey="grafana" label="Ouvrir dans Grafana" />
        </>} />

      <div className="mon-tabs">
        <Segmented<Sec> label="Sections de la supervision" value={sec} onChange={setSec} options={[{ value: "history", label: "Historique" }, { value: "capacity", label: "Capacité", count: capCount || undefined }, { value: "probes", label: "Sondes", count: probeDown || undefined }]} />
      </div>
      <div className={`mon-sec${sec === "history" ? " is-active" : ""}`}>
      {available?.available === false ? (
        <EmptyState
          title="Prometheus n’est pas configuré"
          description="Les graphiques sont désactivés."
          help="Activez l’intégration Prometheus dans Administration › Intégrations (adresse et identifiants). Réglages d’environnement équivalents : PROMETHEUS_ENABLED, PROMETHEUS_URL."
        />
      ) : (
        <>
          <div className="card" style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {hosts.map((h) => (
                <button key={h.id} aria-pressed={selectedIds.includes(h.id)} className={`btn btn--sm ${selectedIds.includes(h.id) ? "btn--primary" : "btn--ghost"}`} onClick={() => toggleHost(h.id)}>
                  {h.name}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {METRICS.map((m) => (
                <button key={m.id} className={`btn btn--sm ${metricId === m.id ? "btn--primary" : "btn--ghost"}`} onClick={() => setMetricId(m.id)}>
                  {m.label}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
              {PERIODS.map((p) => (
                <button key={p.label} className={`btn btn--sm ${period.label === p.label ? "btn--primary" : "btn--ghost"}`} onClick={() => setPeriod(p)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            {isLoading ? (
              <EmptyState title="Chargement…" />
            ) : (
              <MetricChart series={selected.map((h, i) => ({ key: h.id, label: h.name, samples: ranges[i]?.data?.samples ?? [] }))} unit={metric.unit} domain={metric.domain} label={`${metric.label} · ${selected.map((h) => h.name).join(", ")}`} />
            )}
          </div>
        </>
      )}

      </div>
      <div className={`mon-sec${sec === "capacity" ? " is-active" : ""}`}><CapacityPanel /><AnomaliesPanel /></div>
      <div className={`mon-sec${sec === "probes" ? " is-active" : ""}`}><UptimeKumaPanel /></div>
    </div>
  );
}
