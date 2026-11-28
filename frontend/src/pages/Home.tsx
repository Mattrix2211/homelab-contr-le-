import { useSpacesInActiveHousehold } from "../lib/activeHousehold";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import ReactGridLayout, { useContainerWidth } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { COLS, applyLayout, moveInOrder, movePhone, phoneOrder, readingOrder, resetLayout, toLayout } from "../lib/homeGrid";
import { useDismissSetup, useSetupChecklist } from "../api/hooks";
import { useCalendarPrefs, DEFAULT_CALENDAR_PREFS } from "../api/calendar";
import { ProCalendar } from "../calendar/ProCalendar";
import { useAlerts, useFinanceAccounts, useFinanceForecast, useFinanceSpaces, useFinanceStats, useHomeLayout, useHosts, useHouseholds, useServices, useSetHomeLayout, type HomeWidgetPref } from "../api/hooks";
import { formatDay, formatEuro, monthKey } from "../lib/money";
import { useOrgOverview, useOrgSpaces, useOrgTasks } from "../api/hooks";
import { useAuth } from "../store/auth";
import { EmptyState } from "../components/EmptyState";
import { NAV_ITEMS } from "../lib/nav";

type WidgetDef = { id: string; label: string; defaultSize: "s" | "m" | "l"; render: () => ReactNode };

function Alerts() {
  const { data } = useAlerts();
  const alerts = data?.alerts ?? [];
  if (alerts.length === 0) return <div className="text-secondary" style={{ fontSize: 13 }}>Aucune alerte active.</div>;
  return (
    <div className="row-list">
      {alerts.slice(0, 5).map((a) => (
        <div className="row" key={a.id}>
          <span className="row__primary">{a.message}</span>
          <span className={`status-badge status-badge--${a.severity === "critical" ? "offline" : "warning"}`}>
            <span className="status-badge__dot" />
            {a.severity === "critical" ? "Critique" : "Alerte"}
          </span>
        </div>
      ))}
    </div>
  );
}

function HomelabSummary() {
  const { data: hosts } = useHosts();
  const { data: services } = useServices();
  const h = hosts?.hosts ?? [];
  const s = services?.services ?? [];
  if (h.length === 0 && s.length === 0) return <div className="text-secondary" style={{ fontSize: 13 }}>Aucune machine visible pour ce compte.</div>;
  const online = h.filter((x) => x.status === "online").length;
  const problems = s.filter((x) => x.status === "offline" || x.status === "degraded" || x.status === "warning").length;
  return (
    <>
      <div className="stat-row">
        <div><div className="stat">{online}/{h.length}</div><div className="stat__label">machines en ligne</div></div>
        <div><div className="stat">{problems}</div><div className="stat__label">service(s) en difficulté</div></div>
      </div>
      <p style={{ marginTop: 12 }}><Link to="/homelab">Ouvrir le cockpit Homelab →</Link></p>
    </>
  );
}

function Shortcuts() {
  const { user } = useAuth();
  const { data } = useHouseholds();
  const enabled = new Set((data?.households ?? []).flatMap((h) => h.modules.filter((m) => m.implemented && m.enabled && m.level !== "none").map((m) => m.id)));
  const links = NAV_ITEMS.filter((i) => i.id !== "home" && (!i.module || enabled.has(i.module)) && (!i.admin || user?.role === "admin") && i.group !== "homelab");
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {links.map((l) => <Link key={l.id} className="btn btn--sm btn--ghost" to={l.path}>{l.label}</Link>)}
      <Link className="btn btn--sm btn--ghost" to="/homelab">Homelab</Link>
    </div>
  );
}

function Household() {
  const { data } = useHouseholds();
  const hh = data?.households ?? [];
  if (hh.length === 0) return <EmptyState title="Aucun foyer" description="Créez votre foyer pour partager des espaces et activer des modules." />;
  const enabled = hh[0].modules.filter((m) => m.enabled);
  return (
    <>
      <div className="text-secondary" style={{ fontSize: 13, marginBottom: 8 }}>{hh[0].name} · {hh[0].spaces.length} espace(s)</div>
      {enabled.length === 0 ? (
        <div style={{ fontSize: 13 }}>
          Aucun module activé. <Link to="/foyer">Choisir les modules du foyer</Link>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {enabled.map((m) => <span key={m.id} className="num" style={{ fontSize: 12 }}>{m.label}</span>)}
        </div>
      )}
    </>
  );
}

