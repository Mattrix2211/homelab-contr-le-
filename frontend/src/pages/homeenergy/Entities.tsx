import { InfoButton } from "../../components/InfoButton";
import { useEffect, useMemo, useState } from "react";
import { useHomeDiscover, useHomeEntities, useHomeMutations, type HomeDiscovered, type HomeEntityConfig, type HomeKind } from "../../api/homeenergy";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { useToast } from "../../store/toast";

const KIND_LABEL: Record<HomeKind, string> = {
  temperature: "Températures", humidity: "Humidités", power: "Puissance (W)", energy: "Énergie (kWh)", sensor: "Autres capteurs",
  climate: "Thermostats", light: "Lumières", switch: "Prises et interrupteurs", cover: "Volets", scene: "Scènes",
};
const KINDS = Object.keys(KIND_LABEL) as HomeKind[];

export function Entities({ h }: { h: string }) {
  const { data: current } = useHomeEntities(h);
  const { data: found, isLoading, error } = useHomeDiscover(h, true);
  const m = useHomeMutations(h);
  const { push } = useToast();
  const [draft, setDraft] = useState<Record<string, HomeEntityConfig>>({});
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | HomeKind>("all");

  useEffect(() => {
    if (current && !loaded) { setDraft(Object.fromEntries((current.entities ?? []).map((e) => [e.entityId, e]))); setLoaded(true); }
  }, [current, loaded]);

  const list = useMemo(() => {
    const all = found?.entities ?? [];
    const known = new Set(all.map((e) => e.entityId));
    // selected entities Home Assistant no longer lists stay visible, so they can be removed
    const orphans: HomeDiscovered[] = Object.values(draft).filter((d) => !known.has(d.entityId)).map((d) => ({ entityId: d.entityId, name: d.label, domain: d.entityId.split(".")[0], kind: d.kind, room: d.room, state: "missing", unit: "", commandable: ["light", "switch", "input_boolean", "cover", "scene", "climate"].includes(d.entityId.split(".")[0]), selected: true }));
    const needle = q.trim().toLowerCase();
    return [...all, ...orphans].filter((e) => (kind === "all" || e.kind === kind) && (!needle || `${e.name} ${e.entityId} ${e.room}`.toLowerCase().includes(needle)));
  }, [found, draft, q, kind]);

  const toggle = (e: HomeDiscovered) => setDraft((d) => {
    const n = { ...d };
    if (n[e.entityId]) delete n[e.entityId]; else n[e.entityId] = { entityId: e.entityId, label: e.name, room: e.room, kind: e.kind, commandable: false };
    return n;
  });
  const patch = (id: string, p: Partial<HomeEntityConfig>) => setDraft((d) => ({ ...d, [id]: { ...d[id], ...p } }));
  const count = Object.keys(draft).length;
  const cmdCount = Object.values(draft).filter((d) => d.commandable).length;

  if (error) return <div className="card"><ErrorState title="Impossible de lister les entités" description={error instanceof Error ? error.message : "Erreur"} /></div>;
  return (
    <div className="card">
      <div className="page__header" style={{ marginBottom: 8 }}>
        <div className="section-title">Entités affichées · {count} · pilotables : {cmdCount}</div>
        <button className="btn btn--primary btn--sm" disabled={m.saveEntities.isPending} onClick={() => m.saveEntities.mutate(Object.values(draft), { onSuccess: () => push("success", "Sélection enregistrée"), onError: (e) => push("error", e instanceof Error ? e.message : "Enregistrement impossible") })}>Enregistrer la sélection</button>
      </div>
      <InfoButton title="Entités">Cochez ce qui doit apparaître. « Pilotable » autorise le tableau de bord à commander l’entité (lumières, prises, volets, scènes, thermostats uniquement) ; sans cette case, elle reste en lecture seule.</InfoButton>
      <div className="home-filters">
        <label className="field">Rechercher<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom, pièce, identifiant…" /></label>
        <label className="field">Type
          <select value={kind} onChange={(e) => setKind(e.target.value as "all" | HomeKind)}>
            <option value="all">Tous</option>
            {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
      </div>
      {!isLoading && list.length === 0 ? <EmptyState title="Aucune entité" description="Home Assistant n’expose rien de compatible, ou le filtre est trop strict." /> : (
        <div className="row-list">
          {list.slice(0, 300).map((e) => {
            const d = draft[e.entityId];
            return (
              <div className="row home-pick" key={e.entityId}>
                <label className="home-pick__main">
                  <input type="checkbox" checked={!!d} onChange={() => toggle(e)} aria-label={`Afficher ${e.name}`} />
                  <span><span className="row__primary">{e.name}</span><div className="row__secondary">{KIND_LABEL[e.kind]} · {e.entityId}{e.state === "missing" ? " · introuvable dans Home Assistant" : e.state === "unavailable" ? " · indisponible" : ""}</div></span>
                </label>
                {d && (
                  <div className="home-pick__edit">
                    <label className="field">Nom affiché<input value={d.label} maxLength={60} onChange={(ev) => patch(e.entityId, { label: ev.target.value })} /></label>
                    <label className="field">Pièce<input value={d.room} maxLength={40} onChange={(ev) => patch(e.entityId, { room: ev.target.value })} /></label>
                    {e.commandable && <label className="home-check"><input type="checkbox" checked={d.commandable} onChange={(ev) => patch(e.entityId, { commandable: ev.target.checked })} aria-label={`Pilotable : ${e.name}`} /> Pilotable</label>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {list.length > 300 && <div className="text-tertiary" style={{ fontSize: 12 }}>300 premières entités affichées : affinez la recherche.</div>}
    </div>
  );
}
