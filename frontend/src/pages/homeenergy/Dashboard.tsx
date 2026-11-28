import { useState } from "react";
import { useHomeDashboard, useHomeMutations, type HomeCommand, type HomeDashEntity } from "../../api/homeenergy";
import { ConfirmModal } from "../../components/ConfirmModal";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { useToast } from "../../store/toast";

export const fmtNum = (n: number, digits = 1) => n.toLocaleString("fr-FR", { maximumFractionDigits: digits });
const ago = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? "à l’instant" : m < 60 ? `il y a ${m} min` : m < 2880 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`;
};
const STATE_FR: Record<string, string> = { on: "Allumé", off: "Éteint", open: "Ouvert", closed: "Fermé", opening: "Ouverture…", closing: "Fermeture…", heat: "Chauffage", cool: "Climatisation", auto: "Auto", heat_cool: "Auto" };

const WARN: Record<string, { label: string; css: string }> = {
  unavailable: { label: "Indisponible", css: "offline" }, missing: { label: "Introuvable dans Home Assistant", css: "offline" }, stale: { label: "Données anciennes", css: "warning" },
};

interface Pending { title: string; body: string; run: () => void }

function Controls({ e, canWrite, send }: { e: HomeDashEntity; canWrite: boolean; send: (c: HomeCommand, opts?: { temperature?: number; confirm?: { title: string; body: string } }) => void }) {
  const [setpoint, setSetpoint] = useState<string>("");
  if (!e.commandable || !canWrite || e.status === "unavailable" || e.status === "missing") return null;
  const name = `${e.room ? `${e.room} ` : ""}${e.label}`;
  if (e.kind === "light" || e.kind === "switch") {
    const on = e.state === "on";
    return <button className="btn btn--sm btn--ghost" aria-label={`${on ? "Éteindre" : "Allumer"} ${name}`} onClick={() => send(on ? "turn_off" : "turn_on")}>{on ? "Éteindre" : "Allumer"}</button>;
  }
  if (e.kind === "scene") return <button className="btn btn--sm btn--ghost" aria-label={`Activer la scène ${name}`} onClick={() => send("activate")}>Activer</button>;
  if (e.kind === "cover") {
    return (
      <span className="home-controls">
        <button className="btn btn--sm btn--ghost" aria-label={`Ouvrir ${name}`} onClick={() => send("open", { confirm: { title: "Ouvrir le volet", body: `Ouvrir « ${name} » ?` } })}>Ouvrir</button>
        <button className="btn btn--sm btn--ghost" aria-label={`Fermer ${name}`} onClick={() => send("close", { confirm: { title: "Fermer le volet", body: `Fermer « ${name} » ?` } })}>Fermer</button>
      </span>
    );
  }
  if (e.kind === "climate") {
    const n = Number((setpoint || String(e.target ?? "")).replace(",", "."));
    const ok = Number.isFinite(n) && setpoint.trim() !== "" ? n >= e.minTemp && n <= e.maxTemp : false;
    return (
      <span className="home-controls">
        <label className="field home-setpoint">Consigne (°C)
          <input inputMode="decimal" aria-label={`Consigne ${name}`} value={setpoint} placeholder={e.target !== null ? fmtNum(e.target) : ""} onChange={(ev) => setSetpoint(ev.target.value)} />
        </label>
        <button className="btn btn--sm btn--primary" disabled={!ok} aria-label={`Régler ${name}`} onClick={() => send("set_temperature", { temperature: n, confirm: { title: "Modifier la consigne", body: `Régler « ${name} » à ${fmtNum(n)} °C ?` } })}>Régler</button>
        {setpoint && !ok && <span className="text-tertiary" style={{ fontSize: 12 }}>Entre {fmtNum(e.minTemp)} et {fmtNum(e.maxTemp)} °C</span>}
      </span>
    );
  }
  return null;
}

function Value({ e }: { e: HomeDashEntity }) {
  const warn = WARN[e.status];
  if (warn && e.status !== "stale") return <span className={`status-badge status-badge--${warn.css}`}><span className="status-badge__dot" />{warn.label}</span>;
  const stale = warn ? <span className={`status-badge status-badge--${warn.css}`} title={`Dernière mesure ${ago(e.lastUpdated)}`}><span className="status-badge__dot" />{warn.label}</span> : null;
  if (e.kind === "climate")
    return <span className="mono">{e.current !== null ? `${fmtNum(e.current)} °C` : "—"}<span className="text-tertiary"> · consigne {e.target !== null ? `${fmtNum(e.target)} °C` : "—"}</span></span>;
  if (["temperature", "humidity", "power", "energy", "sensor"].includes(e.kind))
    return <span className="home-value">{stale}<span className="mono">{e.value !== null ? `${fmtNum(e.value)} ${e.unit}`.trim() : "—"}</span></span>;
  if (e.kind === "cover") return <span className="mono">{STATE_FR[e.state ?? ""] ?? e.state ?? "—"}{e.position !== null ? ` · ${Math.round(e.position)} %` : ""}</span>;
  if (e.kind === "scene") return <span className="text-tertiary">Scène</span>;
  return <span className={`status-badge status-badge--${e.state === "on" ? "online" : "unknown"}`}><span className="status-badge__dot" />{STATE_FR[e.state ?? ""] ?? e.state ?? "—"}</span>;
}

export function Dashboard({ h, canWrite, canConfigure, onConfigure }: { h: string; canWrite: boolean; canConfigure: boolean; onConfigure: () => void }) {
  const { data, isLoading, error } = useHomeDashboard(h);
  const m = useHomeMutations(h);
  const { push } = useToast();
  const [pending, setPending] = useState<Pending | null>(null);
  const rooms = data?.rooms ?? [];
  const alerts = data?.alerts ?? [];

  const execute = (e: HomeDashEntity, command: HomeCommand, temperature?: number) =>
    m.command.mutate({ entityId: e.entityId, command, temperature }, { onSuccess: () => push("success", `${e.label} : commande envoyée`), onError: (err) => push("error", err instanceof Error ? err.message : "Commande impossible"), onSettled: () => setPending(null) });

  if (error) return <div className="card"><ErrorState title="Home Assistant ne répond pas" description={`${error instanceof Error ? error.message : "Erreur"}. Aucune valeur n’est affichée tant que Home Assistant est injoignable.`} /></div>;
  if (!isLoading && rooms.length === 0)
    return <div className="card"><EmptyState title="Aucune entité sélectionnée" description={canConfigure ? "Choisissez les capteurs et appareils à afficher dans l’onglet Entités." : "Un membre avec accès en écriture doit choisir les entités à afficher."} />{canConfigure && <p style={{ textAlign: "center" }}><button className="btn btn--primary" onClick={onConfigure}>Choisir les entités</button></p>}</div>;

  return (
    <>
      {alerts.length > 0 && (
        <div className="card card--status-warning" role="status" aria-label="Alertes de seuil">
          <div className="section-title">Alertes · {alerts.length}</div>
          {alerts.map((a) => <div key={a.ruleId} className="row"><span className="row__primary">{a.label}</span><span className="mono">{fmtNum(a.value)} {a.unit} {a.op === "lt" ? "<" : ">"} {fmtNum(a.threshold)}</span></div>)}
        </div>
      )}
      <div className="grid home-rooms">
        {rooms.map((r) => (
          <section className="card" key={r.room} aria-label={r.room}>
            <div className="section-title">{r.room}</div>
            <div className="row-list">
              {(r.entities ?? []).map((e) => (
                <div className="row home-row" key={e.entityId}>
                  <span className="row__primary">{e.label}{e.status === "stale" || e.status === "unavailable" ? <div className="row__secondary">{e.lastUpdated ? `Dernière mise à jour ${ago(e.lastUpdated)}` : ""}</div> : null}</span>
                  <Value e={e} />
                  <Controls e={e} canWrite={canWrite} send={(c, o) => {
                    const go = () => execute(e, c, o?.temperature);
                    if (o?.confirm) setPending({ ...o.confirm, run: go }); else go();
                  }} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {data?.fetchedAt && <div className="text-tertiary" style={{ fontSize: 12 }}>Mis à jour {ago(data.fetchedAt)} · rafraîchi toutes les 10 s{canWrite ? "" : " · lecture seule"}</div>}
      {pending && <ConfirmModal title={pending.title} body={pending.body} loading={m.command.isPending} onConfirm={pending.run} onCancel={() => setPending(null)} />}
    </>
  );
}
