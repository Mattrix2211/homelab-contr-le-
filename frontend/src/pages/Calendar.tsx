import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useOrgSpaces } from "../api/hooks";
import { useAgenda, useCalendarAccounts, useCalendarMutations, useCalendarPrefs, useSetCalendarPrefs, DEFAULT_CALENDAR_PREFS, type AgendaItem, type CalendarPrefs } from "../api/calendar";
import { ProCalendar } from "../calendar/ProCalendar";
import { SOURCE_LABEL, defaultSourceColor } from "../calendar/shim";
import { EmptyState } from "../components/EmptyState";
import { ConfirmModal } from "../components/ConfirmModal";
import { formatDay, monthKey, monthLabel, shiftMonth } from "../lib/money";
import { useToast } from "../store/toast";

const SOURCES: Record<string, { label: string; color: string }> = {
  event: { label: "Événements", color: "var(--accent)" }, task: { label: "Tâches", color: "var(--color-amber)" },
  milestone: { label: "Jalons", color: "var(--color-green-tech)" }, finance: { label: "Échéances financières", color: "var(--color-red)" },
  asset: { label: "Véhicules, animaux, biens", color: "var(--color-wake)" }, meal: { label: "Repas", color: "var(--color-amber)" }, other: { label: "Autres", color: "var(--color-fog)" },
};
const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => isoOf(new Date());

// all-day events spanning several days appear on each day (the end date is exclusive)
function dayKeys(i: AgendaItem): string[] {
  const start = i.start.slice(0, 10);
  if (!i.allDay || !i.end) return [start];
  const out: string[] = [];
  for (let d = new Date(start + "T00:00:00"); isoOf(d) < i.end.slice(0, 10) && out.length < 31; d.setDate(d.getDate() + 1)) out.push(isoOf(d));
  return out.length ? out : [start];
}
const timeOf = (i: AgendaItem) => (i.allDay ? "Toute la journée" : new Date(i.start).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));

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
      <button className="btn btn--sm btn--ghost" style={{ justifySelf: "start" }} onClick={() => set({ ...DEFAULT_CALENDAR_PREFS, engine: prefs.engine })}>Réinitialiser</button>
    </div>
  );
}

