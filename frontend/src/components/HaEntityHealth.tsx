import { useState } from "react";
import { useHaHealth, type HaGroup } from "../api/hooks";
import { Card } from "../ds/layout";
import { nombreFr } from "../lib/plural";
import { Segmented } from "../ds/controls";
import { InfoButton } from "./InfoButton";

// B3-05e lot 7: why are so many entities not answering? Grouped by integration, device, domain and zone, with the likely causes and how sure we are.
const CERT = { certaine: "Certaine", probable: "Probable", possible: "Possible" } as const;
export function HaEntityHealth() {
  const { data, isLoading } = useHaHealth(); const [by, setBy] = useState<"integration" | "device" | "domain" | "zone">("integration");
  if (isLoading || !data || data.available === false) return null;
  if (data.readable === false) return <Card title="Entités sans réponse"><div className="ds-note" role="status">{data.error}</div></Card>;
  const groups: HaGroup[] | null | undefined = by === "integration" ? data.byIntegration : by === "device" ? data.byDevice : by === "domain" ? data.byDomain : data.byZone;
  const c = data.counts!;
  return (
    <Card title="Entités sans réponse" actions={<InfoButton title="Définitions">Indisponible : l’intégration ou l’appareil ne répond pas. Inconnue : aucune valeur reçue, ce n’est pas forcément une panne. Orpheline : restaurée sans intégration active. Les entités désactivées n’ont pas d’état et l’usage (automatisations, tableaux de bord) n’est pas exposé : ni l’un ni l’autre n’est observable par l’API REST.</InfoButton>}>
      <div className="ds-note">{data.problemEntities} sur {data.totalEntities} · {c.unavailable} indisponibles · {c.unknown} inconnues · {c.orphan} orphelines probables</div>
      {data.enrichment !== "complete" && <div className="ds-note" role="status">Regroupement partiel : l’API de gabarits de Home Assistant n’a pas répondu en entier.</div>}
      {(data.causes ?? []).length > 0 && <div className="row-list">{data.causes!.map((k) => <div className="row" key={k.id}><span className="row__primary">{k.label}</span><span className="mono">{k.count}</span><span className="text-tertiary" style={{ fontSize: 12.5 }}>{CERT[k.certainty]}</span></div>)}</div>}
      <Segmented label="Regrouper par" value={by} onChange={setBy} options={[{ value: "integration", label: "Intégration" }, { value: "device", label: "Appareil" }, { value: "domain", label: "Domaine" }, { value: "zone", label: "Zone" }]} />
      {groups === null || groups === undefined ? <div className="ds-note">Regroupement par intégration indisponible (Home Assistant n’a pas fourni la liste).</div> :
        <div className="row-list">{groups.map((g) => <div className="row" key={g.key}><span className="row__primary">{g.label}</span><span className="mono">{g.total}</span><span className="text-tertiary" style={{ fontSize: 12.5 }}>{nombreFr(g.unavailable, "indisponible")} · {nombreFr(g.unknown, "inconnue")}{g.orphan ? ` · ${nombreFr(g.orphan, "orpheline")}` : ""}{g.share !== null ? ` · ${Math.round(g.share * 100)} % de l’intégration` : ""}</span></div>)}</div>}
    </Card>
  );
}
