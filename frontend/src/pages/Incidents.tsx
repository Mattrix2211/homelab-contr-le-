import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAckIncident, useAvailability, useIncident, useIncidents, useInfra, useProbes } from "../api/hooks";
import type { Incident } from "../api/types";
import { Card, Field, FormDialog, Kpi, KpiGrid, PageHeader, Segmented } from "../ds";
import { Modal } from "../components/Modal";
import { ErrorState } from "../components/ErrorState";
import { SkeletonGrid } from "../components/Skeleton";
import { formatRelativeTime } from "../lib/format";
import { moreText, plural } from "../lib/plural";
import { KIND_LABEL, PROBE_LABEL, STATUS_LABEL, TIMELINE_LABEL, VANTAGE_LABEL, causeBadge, duration, incidentTitle } from "../lib/incidentText";
import { useAuth } from "../store/auth";
import { useToast } from "../store/toast";

const tone = (s: Incident["severity"]) => (s === "critical" ? "offline" : "warning");
const pct = (v: number | null) => (v === null ? "—" : `${(Math.floor(v * 10000) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`);

function IncidentCard({ i, canAck, onAck, onOpen }: { i: Incident; canAck: boolean; onAck: () => void; onOpen: () => void }) {
  const live = i.members.filter((m) => !m.recoveredAt);
  return (
    <article className="incident" aria-label={incidentTitle(i)}>
      <div className="incident__head">
        <span className={`status-badge status-badge--${i.status === "resolved" ? "online" : tone(i.severity)}`}><span className="status-badge__dot" />{i.status === "resolved" ? "Rétabli" : i.severity === "critical" ? "Critique" : "Avertissement"}</span>
        <h3 className="incident__title">{incidentTitle(i)}</h3>
        <span className="incident__dur mono">{duration(i.durationMs)}</span>
      </div>
      <div className="incident__cause"><span className="incident__tag">{causeBadge(i)}</span> {i.cause}</div>
      <div className="incident__members" aria-label="Ressources touchées">
        {(i.status === "resolved" ? i.members : live).slice(0, 8).map((m) => <Link key={`${m.id}${m.firstDownAt}`} className={`incident__chip${m.recoveredAt ? " is-ok" : ""}`} to={`/infrastructure/${encodeURIComponent(m.id)}`}>{m.name}</Link>)}
        {(i.status === "resolved" ? i.members : live).length > 8 && <span className="text-tertiary">{moreText((i.status === "resolved" ? i.members : live).length - 8)}</span>}
      </div>
      {i.status !== "resolved" && (i.impacted?.length ?? 0) > 0 && (
        <div className="incident__impacted" aria-label="Ressources touchées par ricochet, état non mesurable">
          <span className="text-tertiary">{i.impacted!.length === 1 ? "1 ressource touchée par ricochet" : `${i.impacted!.length} ressources touchées par ricochet`} (elles ne répondent plus ou ne sont plus mesurées, sans être forcément en panne) :</span>{" "}
          {i.impacted!.slice(0, 6).map((m, k) => <span key={m.id}>{k > 0 ? ", " : ""}<Link to={`/infrastructure/${encodeURIComponent(m.id)}`}>{m.name}</Link></span>)}
          {i.impacted!.length > 6 && <span className="text-tertiary"> {moreText(i.impacted!.length - 6)}</span>}
        </div>
      )}
      <div className="incident__foot">
        <span className="text-tertiary">{i.status === "resolved" ? `Du ${new Date(i.openedAt).toLocaleString("fr-FR")} au ${new Date(i.resolvedAt!).toLocaleString("fr-FR")}` : `Depuis ${formatRelativeTime(i.openedAt)}`}{i.status === "acknowledged" && i.acknowledgedBy ? ` · pris en compte par ${i.acknowledgedBy}` : ""}</span>
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {i.status === "open" && canAck && <button className="btn btn--sm" onClick={onAck}>Prendre en compte</button>}
          <button className="btn btn--sm btn--ghost" onClick={onOpen}>Détail</button>
        </span>
      </div>
    </article>
  );
}

function IncidentDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data } = useIncident(id);
  return (
    <Modal title={data ? incidentTitle(data.incident) : "Incident"} onClose={onClose} wide>
      {!data ? <div className="ds-skel" aria-hidden="true"><i /><i /></div> : (
        <>
          <div className="ds-note"><strong>{KIND_LABEL[data.incident.kind]}</strong> · {STATUS_LABEL[data.incident.status]} · durée {data.duration} · {causeBadge(data.incident)}</div>
          <div className="ds-note">{data.incident.cause}</div>
          <div className="section-title" style={{ margin: "12px 0 6px" }}>Historique</div>
          <ol className="incident__tl">
            {data.timeline.map((t, k) => <li key={k}><span className="mono text-tertiary">{new Date(t.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span> <strong>{TIMELINE_LABEL[t.kind] ?? t.kind}</strong>{t.detail ? <span className="text-secondary"> — {t.detail}</span> : null}</li>)}
          </ol>
        </>
      )}
    </Modal>
  );
}

export function Incidents() {
  const { user } = useAuth(); const { push } = useToast();
  const [view, setView] = useState<"open" | "resolved">("open");
  const open = useIncidents("open", 100), done = useIncidents("resolved", 30);
  const probes = useProbes(); const [days, setDays] = useState(30); const avail = useAvailability(days);
  const infra = useInfra(); const ack = useAckIncident();
  const [ackFor, setAckFor] = useState<Incident | null>(null); const [note, setNote] = useState(""); const [detail, setDetail] = useState<string | null>(null);
  const canAck = user?.role === "admin" || user?.role === "operator";
  const planned = useMemo(() => (infra.data?.nodes ?? []).filter((n) => n.review === "accepted" && (n.expected === "stopped" || (n.maintenanceUntil && new Date(n.maintenanceUntil).getTime() > Date.now()))), [infra.data]);
  const list = open.data?.incidents ?? [], history = done.data?.incidents ?? [];

  if (open.isLoading) return <div className="page"><SkeletonGrid /></div>;
  if (open.isError) return <div className="page"><ErrorState title="Incidents indisponibles" description="Impossible de charger les incidents. Réessayez dans un instant." /></div>;
  return (
    <div className="page">
      <PageHeader title="Incidents" />
      <KpiGrid cols={4} compact>
        <Kpi label="Ouverts" value={list.filter((x) => x.status === "open").length} tone={list.some((x) => x.status === "open") ? (list.some((x) => x.status === "open" && x.severity === "critical") ? "crit" : "warn") : "ok"} />
        <Kpi label="Pris en compte" value={list.filter((x) => x.status === "acknowledged").length} tone="muted" />
        <Kpi label="Arrêts volontaires" value={planned.length} tone="muted" sub={planned.length ? "ne sont jamais des pannes" : undefined} />
        <Kpi label="Dernier rétablissement" value={history[0]?.resolvedAt ? formatRelativeTime(history[0].resolvedAt) : "—"} sub={history[0] ? `durée ${duration(history[0].durationMs)}` : undefined} />
      </KpiGrid>

      <div style={{ margin: "16px 0" }}><Segmented mode="tabs" label="Incidents" value={view} onChange={setView} options={[{ value: "open", label: "En cours", count: list.length }, { value: "resolved", label: "Rétablis", count: history.length }]} /></div>
      {view === "open" ? (
        list.length === 0 ? <div className="ds-calm"><span aria-hidden="true">✓</span>Aucun incident en cours</div>
          : <div className="incident-list">{list.map((i) => <IncidentCard key={i.id} i={i} canAck={canAck} onAck={() => { setAckFor(i); setNote(""); }} onOpen={() => setDetail(i.id)} />)}</div>
      ) : history.length === 0 ? <div className="ds-note">Aucun incident rétabli pour l’instant.</div>
        : <div className="incident-list">{history.map((i) => <IncidentCard key={i.id} i={i} canAck={false} onAck={() => undefined} onOpen={() => setDetail(i.id)} />)}</div>}

      <div className="rsheet__grid" style={{ marginTop: 16 }}>
        <Card title="Sources de mesure">
          {!probes.data ? (probes.isError ? <div className="ds-note" role="alert">Sources de mesure indisponibles : impossible de les interroger pour le moment.</div> : <div className="ds-skel" aria-hidden="true"><i /></div>) : probes.data.configured === 0 ? <div className="ds-note">Aucune instance Uptime Kuma n’est configurée.</div> : (
            <div className="row-list">
              {probes.data.instances.map((p) => (
                <div className="row" key={p.id}>
                  <span className="row__primary"><strong>{p.label}</strong> <span className="text-tertiary">{VANTAGE_LABEL[p.vantage]}</span></span>
                  {p.available
                    ? <span className="text-tertiary" style={{ fontSize: 12.5 }}>{p.counts.up} en ligne{p.counts.down ? ` · ${p.counts.down} en panne` : ""}{p.counts.maintenance ? ` · ${p.counts.maintenance} en maintenance` : ""} · {p.checkedAt ? formatRelativeTime(p.checkedAt) : ""}</span>
                    : <span className="status-badge status-badge--unknown"><span className="status-badge__dot" />Injoignable : {p.error ?? "—"}</span>}
                </div>
              ))}
            </div>
          )}
          {probes.data && probes.data.configured > 0 && !probes.data.independentConfigured && <div className="ds-note" role="status">Aucune sonde indépendante : si Squale ou son hôte s’arrête, rien ne pourra le signaler.</div>}
          {(probes.data?.disagreements ?? []).map((d) => (
            <div className="ds-note" key={d.nodeId}><strong>Désaccord — {d.name}</strong> : {d.views.map((v) => `${v.label} (${VANTAGE_LABEL[v.vantage].toLowerCase()}) ${PROBE_LABEL[v.status]?.toLowerCase() ?? v.status}`).join(" ; ")}</div>
          ))}
        </Card>
        <Card title="Maintenance et arrêts volontaires">
          {planned.length === 0 ? <div className="ds-note">Aucune ressource en maintenance ni arrêtée volontairement.</div> : (
            <div className="row-list">{planned.map((n) => <Link className="row" key={n.id} to={`/infrastructure/${encodeURIComponent(n.id)}`}><span className="row__primary">{n.name}</span><span className="text-tertiary" style={{ fontSize: 12.5 }}>{n.maintenanceUntil && new Date(n.maintenanceUntil).getTime() > Date.now() ? `maintenance jusqu’au ${new Date(n.maintenanceUntil).toLocaleString("fr-FR")}${n.maintenanceReason ? ` · ${n.maintenanceReason}` : ""}` : "arrêt volontaire"}</span></Link>)}</div>
          )}
        </Card>
      </div>

      <Card title="Disponibilité" actions={<Segmented label="Période" value={String(days) as "7" | "30" | "90"} onChange={(v) => setDays(Number(v))} size="sm" options={[{ value: "7", label: "7 j" }, { value: "30", label: "30 j" }, { value: "90", label: "90 j" }]} />}>
        {!avail.data ? <div className="ds-skel" aria-hidden="true"><i /></div> : !avail.data.recordedSince ? (<>{avail.data.resources.filter((r) => r.indeterminate).map((r) => <div className="row" key={r.id}><span className="row__primary">{r.name}</span><span className="mono">Indéterminée</span><span className="text-tertiary" style={{ fontSize: 12.5 }}>arrêt volontaire sur toute la période</span></div>)}<div className="ds-note">Aucune mesure d’incident enregistrée pour le moment : la disponibilité est inconnue, pas de 100 % affiché.</div></>) : (
          <>
            <div className="ds-note">Mesures de Squale depuis le {new Date(avail.data.recordedSince).toLocaleDateString("fr-FR")}. Les arrêts volontaires et maintenances ne comptent pas comme indisponibilité.</div>
            <div className="row-list">
              {avail.data.resources.filter((r) => r.outages > 0 || r.indeterminate).slice(0, 12).map((r) => <div className="row" key={r.id}><span className="row__primary">{r.name}</span><span className="mono">{r.indeterminate ? "Indéterminée" : pct(r.availability)}</span><span className="text-tertiary" style={{ fontSize: 12.5 }}>{r.indeterminate ? "arrêt volontaire sur toute la période" : `${plural(r.outages, "panne", "pannes")} · ${duration(r.downMs)}`}{r.partialWindow && !r.indeterminate ? ` · mesurée sur ${r.observedDays} j` : ""}</span></div>)}
              {avail.data.resources.every((r) => r.outages === 0 && !r.indeterminate) && <div className="ds-note">Aucune indisponibilité mesurée sur la période.</div>}
              {avail.data.probes.slice(0, 12).map((p) => <div className="row" key={`${p.instanceId}${p.monitor}`}><span className="row__primary">{p.monitor} <span className="text-tertiary">{p.label}</span></span><span className="mono">{p.availability === null ? "Indéterminée" : pct(p.availability)}</span></div>)}
            </div>
          </>
        )}
      </Card>

      {ackFor && (
        <FormDialog title="Prendre en compte" submitLabel="Prendre en compte" onClose={() => setAckFor(null)}
          onSubmit={async () => { try { await ack.mutateAsync({ id: ackFor.id, note: note.trim() || undefined }); push("success", "Incident pris en compte"); setAckFor(null); } catch (e) { push("error", e instanceof Error ? e.message : "Impossible de prendre en compte"); } }}>
          <div className="ds-note">{incidentTitle(ackFor)} — cela n’arrête ni ne résout rien : l’incident reste suivi jusqu’au rétablissement.</div>
          <Field label="Note (facultative)"><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
        </FormDialog>
      )}
      {detail && <IncidentDetail id={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
