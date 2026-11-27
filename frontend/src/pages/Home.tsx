import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAlerts, useHomeLayout, useHosts, useHouseholds, useServices, useSetHomeLayout, type HomeWidgetPref } from "../api/hooks";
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
          {enabled.map((m) => <span key={m.id} className="mono" style={{ fontSize: 12 }}>{m.label}</span>)}
        </div>
      )}
    </>
  );
}

export const HOME_WIDGETS: WidgetDef[] = [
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

export function Home() {
  const { user } = useAuth();
  const { data } = useHomeLayout();
  const save = useSetHomeLayout();
  const [editing, setEditing] = useState(false);
  const widgets = reconcile(data?.layout?.widgets);

  const update = (next: HomeWidgetPref[]) => save.mutate(next);
  const move = (i: number, d: -1 | 1) => {
    const next = [...widgets];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  };
  const patch = (id: string, p: Partial<HomeWidgetPref>) => update(widgets.map((w) => (w.id === id ? { ...w, ...p } : w)));

  const shown = editing ? widgets : widgets.filter((w) => w.visible);

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <div className="page__title">Bonjour {user?.displayName}</div>
          <div className="page__subtitle">Votre foyer en un coup d’œil</div>
        </div>
        <button className="btn btn--sm btn--ghost" onClick={() => setEditing((e) => !e)} aria-pressed={editing}>
          {editing ? "Terminer" : "Personnaliser"}
        </button>
      </div>
      <div className="widget-grid">
        {shown.map((w, i) => {
          const def = HOME_WIDGETS.find((d) => d.id === w.id)!;
          return (
            <section key={w.id} className={`card widget widget--${w.size}`} aria-label={def.label} style={editing && !w.visible ? { opacity: 0.55 } : undefined}>
              <div className="widget__head">
                <div className="section-title">{def.label}</div>
                {editing && (
                  <>
                    <button className="btn btn--sm btn--ghost" aria-label={`Monter ${def.label}`} onClick={() => move(i, -1)} disabled={i === 0}>↑</button>
                    <button className="btn btn--sm btn--ghost" aria-label={`Descendre ${def.label}`} onClick={() => move(i, 1)} disabled={i === shown.length - 1}>↓</button>
                    <select aria-label={`Taille de ${def.label}`} value={w.size} onChange={(e) => patch(w.id, { size: e.target.value as "s" | "m" | "l" })}>
                      <option value="s">Petit</option>
                      <option value="m">Moyen</option>
                      <option value="l">Large</option>
                    </select>
                    <label style={{ fontSize: 12 }}>
                      <input type="checkbox" checked={w.visible} onChange={(e) => patch(w.id, { visible: e.target.checked })} /> Afficher
                    </label>
                  </>
                )}
              </div>
              {def.render()}
            </section>
          );
        })}
      </div>
    </div>
  );
}