export function CalendarPage() {
  const { data: sp, isLoading } = useOrgSpaces();
  const spaces = sp?.spaces ?? [];
  const [spaceId, setSpaceId] = useState<string | undefined>();
  const space = spaces.find((s) => s.spaceId === spaceId) ?? spaces.find((s) => s.kind === "common") ?? spaces[0];
  const [month, setMonth] = useState(monthKey(new Date()));
  const [selected, setSelected] = useState(todayIso());
  const [off, setOff] = useState<Set<string>>(new Set());
  const [manage, setManage] = useState(false);
  const prefsQ = useCalendarPrefs();
  const setPrefs = useSetCalendarPrefs();
  const prefs = prefsQ.data ?? DEFAULT_CALENDAR_PREFS;
  const [customize, setCustomize] = useState(false);
  const classic = prefs.engine === "classic";

  const [y, mo] = month.split("-").map(Number);
  const first = new Date(y, mo - 1, 1);
  const gridStart = new Date(first); gridStart.setDate(1 - ((first.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => { const d = new Date(gridStart); d.setDate(gridStart.getDate() + i); return d; });
  const { data, isFetching } = useAgenda(space?.spaceId, isoOf(cells[0]), isoOf(cells[41]));

  const byDay = useMemo(() => {
    const m = new Map<string, AgendaItem[]>();
    for (const it of data?.items ?? []) { if (off.has(it.source)) continue; for (const k of dayKeys(it)) m.set(k, [...(m.get(k) ?? []), it]); }
    return m;
  }, [data, off]);
  const dayItems = byDay.get(selected) ?? [];
  const upcoming = useMemo(() => [...byDay.entries()].filter(([k]) => k >= todayIso()).sort(([a], [b]) => a.localeCompare(b)).slice(0, 6), [byDay]);

  return (
    <div className="page">
      <div className="page__header">
        <div><div className="page__title">Calendrier</div><div className="page__subtitle">Événements, tâches, jalons et échéances au même endroit</div></div>
        {spaces.length > 0 && <label className="field">Espace<select value={space?.spaceId} onChange={(e) => setSpaceId(e.target.value)}>{spaces.map((s) => <option key={s.spaceId} value={s.spaceId}>{s.kind === "private" ? "Personnel" : "Commun"} · {s.household}</option>)}</select></label>}
      </div>
      {!isLoading && !space && <div className="card"><EmptyState title="Module Organisation non disponible" description="Le responsable du foyer doit l’activer et vous donner accès." /><p style={{ textAlign: "center" }}><Link to="/foyer">Ouvrir le foyer</Link></p></div>}
      {space && (
        <>
          {(data?.errors ?? []).map((e, i) => <div key={i} role="alert" className="card" style={{ borderColor: "var(--color-amber)", fontSize: 13 }}>{e.source} : {e.error === "caldav_unauthorized" ? "mot de passe refusé — reconnectez le calendrier" : "indisponible pour le moment"}</div>)}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div className="seg" role="group" aria-label="Moteur d’affichage">
              <button aria-pressed={!classic} className={!classic ? "is-active" : ""} onClick={() => setPrefs.mutate({ ...prefs, engine: "pro" })}>Calendar Card Pro</button>
              <button aria-pressed={classic} className={classic ? "is-active" : ""} onClick={() => setPrefs.mutate({ ...prefs, engine: "classic" })}>Vue classique</button>
            </div>
            {!classic && <button className="btn btn--sm btn--ghost" aria-expanded={customize} onClick={() => setCustomize(!customize)}>Personnaliser</button>}
          </div>
          {!classic && customize && <ProSettings prefs={prefs} set={(p) => setPrefs.mutate(p)} />}
          {!classic && <div className="card" style={{ padding: 8 }}><ProCalendar spaceId={space.spaceId} prefs={prefs} /></div>}
          {classic && <div className="card">
            <div className="page__header" style={{ marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <button className="btn btn--sm btn--ghost" aria-label="Mois précédent" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
                <span className="section-title" style={{ minWidth: 150, textAlign: "center", textTransform: "capitalize", color: "var(--color-text-primary)" }}>{monthLabel(month)}</span>
                <button className="btn btn--sm btn--ghost" aria-label="Mois suivant" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
                <button className="btn btn--sm btn--ghost" onClick={() => { setMonth(monthKey(new Date())); setSelected(todayIso()); }}>Aujourd’hui</button>
                {isFetching && <span className="text-tertiary" style={{ fontSize: 12 }}>…</span>}
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {Object.entries(SOURCES).filter(([k]) => ["event", "task", "milestone", "finance", "asset", "meal"].includes(k)).map(([k, s]) => (
                  <label key={k} style={{ fontSize: 12, display: "flex", gap: 4, alignItems: "center" }}>
                    <input type="checkbox" checked={!off.has(k)} onChange={() => setOff((o) => { const n = new Set(o); n.has(k) ? n.delete(k) : n.add(k); return n; })} />
                    <span style={{ width: 8, height: 8, borderRadius: "50%", background: s.color }} aria-hidden />{s.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="cal-grid" role="grid" aria-label={`Calendrier ${monthLabel(month)}`}>
              {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => <div key={i} className="cal-head" role="columnheader">{d}</div>)}
              {cells.map((d) => {
                const k = isoOf(d); const items = byDay.get(k) ?? [];
                return (
                  <button key={k} role="gridcell" aria-label={`${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}, ${items.length} élément(s)`} aria-selected={selected === k}
                    className={`cal-cell${d.getMonth() !== mo - 1 ? " cal-cell--out" : ""}${k === todayIso() ? " cal-cell--today" : ""}${selected === k ? " cal-cell--sel" : ""}`} onClick={() => setSelected(k)}>
                    <span className="cal-cell__n">{d.getDate()}</span>
                    <span className="cal-cell__dots">{[...new Set(items.map((i) => i.source))].slice(0, 4).map((s) => <i key={s} style={{ background: SOURCES[s]?.color }} />)}</span>
                    <span className="cal-cell__titles">{items.slice(0, 2).map((i) => <span key={i.id} className="cal-chip" style={{ borderLeftColor: i.color ?? SOURCES[i.source]?.color }}>{i.title}</span>)}{items.length > 2 && <span className="cal-more">+{items.length - 2}</span>}</span>
                  </button>
                );
              })}
            </div>
          </div>}

          {classic && <div className="grid grid--two">
            <div className="card">
              <div className="section-title" style={{ marginBottom: 8, textTransform: "capitalize" }}>{new Date(selected + "T00:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}</div>
              {dayItems.length === 0 ? <EmptyState title="Rien de prévu" /> : (
                <div className="row-list">{dayItems.map((i) => (
                  <div className="row" key={i.id} style={{ opacity: i.done ? 0.6 : 1 }}>
                    <span style={{ width: 4, alignSelf: "stretch", borderRadius: 2, background: i.color ?? SOURCES[i.source]?.color }} aria-hidden />
                    <span className="row__primary" style={{ textDecoration: i.done ? "line-through" : undefined }}>{i.title}<div className="row__secondary">{SOURCES[i.source]?.label}{i.calendar ? ` · ${i.calendar}` : ""}</div></span>
                    <span className="mono" style={{ fontSize: 12 }}>{timeOf(i)}</span>
                  </div>
                ))}</div>
              )}
            </div>
            <div className="card">
              <div className="section-title" style={{ marginBottom: 8 }}>À venir</div>
              {upcoming.length === 0 ? <EmptyState title="Rien à venir ce mois-ci" /> : (
                <div className="row-list">{upcoming.map(([k, items]) => (
                  <button key={k} className="row" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setSelected(k)}>
                    <span className="mono" style={{ width: 64, fontSize: 12 }}>{formatDay(k)}</span><span className="row__primary">{items.slice(0, 2).map((i) => i.title).join(" · ")}{items.length > 2 ? ` +${items.length - 2}` : ""}</span>
                  </button>
                ))}</div>
              )}
            </div>
          </div>}
          <div><button className="btn btn--sm btn--ghost" aria-expanded={manage} onClick={() => setManage(!manage)}>{manage ? "Masquer" : "Gérer les calendriers connectés"}</button></div>
          {manage && <Accounts spaceId={space.spaceId} canWrite={space.canWrite} />}
        </>
      )}
    </div>
  );
}
