import { useState } from "react";
import { useCapacity, useSetCapacityThresholds } from "../api/hooks";
import { useAuth } from "../store/auth";
import { InfoButton } from "./InfoButton";
import { StatusBadge } from "./StatusBadge";
import { formatBytes } from "../lib/format";
import type { CapacityForecast, CapacityView } from "../api/types";

const SRC = { cadvisor: "cAdvisor", agent: "agent Docker", none: "" } as const;
const fmtDays = (d: number | null) => (d === null ? "—" : d >= 365 ? "plus d’un an" : `${Math.round(d)} j`);

function Forecast({ f }: { f: CapacityForecast }) {
  if (f.kind === "growing" && f.daysToFullRange) {
    const [lo, hi] = f.daysToFullRange;
    const whole = (d: number) => (d >= 90 ? Math.round(d / 10) * 10 : Math.round(d)); const a = whole(lo ?? 0), b = hi == null ? null : whole(hi);
    return <span title={`Prévision linéaire sur ${f.historyDays} jours d’historique`}>Saturation estimée dans <strong>{b === null ? `plus de ${a} jours` : b <= a ? `environ ${a} jour${a > 1 ? "s" : ""}` : `${a} à ${b} jours`}</strong> <span className="text-tertiary">· confiance {f.confidence}</span></span>;
  }
  if (f.kind === "rotating" || f.kind === "unavailable") return <span className="text-tertiary" title={f.note}>{f.kind === "rotating" ? "Rotation détectée : pas de saturation annoncée" : "Pas de prévision"}</span>;
  return <span className="text-tertiary">{f.kind === "insufficient_history" ? "Prévision impossible : historique trop court" : f.kind === "stable" ? "Stable" : f.kind === "shrinking" ? "En baisse" : "Tendance trop irrégulière pour une date"}</span>;
}

