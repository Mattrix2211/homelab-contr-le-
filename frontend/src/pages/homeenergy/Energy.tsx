import { InfoButton } from "../../components/InfoButton";
import { useEffect, useState } from "react";
import { useHomeEnergy, useHomeEnergySettings, useHomeEntities, useHomeMutations, type HomeAmount } from "../../api/homeenergy";
import { EmptyState } from "../../components/EmptyState";
import { ErrorState } from "../../components/ErrorState";
import { useToast } from "../../store/toast";
import { EnergyChart } from "./EnergyChart";
import { fmtNum } from "./Dashboard";

const euro = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }));
const parse = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

function Tile({ label, a }: { label: string; a?: HomeAmount }) {
  return (
    <div className="card home-tile">
      <div className="text-tertiary" style={{ fontSize: 12 }}>{label}</div>
      <div className="home-tile__value mono">{a ? `${fmtNum(a.kwh, 2)} kWh` : "—"}</div>
      <div className="text-secondary" style={{ fontSize: 13 }}>{a ? (a.cost === null ? "Tarif non renseigné" : euro(a.cost)) : ""}</div>
    </div>
  );
}

function Settings({ h }: { h: string }) {
  const { data: s } = useHomeEnergySettings(h);
  const { data: ents } = useHomeEntities(h);
  const m = useHomeMutations(h);
  const { push } = useToast();
  const [f, setF] = useState({ power: "", energy: "", price: "", offpeak: false, opPrice: "", opStart: "22:00", opEnd: "06:00" });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (s && !loaded) {
      const o = s.tariff?.offpeak;
      setF({ power: s.powerEntity ?? "", energy: s.energyEntity ?? "", price: s.tariff?.priceKwh != null ? String(s.tariff.priceKwh).replace(".", ",") : "", offpeak: !!o, opPrice: o ? String(o.priceKwh).replace(".", ",") : "", opStart: o?.start ?? "22:00", opEnd: o?.end ?? "06:00" });
      setLoaded(true);
    }
  }, [s, loaded]);
  const all = ents?.entities ?? [];
  const powers = all.filter((e) => e.kind === "power"), energies = all.filter((e) => e.kind === "energy");
  const price = parse(f.price), opPrice = parse(f.opPrice);
  const valid = (price === null || (Number.isFinite(price) && price >= 0)) && (!f.offpeak || (opPrice !== null && Number.isFinite(opPrice) && opPrice >= 0 && price !== null && f.opStart !== f.opEnd));
  const save = () => m.saveEnergy.mutate(
    { powerEntity: f.power || null, energyEntity: f.energy || null, tariff: { priceKwh: price, offpeak: f.offpeak && opPrice !== null ? { priceKwh: opPrice, start: f.opStart, end: f.opEnd } : null } },
    { onSuccess: () => push("success", "Réglages énergie enregistrés"), onError: (e) => push("error", e instanceof Error ? e.message : "Enregistrement impossible") },
  );
  return (
    <div className="card">
      <div className="section-title">Capteurs et tarif</div>
      {powers.length === 0 && energies.length === 0 && <p className="text-tertiary" style={{ fontSize: 12.5 }}>Sélectionnez d’abord un capteur de puissance ou d’énergie dans l’onglet Entités.</p>}
      <div className="home-form">
        <label className="field">Capteur de puissance (W)
          <select value={f.power} onChange={(e) => setF({ ...f, power: e.target.value })}><option value="">Aucun</option>{powers.map((e) => <option key={e.entityId} value={e.entityId}>{e.label} ({e.entityId})</option>)}</select>
        </label>
        <label className="field">Compteur d’énergie (kWh, total croissant)
          <select value={f.energy} onChange={(e) => setF({ ...f, energy: e.target.value })}><option value="">Aucun</option>{energies.map((e) => <option key={e.entityId} value={e.entityId}>{e.label} ({e.entityId})</option>)}</select>
        </label>
        <label className="field">Prix du kWh (€)<input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="ex. 0,25" /></label>
        <label className="home-check"><input type="checkbox" checked={f.offpeak} onChange={(e) => setF({ ...f, offpeak: e.target.checked })} /> Heures creuses (prix différent)</label>
        {f.offpeak && (
          <>
            <label className="field">Prix en heures creuses (€/kWh)<input inputMode="decimal" value={f.opPrice} onChange={(e) => setF({ ...f, opPrice: e.target.value })} /></label>
            <label className="field">Début<input type="time" value={f.opStart} onChange={(e) => setF({ ...f, opStart: e.target.value })} /></label>
            <label className="field">Fin<input type="time" value={f.opEnd} onChange={(e) => setF({ ...f, opEnd: e.target.value })} /></label>
          </>
        )}
      </div>
      <InfoButton title="Méthode de calcul">Avec un compteur d’énergie, la consommation en est déduite (remises à zéro gérées) ; sinon la puissance est intégrée dans le temps. Le prix « normal » s’applique hors heures creuses.</InfoButton>
      <button className="btn btn--primary" disabled={!valid || m.saveEnergy.isPending} onClick={save}>Enregistrer</button>
    </div>
  );
}

export function Energy({ h, canWrite }: { h: string; canWrite: boolean }) {
  const { data, isLoading, error } = useHomeEnergy(h);
  const daily = data?.daily ?? [];
  return (
    <>
      {error ? <div className="card"><ErrorState title="Consommation indisponible" description={`${error instanceof Error ? error.message : "Erreur"}. Aucune valeur n’est estimée tant que Home Assistant ne répond pas.`} /></div>
        : !isLoading && !data?.configured ? <div className="card"><EmptyState title="Énergie non configurée" description={canWrite ? "Choisissez un capteur de puissance ou un compteur d’énergie ci-dessous." : "Un membre avec accès en écriture doit choisir les capteurs."} /></div>
        : data?.error === "unsupported_unit" ? <div className="card"><ErrorState title="Unité non prise en charge" description={`Le capteur utilise l’unité « ${data.unit ?? "?"} » (kWh, Wh, MWh, W ou kW attendus).`} /></div>
        : data?.configured && (
          <>
            <div className="grid home-tiles">
              <Tile label="Aujourd’hui" a={data.today} />
              <Tile label="Ce mois-ci" a={data.month} />
              <Tile label="30 derniers jours" a={data.last30} />
              <div className="card home-tile">
                <div className="text-tertiary" style={{ fontSize: 12 }}>Puissance actuelle</div>
                <div className="home-tile__value mono">{data.currentPowerW != null ? `${fmtNum(data.currentPowerW, 0)} W` : "—"}</div>
                <div className="text-secondary" style={{ fontSize: 13 }}>{data.source === "energy" ? "Compteur d’énergie" : "Puissance intégrée"}</div>
              </div>
            </div>
            <div className="card">
              <div className="section-title">Consommation journalière (kWh)</div>
              {daily.some((d) => d.kwh !== null) ? <EnergyChart daily={daily} /> : <EmptyState title="Pas encore d’historique" description="Home Assistant n’a renvoyé aucune mesure exploitable pour ce capteur." />}
              {data.dataSince && <div className="text-tertiary" style={{ fontSize: 12 }}>Données disponibles depuis le {new Date(data.dataSince).toLocaleDateString("fr-FR")} : les jours précédents ne sont pas comptés.</div>}
              <InfoButton title="Estimation">Estimation à partir de l’historique Home Assistant (jours calculés à l’heure du serveur), à comparer à votre facture.</InfoButton>
            </div>
          </>
        )}
      {canWrite && <Settings h={h} />}
    </>
  );
}