// Finance widgets read the user's personal finance space (the first usable one).
function useFinanceSpace() {
  const { data, isLoading } = useFinanceSpaces();
  const spaces = useSpacesInActiveHousehold(data?.spaces ?? []);
  return { space: spaces.find((s) => s.kind === "private") ?? spaces[0], isLoading };
}
function FinanceCta() {
  return <div style={{ fontSize: 13 }} className="text-secondary">Module Finances non activé. <Link to="/foyer">Ouvrir le foyer</Link></div>;
}

function FinanceSummary() {
  const { space, isLoading } = useFinanceSpace();
  const id = space?.spaceId;
  const { data: acc } = useFinanceAccounts(id);
  const { data: st } = useFinanceStats(id, 1, monthKey(new Date()));
  if (!space) return isLoading ? null : <FinanceCta />;
  const total = (acc?.accounts ?? []).filter((a) => !a.offbudget).reduce((s, a) => s + a.balance, 0);
  const cur = st?.months[0];
  return (
    <>
      <div className="stat-row">
        <div><div className="stat">{formatEuro(total)}</div><div className="stat__label">solde des comptes</div></div>
        {cur && <div><div className="stat" style={{ color: cur.income - cur.expenses < 0 ? "var(--color-red)" : "var(--color-green-tech)" }}>{formatEuro(cur.income - cur.expenses)}</div><div className="stat__label">solde du mois</div></div>}
      </div>
      {cur && <div className="text-tertiary" style={{ fontSize: 12, marginTop: 8 }}>Revenus {formatEuro(cur.income)} · dépenses {formatEuro(cur.expenses)}</div>}
      <p style={{ marginTop: 10 }}><Link to="/finances">Ouvrir les finances →</Link></p>
    </>
  );
}

function FinanceUpcoming() {
  const { space, isLoading } = useFinanceSpace();
  const { data } = useFinanceForecast(space?.spaceId, 2);
  if (!space) return isLoading ? null : <FinanceCta />;
  const up = (data?.upcoming ?? []).slice(0, 5);
  if (up.length === 0) return <div className="text-secondary" style={{ fontSize: 13 }}>Aucune échéance à venir. <Link to="/finances">Ajouter des récurrents</Link></div>;
  return (
    <div className="row-list">
      {up.map((u, i) => (
        <div className="row" key={i}>
          <span className="num" style={{ width: 64, fontSize: 12 }}>{formatDay(u.date)}</span>
          <span className="row__primary">{u.name}</span>
          <span className="num" style={{ color: u.amount < 0 ? "var(--color-red)" : "var(--color-green-tech)" }}>{formatEuro(u.amount)}</span>
        </div>
      ))}
    </div>
  );
}

function TasksWidget() {
  const { data: sp, isLoading } = useOrgSpaces();
  const list = useSpacesInActiveHousehold(sp?.spaces ?? []);
  const space = list.find((s) => s.kind === "common") ?? list[0];
  const { data: ov } = useOrgOverview(space?.spaceId);
  const { data } = useOrgTasks(space?.spaceId);
  if (!space) return isLoading ? null : <div style={{ fontSize: 13 }} className="text-secondary">Module Organisation non activé. <Link to="/foyer">Ouvrir le foyer</Link></div>;
  const next = (data?.tasks ?? []).slice(0, 4);
  return (
    <>
      <div className="stat-row">
        <div><div className="stat" style={{ color: ov?.overdue ? "var(--color-red)" : undefined }}>{ov?.overdue ?? 0}</div><div className="stat__label">en retard</div></div>
        <div><div className="stat">{ov?.today ?? 0}</div><div className="stat__label">aujourd’hui</div></div>
        <div><div className="stat">{ov?.next7 ?? 0}</div><div className="stat__label">7 prochains jours</div></div>
      </div>
      {next.length > 0 && <div className="row-list" style={{ marginTop: 10 }}>{next.map((t) => <div className="row" key={t.id}><span className="row__primary">{t.title}</span>{t.dueDate && <span className="num" style={{ fontSize: 12 }}>{formatDay(t.dueDate)}</span>}</div>)}</div>}
      <p style={{ marginTop: 10 }}><Link to="/organisation">Ouvrir les tâches →</Link></p>
    </>
  );
}