function Ranking({ title, unit, r }: { title: string; unit: string; r: CapacityView["topCpu"] }) {
  const max = Math.max(1, ...r.items.map((i) => i.value));
  return (
    <div>
      <div className="text-tertiary" style={{ fontSize: 12.5, marginBottom: 6 }}>{title}{r.source !== "none" && ` · source ${SRC[r.source]}`}</div>
      {r.items.length === 0 ? <div className="text-tertiary" style={{ fontSize: 13 }}>Aucune mesure disponible.</div> : r.items.map((i) => (
        <div key={i.name} style={{ display: "grid", gridTemplateColumns: "minmax(80px,1fr) 2fr auto", gap: 8, alignItems: "center", padding: "3px 0" }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{i.name}</span>
          <span style={{ background: "var(--color-surface-2, rgba(255,255,255,.06))", borderRadius: 4, height: 6 }}><span style={{ display: "block", width: `${(i.value / max) * 100}%`, height: 6, borderRadius: 4, background: "var(--color-accent, #22b8cf)" }} /></span>
          <span className="mono">{i.value.toLocaleString("fr-FR")} {unit}</span>
        </div>
      ))}
    </div>
  );
}

export function CapacityPanel() {
  const { user } = useAuth();
  const { data, isLoading, isError } = useCapacity();
  const save = useSetCapacityThresholds();
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  if (isLoading) return <div className="card" data-testid="capacity-loading"><div className="section-title">Capacité</div><div className="text-tertiary">Chargement…</div></div>;
  if (isError || !data) return <div className="card" data-testid="capacity-error"><div className="section-title">Capacité</div><div className="text-tertiary">Indicateurs de capacité indisponibles pour le moment.</div></div>;
  if (!data.thresholds) return null;   // an unusable answer is a missing panel, never a broken page
  const t = data.thresholds;
  return (
    <div className="card" data-testid="capacity-panel" style={{ display: "grid", gap: 16 }}>
      <div className="page__header" style={{ marginBottom: 0 }}>
        <div className="section-title">Capacité <InfoButton title="Comment lire ces chiffres">
          <p>Les classements viennent de cAdvisor (via Prometheus) ou, à défaut, de l’agent Docker. Les prévisions sont une extrapolation linéaire de l’historique Prometheus : elles exigent au moins {t.minHistoryDays} jours de mesures, donnent une fourchette et un niveau de confiance, et ne sont jamais une certitude.</p>
          <p><strong>Trois couches différentes.</strong> Le <em>disque physique</em> est le matériel (état SMART, vu par TrueNAS ou Proxmox) ; le <em>volume logique</em> (LVM, pool ZFS) découpe ou regroupe des disques ; le <em>système de fichiers</em> est ce que l’on remplit. Cette page mesure le dernier niveau, le seul que voient les mesures de la machine : l’indication à côté du point de montage dit sur quoi il repose quand l’information est connue. Un même support monté à plusieurs endroits n’est compté qu’une fois.</p>
        </InfoButton></div>
        {user?.role === "admin" && <button className="btn btn--sm btn--ghost" onClick={() => { setEdit(!edit); setForm({ diskWarnPercent: String(t.diskWarnPercent), diskCritPercent: String(t.diskCritPercent), forecastWarnDays: String(t.forecastWarnDays), minHistoryDays: String(t.minHistoryDays) }); }}>Seuils d’alerte</button>}
      </div>
      {edit && (
        <form style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }} onSubmit={(e) => { e.preventDefault(); save.mutate(Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v)])), { onSuccess: () => setEdit(false) }); }}>
          {([["diskWarnPercent", "Avertissement disque (%)"], ["diskCritPercent", "Critique disque (%)"], ["forecastWarnDays", "Alerte si saturation sous (jours)"], ["minHistoryDays", "Historique minimum (jours)"]] as const).map(([k, l]) => (
            <label key={k} style={{ display: "grid", gap: 4, fontSize: 12.5 }}>{l}<input className="input mono" style={{ width: 90 }} inputMode="numeric" value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
          ))}
          <button className="btn btn--sm btn--primary" disabled={save.isPending}>Enregistrer</button>
          {save.isError && <span role="alert" style={{ color: "var(--color-danger, #f87171)" }}>Seuils incohérents : l’avertissement doit rester sous le seuil critique.</span>}
        </form>
      )}
      {data.reason && <div className="text-tertiary" data-testid="capacity-reason">{data.reason}</div>}
      <div>
        <div className="text-tertiary" style={{ fontSize: 12.5, marginBottom: 6 }}>Occupation des disques et saturation estimée</div>
        {data.disks.length === 0 ? <div className="text-tertiary" style={{ fontSize: 13 }}>Aucune mesure d’occupation disque.</div> : (
          <div className="row-list">
            {data.disks.map((d) => (
              <div className="row" key={`${d.hostId}:${d.mountpoint}`} data-testid="capacity-disk">
                <span className="row__primary">{d.hostName} · <span className="mono">{d.mountpoint}</span>{d.sizeBytes ? <span className="text-tertiary" style={{ fontSize: 12.5 }} data-testid="capacity-bytes" title={d.source ?? undefined}> · {formatBytes(d.usedBytes ?? undefined)} utilisés sur {formatBytes(d.sizeBytes)}{d.availBytes != null ? ", " + formatBytes(d.availBytes) + " libres" : ""}</span> : null}{d.layer && d.layer.kind !== "unknown" && <span className="text-tertiary" style={{ fontSize: 12.5 }} data-testid="capacity-layer" title={`Système de fichiers ${d.layer.fstype || "?"} sur ${d.layer.device || "support inconnu"}${d.alsoMountedAt?.length ? ` — aussi monté sur ${d.alsoMountedAt.join(", ")}` : ""}`}> · {d.layer.label.toLowerCase()}</span>}{d.freshness === "historical" && <span className="text-tertiary" style={{ fontSize: 12.5 }}> · {d.voluntaryStop ? "arrêt volontaire" : "mesure ancienne"}, dernière valeur le {d.lastSampleAt ? new Date(d.lastSampleAt).toLocaleDateString("fr-FR") : "date inconnue"}</span>}</span>
                <span className="mono" style={{ width: 70 }}>{d.usedPercent === null ? "—" : `${d.usedPercent} %`}</span>
                <span style={{ flex: 1, minWidth: 220 }}><Forecast f={d.forecast} /></span>
                {d.trend && <span className="mono text-tertiary" title="Moyenne des 7 derniers jours contre les 7 jours précédents">{d.trend.delta > 0 ? "+" : ""}{d.trend.delta} pt/7 j</span>}
                {d.freshness === "historical" ? <StatusBadge status="unknown" label="Historique" /> : <StatusBadge status={d.level === "critical" ? "offline" : d.level === "warning" ? "warning" : "online"} label={d.level === "critical" ? "Critique" : d.level === "warning" ? "Avertissement" : "Normal"} />}
              </div>
            ))}
          </div>
        )}
      </div>
      {data.unmeasured?.length > 0 && (
        <div data-testid="capacity-unmeasured">
          <div className="text-tertiary" style={{ fontSize: 12.5, marginBottom: 6 }}>Sans mesure de capacité</div>
          <div className="row-list">{data.unmeasured.map((u) => <div className="row" key={u.hostId}><span className="row__primary">{u.hostName}</span><span className="text-tertiary" style={{ flex: 1, fontSize: 13 }}>{u.reason}</span></div>)}</div>
        </div>
      )}
      {data.hostTrends.some((h) => h.trend.abnormal) && (
        <div data-testid="capacity-abnormal">
          <div className="text-tertiary" style={{ fontSize: 12.5, marginBottom: 6 }}>Évolutions de consommation inhabituelles</div>
          {data.hostTrends.filter((h) => h.trend.abnormal).map((h) => (
            <div key={`${h.hostId}${h.metric}`}>{h.hostName} · {h.metric === "cpu" ? "CPU" : "RAM"} : <span className="mono">{h.trend.priorAvg} % → {h.trend.recentAvg} %</span> <span className="text-tertiary">(moyenne 7 j contre les 7 j précédents)</span></div>
          ))}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(260px,1fr))", gap: 20 }}>
        <Ranking title="Conteneurs · CPU" unit="%" r={data.topCpu} />
        <Ranking title="Conteneurs · mémoire" unit="Mio" r={data.topRam} />
      </div>
      <div className="text-tertiary" style={{ fontSize: 12.5 }} data-testid="capacity-storage-note">Plus gros consommateurs de stockage : non mesurable<InfoButton title="Pourquoi ce n’est pas mesuré">{data.topStorage.reason}</InfoButton></div>
    </div>
  );
}
