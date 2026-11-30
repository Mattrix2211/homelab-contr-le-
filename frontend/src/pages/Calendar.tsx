import { useSpacesInActiveHousehold } from "../lib/activeHousehold";
import { SpaceSelect } from "../components/SpaceSelect";
import { InfoButton } from "../components/InfoButton";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useOrgSpaces } from "../api/hooks";
import { useCalendarAccounts, useCalendarMutations, useCalendarPrefs, useSetCalendarPrefs, DEFAULT_CALENDAR_PREFS, type CalendarPrefs } from "../api/calendar";
import { ProCalendar } from "../calendar/ProCalendar";
import { SOURCE_LABEL, defaultSourceColor } from "../calendar/shim";
import { EmptyState } from "../components/EmptyState";
import { ConfirmModal } from "../components/ConfirmModal";
import { useToast } from "../store/toast";
import { Modal } from "../components/Modal";
import { Field, PageHeader, Segmented, Switch } from "../ds";

function Accounts({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useCalendarAccounts(spaceId);
  const m = useCalendarMutations(spaceId);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [f, setF] = useState({ name: "", serverUrl: "https://caldav.icloud.com", username: "", password: "" });
  const [rm, setRm] = useState<string | null>(null);
  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 4 }}>Calendriers connectés (lecture seule)<InfoButton title="Calendriers connectés">Vos événements restent dans votre calendrier Apple : Squale les affiche sans rien modifier. Chaque espace a ses propres comptes : un calendrier personnel n’est visible que par vous.</InfoButton></div>
      {(data?.accounts ?? []).length === 0 ? <EmptyState title="Aucun calendrier connecté" /> : (
        <div style={{ display: "grid", gap: 12 }}>
          {data!.accounts.map((a) => (
            <div key={a.id} className="card" style={{ display: "grid", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <strong>{a.name}<div className="row__secondary">{a.username}</div></strong>
                {canWrite && <span style={{ display: "flex", gap: 8 }}>
                  <button className="btn btn--sm btn--ghost" disabled={m.refreshAccount.isPending} onClick={() => m.refreshAccount.mutate(a.id, { onSuccess: () => push("success", "Calendriers actualisés"), onError: fail })}>Actualiser</button>
                  <button className="btn btn--sm btn--ghost" onClick={() => setRm(a.id)}>Retirer</button>
                </span>}
              </div>
              {a.lastError && <div role="alert" style={{ fontSize: 12, color: "var(--color-red)" }}>Dernière erreur : {a.lastError === "caldav_unauthorized" ? "mot de passe refusé" : a.lastError}</div>}
              {a.calendars.map((c) => (
                <label key={c.url} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                  <input type="checkbox" checked={c.enabled} disabled={!canWrite} onChange={(e) => m.select.mutate({ id: a.id, enabled: a.calendars.filter((x) => (x.url === c.url ? e.target.checked : x.enabled)).map((x) => x.url) }, { onError: fail })} />
                  <span style={{ width: 10, height: 10, borderRadius: "50%", background: c.color ?? "var(--accent)" }} aria-hidden />{c.name}
                </label>
              ))}
              {rm === a.id && <ConfirmModal title="Retirer ce calendrier ?" body="Le compte et son mot de passe sont supprimés de Squale. Votre calendrier Apple n’est pas modifié." confirmLabel="Retirer" critical onCancel={() => setRm(null)} onConfirm={() => m.remove.mutate(a.id, { onSuccess: () => setRm(null), onError: fail })} />}
            </div>
          ))}
        </div>
      )}
      {canWrite && (
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); m.add.mutate(f, { onSuccess: (r) => { setF({ ...f, name: "", username: "", password: "" }); push("success", `${r.calendars} calendrier(s) connecté(s)`); }, onError: fail }); }}>
          <label className="field" style={{ flex: 1, minWidth: 140 }}>Nom<input required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="iCloud de Matthis" /></label>
          <label className="field" style={{ flex: 2, minWidth: 200 }}>Serveur CalDAV<input required type="url" value={f.serverUrl} onChange={(e) => setF({ ...f, serverUrl: e.target.value })} /></label>
          <label className="field" style={{ flex: 1, minWidth: 160 }}>Identifiant Apple<input required autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
          <label className="field" style={{ flex: 1, minWidth: 160 }}><span className="field__label">Mot de passe spécifique<InfoButton title="Mot de passe Apple">Apple exige un « mot de passe spécifique à l’app » (compte Apple › Connexion et sécurité) : jamais votre mot de passe principal. Il est stocké chiffré et n’est jamais affiché.</InfoButton></span><input required type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
          <button className="btn btn--sm btn--primary" type="submit" disabled={m.add.isPending} style={{ alignSelf: "end" }}>{m.add.isPending ? "Connexion…" : "Connecter"}</button>
        </form>
      )}
    </div>
  );
}