// Same component as the Calendar page (agenda view, no toolbar): the widget honours the user's calendar preferences
// (colors, hidden sources) and the server's permissions, since both go through the same agenda API.
function CalendarWidget() {
  const { data: sp, isLoading } = useOrgSpaces();
  const { data: prefs } = useCalendarPrefs();
  const list = useSpacesInActiveHousehold(sp?.spaces ?? []);
  const space = list.find((s) => s.kind === "common") ?? list[0];
  if (!space) return isLoading ? null : <div style={{ fontSize: 13 }} className="text-secondary">Module Organisation non activé. <Link to="/foyer">Ouvrir le foyer</Link></div>;
  return (
    <>
      <div style={{ height: "calc(100% - 30px)", minHeight: 160 }}><ProCalendar spaceId={space.spaceId} prefs={prefs ?? DEFAULT_CALENDAR_PREFS} view="list" toolbar={false} height="100%" /></div>
      <p style={{ marginTop: 6 }}><Link to="/calendrier">Ouvrir le calendrier →</Link></p>
    </>
  );
}

export const HOME_WIDGETS: WidgetDef[] = [
  { id: "tasks", label: "Tâches", defaultSize: "m", render: () => <TasksWidget /> },
  { id: "calendar", label: "Calendrier", defaultSize: "m", render: () => <CalendarWidget /> },
  { id: "finance", label: "Finances", defaultSize: "s", render: () => <FinanceSummary /> },
  { id: "upcoming", label: "Échéances à venir", defaultSize: "m", render: () => <FinanceUpcoming /> },
  { id: "alerts", label: "Alertes", defaultSize: "m", render: () => <Alerts /> },
  { id: "homelab", label: "Homelab", defaultSize: "s", render: () => <HomelabSummary /> },
  { id: "household", label: "Foyer", defaultSize: "s", render: () => <Household /> },
  { id: "shortcuts", label: "Raccourcis", defaultSize: "l", render: () => <Shortcuts /> },
];

// Saved layout reconciled with the current catalogue (unknown ids dropped,
// new widgets appended visible with their default size).
export function reconcile(saved: HomeWidgetPref[] | undefined): HomeWidgetPref[] {
  const out: HomeWidgetPref[] = [];
  for (const w of saved ?? []) if (HOME_WIDGETS.some((d) => d.id === w.id)) out.push(w);
  for (const d of HOME_WIDGETS) if (!out.some((w) => w.id === d.id)) out.push({ id: d.id, visible: true, size: d.defaultSize });
  return out;
}

