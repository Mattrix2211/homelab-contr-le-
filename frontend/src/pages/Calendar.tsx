import { useState } from "react";
import { Link } from "react-router-dom";
import { useOrgSpaces } from "../api/hooks";
import { useCalendarAccounts, useCalendarMutations, useCalendarPrefs, useSetCalendarPrefs, DEFAULT_CALENDAR_PREFS, type CalendarPrefs } from "../api/calendar";
import { ProCalendar } from "../calendar/ProCalendar";
import { SOURCE_LABEL, defaultSourceColor } from "../calendar/shim";
import { EmptyState } from "../components/EmptyState";
import { ConfirmModal } from "../components/ConfirmModal";
import { useToast } from "../store/toast";

function Accounts({ spaceId, canWrite }: { spaceId: string; canWrite: boolean }) {
  const { data } = useCalendarAccounts(spaceId);
  const m = useCalendarMutations(spaceId);
  const { push } = useToast();
  const fail = (e: unknown) => push("error", e instanceof Error ? e.message : "Action impossible");
  const [f, setF] = useState({ name: "", serverUrl: "https://caldav.icloud.com", username: "", password: "" });
  const [rm, setRm] = useState<string | null>(null);
  return (
    <div className="card">
      <div className="section-title" style={{ marginBottom: 4 }}>Calendriers connectés (lecture seule)</div>
      <p className="text-tertiary" style={{ fontSize: 12, marginBottom: 12 }}>Vos événements restent dans votre calendrier Apple : Master Dashboard les affiche sans rien modifier. Chaque espace a ses propres comptes : un calendrier personnel n’est visible que par vous.</p>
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
              {rm === a.id && <ConfirmModal title="Retirer ce calendrier ?" body="Le compte et son mot de passe sont supprimés de Master Dashboard. Votre calendrier Apple n’est pas modifié." confirmLabel="Retirer" critical onCancel={() => setRm(null)} onConfirm={() => m.remove.mutate(a.id, { onSuccess: () => setRm(null), onError: fail })} />}
            </div>
          ))}
        </div>
      )}
      {canWrite && (
        <form style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); m.add.mutate(f, { onSuccess: (r) => { setF({ ...f, name: "", username: "", password: "" }); push("success", `${r.calendars} calendrier(s) connecté(s)`); }, onError: fail }); }}>
          <label className="field" style={{ flex: 1, minWidth: 140 }}>Nom<input required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="iCloud de Matthis" /></label>
          <label className="field" style={{ flex: 2, minWidth: 200 }}>Serveur CalDAV<input required type="url" value={f.serverUrl} onChange={(e) => setF({ ...f, serverUrl: e.target.value })} /></label>
          <label className="field" style={{ flex: 1, minWidth: 160 }}>Identifiant Apple<input required autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
          <label className="field" style={{ flex: 1, minWidth: 160 }}>Mot de passe spécifique<input required type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
          <button className="btn btn--sm btn--primary" type="submit" disabled={m.add.isPending} style={{ alignSelf: "end" }}>{m.add.isPending ? "Connexion…" : "Connecter"}</button>
          <p className="text-tertiary" style={{ fontSize: 12, flexBasis: "100%" }}>Apple exige un « mot de passe spécifique à l’app » (compte Apple › Connexion et sécurité) : jamais votre mot de passe principal. Il est stocké chiffré et n’est jamais affiché.</p>
        </form>
      )}
    </div>
  );
}


function ProSettings({ prefs, set }: { prefs: CalendarPrefs; set: (p: CalendarPrefs) => void }) {
  const toggle = (k: string) => set({ ...prefs, hidden: prefs.hidden.includes(k) ? prefs.hidden.filter((x) => x !== k) : [...prefs.hidden, k] });
  return (
    <div className="card" style={{ display: "grid", gap: 12 }}>
      <div className="section-title">Affichage du calendrier</div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <label className="field">Vue<select value={prefs.view} onChange={(e) => set({ ...prefs, view: e.target.value as CalendarPrefs["view"] })}><option value="month">Mois</option><option value="grid">Semaine (grille)</option><option value="column">Semaine (colonnes)</option><option value="list">Agenda</option></select></label>
        <label className="field">Premier jour<select value={prefs.firstDay} onChange={(e) => set({ ...prefs, firstDay: e.target.value as CalendarPrefs["firstDay"] })}><option value="monday">Lundi</option><option value="sunday">Dimanche</option><option value="system">Selon la langue</option></select></label>
        <label style={{ display: "flex", gap: 6, alignItems: "end" }}><input type="checkbox" checked={prefs.weekNumbers} onChange={(e) => set({ ...prefs, weekNumbers: e.target.checked })} />Numéros de semaine</label>
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        {Object.keys(SOURCE_LABEL).map((k) => (
          <div key={k} style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <input type="checkbox" aria-label={`Afficher ${SOURCE_LABEL[k]}`} checked={!prefs.hidden.includes(k)} onChange={() => toggle(k)} />
            <input type="color" aria-label={`Couleur ${SOURCE_LABEL[k]}`} value={prefs.sourceColors[k] ?? defaultSourceColor(k)} onChange={(e) => set({ ...prefs, sourceColors: { ...prefs.sourceColors, [k]: e.target.value } })} />
            {SOURCE_LABEL[k]}
          </div>
        ))}
      </div>
      <button className="btn btn--sm btn--ghost" style={{ justifySelf: "start" }} onClick={() => set(DEFAULT_CALENDAR_PREFS)}>Réinitialiser</button>
    </div>
  );
}

export function CalendarPage() {
  const { data: sp, isLoading } = useOrgSpaces();
  const spaces = sp?.spaces ?? [];
  const [spaceId, setSpaceId] = useState<string | undefined>();
  const space = spaces.find((s) => s.spaceId === spaceId) ?? spaces.find((s) => s.kind === "common") ?? spaces[0];
  const prefsQ = useCalendarPrefs();
  const setPrefs = useSetCalendarPrefs();
  const prefs = prefsQ.data ?? DEFAULT_CALENDAR_PREFS;
  const [customize, setCustomize] = useState(false);
  const [manage, setManage] = useState(false);

  return (
    <div className="page">
      <div className="page__header">
        <div><div className="page__title">Calendrier</div><div className="page__subtitle">Événements, tâches, jalons et échéances au même endroit</div></div>
        {spaces.length > 0 && <label className="field">Espace<select value={space?.spaceId} onChange={(e) => setSpaceId(e.target.value)}>{spaces.map((s) => <option key={s.spaceId} value={s.spaceId}>{s.kind === "private" ? "Personnel" : "Commun"} · {s.household}</option>)}</select></label>}
      </div>
      {!isLoading && !space && <div className="card"><EmptyState title="Module Organisation non disponible" description="Le responsable du foyer doit l’activer et vous donner accès." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>}
      {space && (
        <>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn btn--sm btn--ghost" aria-expanded={customize} onClick={() => setCustomize(!customize)}>Personnaliser</button>
          </div>
          {customize && <ProSettings prefs={prefs} set={(p) => setPrefs.mutate(p)} />}
          <div className="card" style={{ padding: 8 }}><ProCalendar spaceId={space.spaceId} prefs={prefs} /></div>
          <div><button className="btn btn--sm btn--ghost" aria-expanded={manage} onClick={() => setManage(!manage)}>{manage ? "Masquer" : "Gérer les calendriers connectés"}</button></div>
          {manage && <Accounts spaceId={space.spaceId} canWrite={space.canWrite} />}
        </>
      )}
    </div>
  );
}