function ProSettings({ prefs, set }: { prefs: CalendarPrefs; set: (p: CalendarPrefs) => void }) {
  const toggle = (k: string) => set({ ...prefs, hidden: prefs.hidden.includes(k) ? prefs.hidden.filter((x) => x !== k) : [...prefs.hidden, k] });
  return (
    <div className="ds-form">
      <Field label="Vue" group><Segmented label="Vue" value={prefs.view} onChange={(v) => set({ ...prefs, view: v })} options={[{ value: "month", label: "Mois" }, { value: "grid", label: "Grille" }, { value: "column", label: "Colonnes" }, { value: "list", label: "Liste" }] as { value: CalendarPrefs["view"]; label: string }[]} /></Field>
      <Field label="Premier jour" group><Segmented label="Premier jour" value={prefs.firstDay} onChange={(v) => set({ ...prefs, firstDay: v })} options={[{ value: "system", label: "Système" }, { value: "monday", label: "Lundi" }, { value: "sunday", label: "Dimanche" }] as { value: CalendarPrefs["firstDay"]; label: string }[]} /></Field>
      <label className="ds-switchrow"><span>Numéros de semaine</span><Switch checked={prefs.weekNumbers} onChange={(v) => set({ ...prefs, weekNumbers: v })} label="Numéros de semaine" /></label>
      <div className="ds-field"><span className="ds-field__label">Sources affichées</span>
        {Object.keys(SOURCE_LABEL).map((k) => (
          <div key={k} className="ds-switchrow">
            <span style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <input type="color" aria-label={`Couleur ${SOURCE_LABEL[k]}`} value={prefs.sourceColors[k] ?? defaultSourceColor(k)} onChange={(e) => set({ ...prefs, sourceColors: { ...prefs.sourceColors, [k]: e.target.value } })} className="ds-color" />
              {SOURCE_LABEL[k]}
            </span>
            <Switch checked={!prefs.hidden.includes(k)} onChange={() => toggle(k)} label={`Afficher ${SOURCE_LABEL[k]}`} />
          </div>
        ))}
      </div>
      <button className="btn btn--sm btn--ghost" style={{ justifySelf: "start" }} onClick={() => set(DEFAULT_CALENDAR_PREFS)}>Réinitialiser</button>
    </div>
  );
}

export function CalendarPage() {
  const { data: sp, isLoading } = useOrgSpaces();
  const spaces = useSpacesInActiveHousehold(sp?.spaces ?? []);
  const [spaceId, setSpaceId] = useState<string | undefined>();
  const space = spaces.find((s) => s.spaceId === spaceId) ?? spaces.find((s) => s.kind === "common") ?? spaces[0];
  const prefsQ = useCalendarPrefs();
  const setPrefs = useSetCalendarPrefs();
  const prefs = prefsQ.data ?? DEFAULT_CALENDAR_PREFS;
  const [customize, setCustomize] = useState(false);
  const [manage, setManage] = useState(false);

  return (
    <div className="page">
      <PageHeader title="Calendrier" actions={<>
        <SpaceSelect spaces={spaces} value={space?.spaceId} onChange={setSpaceId} />
        {space && <button className="btn btn--sm btn--ghost" onClick={() => setManage(true)}>Calendriers connectés</button>}
        {space && <button className="btn btn--sm btn--ghost" aria-haspopup="dialog" onClick={() => setCustomize(true)}>Personnaliser</button>}
      </>} />
      {!isLoading && !space && <div className="card"><EmptyState title="Module Organisation non disponible" description="Le responsable du foyer doit l’activer et vous donner accès." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>}
      {space && (
        <>
          <div className="card" style={{ padding: 8 }}><ProCalendar spaceId={space.spaceId} prefs={prefs} /></div>
          {customize && <Modal title="Affichage du calendrier" onClose={() => setCustomize(false)}><ProSettings prefs={prefs} set={(p) => setPrefs.mutate(p)} /></Modal>}
          {manage && <Modal title="Calendriers connectés" wide onClose={() => setManage(false)}><Accounts spaceId={space.spaceId} canWrite={space.canWrite} /></Modal>}
        </>
      )}
    </div>
  );
}
