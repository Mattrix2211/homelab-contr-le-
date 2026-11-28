import { InfoButton } from "../components/InfoButton";
import { useState } from "react";
import { useMyChannelMutations, useMyChannels } from "../api/calendar";
import { useToast } from "../store/toast";

const KINDS = [
  { kind: "discord", label: "Discord (webhook personnel)", placeholder: "https://discord.com/api/webhooks/…", help: "Serveur Discord › Paramètres du salon › Intégrations › Webhooks. Votre salon privé : personne d’autre ne reçoit ces rappels." },
  { kind: "homeassistant", label: "Application Home Assistant (iPhone)", placeholder: "mobile_app_iphone_de_matthis", help: "Nom du service notify de Home Assistant (ex. mobile_app_iphone). Nécessite l’intégration Home Assistant configurée." },
] as const;

// Reminders go to the in-app bell always, and to the channels below when enabled. Targets are write-only: never displayed.
export function PersonalChannels() {
  const { data } = useMyChannels();
  const m = useMyChannelMutations();
  const { push } = useToast();
  const [vals, setVals] = useState<Record<string, string>>({});
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 4 }}>Mes rappels</div>
      <InfoButton title="Canaux de notification">Les échéances (tâches, jalons, entretien…) apparaissent toujours dans la cloche. Ajoutez un canal pour les recevoir aussi sur votre téléphone.</InfoButton>
      <div style={{ display: "grid", gap: 14 }}>
        {KINDS.map((k) => {
          const ch = data?.channels.find((c) => c.kind === k.kind);
          return (
            <form key={k.kind} style={{ display: "grid", gap: 6 }} onSubmit={(e) => { e.preventDefault(); m.save.mutate({ kind: k.kind, target: vals[k.kind], enabled: true }, { onSuccess: () => { setVals({ ...vals, [k.kind]: "" }); push("success", "Canal enregistré"); }, onError: fail }); }}>
              <label className="field">{k.label}{ch ? " · configuré" : ""}
                <input type="password" autoComplete="off" required placeholder={ch ? "•••••• (saisir pour remplacer)" : k.placeholder} value={vals[k.kind] ?? ""} onChange={(e) => setVals({ ...vals, [k.kind]: e.target.value })} /></label>
              <span className="text-tertiary" style={{ fontSize: 12 }}>{k.help}</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button className="btn btn--sm btn--primary" type="submit">Enregistrer</button>
                {ch && <>
                  <button className="btn btn--sm btn--ghost" type="button" disabled={m.test.isPending} onClick={() => m.test.mutate(k.kind, { onSuccess: (r) => push(r.ok ? "success" : "error", r.ok ? "Notification de test envoyée" : `Échec : ${r.error}`), onError: fail })}>Envoyer un test</button>
                  <label style={{ fontSize: 12 }}><input type="checkbox" checked={ch.enabled} onChange={(e) => m.save.mutate({ kind: k.kind, target: null, enabled: e.target.checked }, { onError: fail })} /> Actif</label>
                  <button className="btn btn--sm btn--ghost" type="button" onClick={() => m.remove.mutate(k.kind, { onError: fail })}>Supprimer</button>
                  {ch.lastTestOk !== null && <span style={{ fontSize: 12, color: ch.lastTestOk ? "var(--color-green-tech)" : "var(--color-red)" }}>Dernier test : {ch.lastTestOk ? "réussi" : "échec"}</span>}
                </>}
              </div>
            </form>
          );
        })}
      </div>
    </div>
  );
}