function SetupCard() {
  const { data } = useSetupChecklist();
  const dismiss = useDismissSetup();
  if (!data?.items || data.dismissed || data.complete) return null;
  const done = data.items.filter((i) => i.done).length;
  return (
    <section className="card setup-card" aria-label="Premiers pas">
      <div className="widget__head">
        <div className="section-title">Premiers pas · {done}/{data.items.length}</div>
        <button className="btn btn--sm btn--ghost" onClick={() => dismiss.mutate()}>Masquer</button>
      </div>
      <ul className="setup-list">
        {data.items.map((i) => (
          <li key={i.id} className={i.done ? "is-done" : ""}>
            <span aria-hidden className="setup-check">{i.done ? "✓" : ""}</span>
            {i.done ? <span>{i.label}<span className="sr-only"> (fait)</span></span> : <Link to={i.path}>{i.label}</Link>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function useNarrow(max = 700) {
  const q = `(max-width: ${max}px)`;
  const [n, setN] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setN(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, [q]);
  return n;
}

export function Home() {
  const { user } = useAuth();
  const { data } = useHomeLayout();
  const save = useSetHomeLayout();
  const [editing, setEditing] = useState(false);
  const narrow = useNarrow();
  const { width, containerRef, mounted } = useContainerWidth();
  const widgets = reconcile(data?.layout?.widgets);
  const mobileOrder = data?.layout?.mobileOrder;
  // desktop edits keep the phone order, phone edits only change the phone order: one device never rewrites the other's layout
  const update = (next: HomeWidgetPref[]) => save.mutate({ widgets: next, mobileOrder });
  const patch = (id: string, p: Partial<HomeWidgetPref>) => update(widgets.map((w) => (w.id === id ? { ...w, ...p } : w)));
  const layout = useMemo(() => toLayout(widgets), [widgets]);
  const visible = widgets.filter((w) => w.visible);
  const hidden = widgets.filter((w) => !w.visible);
  const grid = !narrow; // phones: one column in reading order, no fixed heights

  const header = (w: HomeWidgetPref, def: WidgetDef, idx: number, total: number) => (
    <div className={`widget__head${editing && grid ? " widget__head--drag" : ""}`}>
      <div className="section-title">{def.label}</div>
      {editing && (
        <>
          <button className="btn btn--sm btn--ghost" aria-label={`Monter ${def.label}`} onClick={() => (grid ? update(moveInOrder(widgets, w.id, -1)) : save.mutate({ widgets, mobileOrder: movePhone(phoneIds, w.id, -1) }))} disabled={idx === 0}>↑</button>
          <button className="btn btn--sm btn--ghost" aria-label={`Descendre ${def.label}`} onClick={() => (grid ? update(moveInOrder(widgets, w.id, 1)) : save.mutate({ widgets, mobileOrder: movePhone(phoneIds, w.id, 1) }))} disabled={idx === total - 1}>↓</button>
          {grid && <select aria-label={`Taille de ${def.label}`} value={w.size} onChange={(e) => { const size = e.target.value as "s" | "m" | "l"; patch(w.id, { size, w: { s: 4, m: 6, l: 12 }[size], x: undefined, y: undefined }); }}>
            <option value="s">Petit</option><option value="m">Moyen</option><option value="l">Large</option>
          </select>}
          <button className="btn btn--sm btn--ghost" aria-label={`Retirer ${def.label}`} onClick={() => patch(w.id, { visible: false })}>×</button>
        </>
      )}
    </div>
  );

  const ordered = grid ? readingOrder(visible) : phoneOrder(visible, mobileOrder);
  const phoneIds = ordered.map((o) => o.id);
  return (
    <div className="page">
      <div className="page__header">
        <div className="page__title">Bonjour {user?.displayName}</div>
        <div style={{ display: "flex", gap: 8 }}>
          {editing && <button className="btn btn--sm btn--ghost" onClick={() => save.mutate({ widgets: resetLayout(widgets).map((w) => ({ ...w, visible: true })) })}>Réinitialiser</button>}
          <button className="btn btn--sm btn--ghost" onClick={() => setEditing((e) => !e)} aria-pressed={editing}>{editing ? "Terminer" : "Personnaliser"}</button>
        </div>
      </div>
      {editing && hidden.length > 0 && (
        <div className="card" role="group" aria-label="Widgets disponibles" style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span className="section-title">Ajouter</span>
          {hidden.map((w) => { const d = HOME_WIDGETS.find((x) => x.id === w.id)!; return <button key={w.id} className="btn btn--sm" onClick={() => patch(w.id, { visible: true, x: undefined, y: undefined })}>+ {d.label}</button>; })}
        </div>
      )}
      <SetupCard />
      <div ref={containerRef as React.RefObject<HTMLDivElement>} className="widget-area">
        {!grid ? (
          <div className="widget-grid">
            {ordered.map((w, i) => { const def = HOME_WIDGETS.find((d) => d.id === w.id)!; return (
              <section key={w.id} className="card widget" aria-label={def.label}>{header(w, def, i, ordered.length)}{def.render()}</section>
            ); })}
          </div>
        ) : mounted && (
          <ReactGridLayout
            layout={layout}
            width={width}
            gridConfig={{ cols: COLS, rowHeight: 40, margin: [16, 16], containerPadding: [0, 0] }}
            dragConfig={{ enabled: editing, handle: ".widget__head--drag", cancel: "button, select, input, a" }}
            resizeConfig={{ enabled: editing }}
            onDragStop={(l) => update(applyLayout(widgets, l))}
            onResizeStop={(l) => update(applyLayout(widgets, l))}
          >
            {visible.map((w) => { const def = HOME_WIDGETS.find((d) => d.id === w.id)!; const idx = ordered.findIndex((o) => o.id === w.id); return (
              <section key={w.id} className="card widget widget--cell" aria-label={def.label}>{header(w, def, idx, ordered.length)}<div className="widget__body">{def.render()}</div></section>
            ); })}
          </ReactGridLayout>
        )}
      </div>
    </div>
  );
}
