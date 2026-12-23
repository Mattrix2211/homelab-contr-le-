import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { mdiCellphone, mdiMonitor, mdiPlus, mdiRedo, mdiUndo } from "@mdi/js";
import { ApiError } from "../api/client";
import { PageHeader, IconButton, Icon, MenuButton, Segmented, type MenuItem } from "../ds";
import { useToast } from "../store/toast";
import { DashboardView } from "./engine/DashboardView";
import { CatalogModal } from "./editor/CatalogModal";
import { ConflictModal } from "./editor/ConflictModal";
import { ManageModal } from "./editor/ManageModal";
import { SettingsModal, type WidgetEdit } from "./editor/SettingsModal";
import { useCatalog, useDashboard, useDashboards, useSaveDashboard } from "./api";
import { DEFAULT_EMPTY, metaOf } from "./meta";
import * as M from "./model";
import { MAX_ITEMS, type DashboardConfig, type Device, type Target } from "./types";

// "Phone" layout is chosen from the width the dashboard really has (sidebar and margins excluded), not from the window: a 3-column
// card needs ~220 px, so below NARROW_PX the single-column phone layout is used (tablets in portrait, narrow windows).
export const NARROW_PX = 800;
function useNarrow(ref: React.RefObject<HTMLElement | null>) {
  const [n, setN] = useState(() => window.matchMedia(`(max-width: ${NARROW_PX}px)`).matches);   // first paint: window width, refined once measured
  useEffect(() => {
    const el = ref.current; if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => { const w = e.contentRect.width; if (w > 0) setN(w < NARROW_PX); });
    ro.observe(el); return () => ro.disconnect();
  }, [ref]);
  return n;
}

/**
 * Dashboard page shared by the Home (and, in B3-03d, the Homelab cockpit): tabs for several dashboards, the engine view,
 * and the "Personnaliser" editor (catalogue, per-widget settings, undo/redo, desktop/mobile preview, autosave with version check).
 */
export interface PageContext { isDefault: boolean; config?: DashboardConfig }
export function DashboardPage({ target, title, above }: { target: Target; title: string; above?: ReactNode | ((ctx: PageContext) => ReactNode) }) {
  const { push } = useToast();
  const pageRef = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(pageRef);
  const list = useDashboards(target);
  const [chosen, setChosen] = useState<string | null>(null);
  const summaries = list.data?.dashboards ?? [];
  const activeId = (chosen && summaries.some((d) => d.id === chosen) ? chosen : summaries.find((d) => d.isDefault)?.id ?? summaries[0]?.id);
  const detail = useDashboard(activeId);
  const save = useSaveDashboard();
  const serverCfg = detail.data?.dashboard.config;
  const blocked = detail.data?.blocked ?? {};

  const [editing, setEditing] = useState(false);
  const [hist, setHist] = useState<M.History<DashboardConfig> | null>(null);
  const [preview, setPreview] = useState<Device>("desktop");
  const [modal, setModal] = useState<null | "catalog" | "manage" | { settings: string }>(null);
  const [conflict, setConflict] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [note, setNote] = useState("");
  const version = useRef(1), lastSent = useRef(""), inflight = useRef(false);
  const [tick, setTick] = useState(0);

  const device: Device = narrow ? "mobile" : editing ? preview : "desktop";
  const cfg = editing && hist ? hist.present : serverCfg;
  const catalog = useCatalog(target, editing);

  // keep the version in step with the server while there is nothing unsaved
  useEffect(() => { if (detail.data && (!editing || JSON.stringify(hist?.present) === lastSent.current)) version.current = detail.data.dashboard.version; }, [detail.data, editing, hist]);

  const startEdit = () => { if (!serverCfg) return; setHist(M.newHistory(serverCfg)); lastSent.current = JSON.stringify(serverCfg); setConflict(false); setSaveError(false); setEditing(true); setNote("Mode personnalisation activé"); };
  const apply = useCallback((next: DashboardConfig, say?: string) => { setHist((h) => (h ? M.push(h, next) : h)); if (say) setNote(say); }, []);

  // autosave (debounced); one request at a time; a stale version is a conflict, never an overwrite
  useEffect(() => {
    if (!editing || !hist || !activeId || conflict) return;
    const json = JSON.stringify(hist.present);
    if (json === lastSent.current || inflight.current) return;
    const t = setTimeout(async () => {
      inflight.current = true;
      try {
        const d = await save.mutateAsync({ id: activeId, version: version.current, config: hist.present });
        version.current = d.dashboard.version; lastSent.current = json; setSaveError(false);
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) setConflict(true);
        else { setSaveError(true); push("error", e instanceof Error ? e.message : "Enregistrement impossible"); }
      } finally { inflight.current = false; setTick((x) => x + 1); }
    }, 500);
    return () => clearTimeout(t);
  }, [hist, editing, activeId, conflict, tick]);

  const finish = async () => {
    if (hist && activeId && JSON.stringify(hist.present) !== lastSent.current && !conflict) {
      try { const d = await save.mutateAsync({ id: activeId, version: version.current, config: hist.present }); version.current = d.dashboard.version; }
      catch (e) { if (e instanceof ApiError && e.status === 409) { setConflict(true); return; } push("error", e instanceof Error ? e.message : "Enregistrement impossible"); return; }
    }
    setEditing(false); setHist(null); setNote("Mode personnalisation terminé");
  };
  const reload = async () => { await detail.refetch(); setConflict(false); setEditing(false); setHist(null); setNote("Version enregistrée rechargée"); };
  const keepMine = async () => { await detail.refetch().then((r) => { if (r.data) version.current = r.data.dashboard.version; }); setConflict(false); setTick((x) => x + 1); };

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || (e.ctrlKey || e.metaKey) === false || e.key.toLowerCase() !== "z") return;
      e.preventDefault(); setHist((h) => (h ? (e.shiftKey ? M.redo(h) : M.undo(h)) : h));
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [editing]);

  // "Retirer" on a blocked card works outside edit mode too: one save of the stored config without that widget (stale version = conflict, as everywhere)
  const removeBlocked = async (id: string) => {
    if (!activeId || !serverCfg) return;
    if (editing) { if (hist) apply(M.removeItem(hist.present, id), "Widget retiré"); return; }
    try { const d = await save.mutateAsync({ id: activeId, version: detail.data!.dashboard.version, config: M.removeItem(serverCfg, id) }); version.current = d.dashboard.version; setNote("Widget retiré"); }
    catch (e) { if (e instanceof ApiError && e.status === 409) { await detail.refetch(); push("error", "Ce tableau a été modifié ailleurs : réessayez."); } else push("error", e instanceof Error ? e.message : "Action impossible"); }
  };

  const menuFor = useMemo(() => (id: string): MenuItem[] => {
    const c = hist?.present; if (!c) return [];
    const title = metaOf(c.items.find((i) => i.id === id)?.type ?? "")?.title ?? "widget";
    return [
      { label: "Réglages", onSelect: () => setModal({ settings: id }) },
      ...(device === "desktop" && c.layouts.desktop.find((d) => d.i === id)?.h !== "auto" ? [{ label: "Hauteur selon le contenu", onSelect: () => apply(M.setAutoHeight(c, id), `${title} : hauteur automatique`) }] : []),
      { label: "Dupliquer", disabled: c.items.length >= MAX_ITEMS, onSelect: () => apply(M.duplicateItem(c, id), `${title} dupliqué`) },
      { label: device === "mobile" ? "Masquer sur téléphone" : "Masquer sur ordinateur", onSelect: () => apply(M.setHidden(c, id, device, true), `${title} masqué`) },
      { label: "Supprimer", danger: true, onSelect: () => apply(M.removeItem(c, id), `${title} supprimé`) },
    ];
  }, [hist, device, apply]);

  const hiddenHere = cfg ? (device === "mobile" ? cfg.layouts.mobile.filter((m) => m.hidden) : cfg.layouts.desktop.filter((d) => d.hidden)).map((c) => c.i) : [];
  const settingsItem = typeof modal === "object" && modal ? hist?.present.items.find((i) => i.id === modal.settings) : undefined;
  const addable = (type: string) => {
    const c = hist!.present, f = catalog.data?.widgets.find((w) => w.type === type)?.defaultFormat ?? "standard";
    apply(M.addItem(c, type, f), `${metaOf(type)?.title ?? "Widget"} ajouté`); setModal(null);
  };

  const actions = editing ? (
    <div className="dash-editbar">
      <div className="dash-editbar__grp">
        {!narrow && <Segmented label="Aperçu" size="sm" value={preview} onChange={setPreview} options={[{ value: "desktop", label: <><Icon path={mdiMonitor} size={14} /> Ordinateur</> }, { value: "mobile", label: <><Icon path={mdiCellphone} size={14} /> Téléphone</> }]} />}
        <IconButton path={mdiUndo} label="Annuler" disabled={!hist?.past.length} onClick={() => setHist((h) => (h ? M.undo(h) : h))} />
        <IconButton path={mdiRedo} label="Rétablir" disabled={!hist?.future.length} onClick={() => setHist((h) => (h ? M.redo(h) : h))} />
        <MenuButton label="Plus d’actions" items={[
          { label: "Mes tableaux…", onSelect: () => setModal("manage") },
          ...(device === "desktop" ? [{ label: "Ajuster toutes les hauteurs au contenu", onSelect: () => hist && apply(M.fitAllHeights(hist.present), "Hauteurs ajustées au contenu") }] : []),
          { label: "Réinitialiser la disposition", onSelect: () => hist && apply(M.resetDevice(hist.present, device), "Disposition réinitialisée") },
        ]} />
      </div>
      <div className="dash-editbar__grp dash-editbar__grp--main">
        <button type="button" className="btn btn--sm" aria-label="Ajouter un widget" onClick={() => setModal("catalog")}><Icon path={mdiPlus} size={16} /> Ajouter</button>
        <button type="button" className="btn btn--sm btn--primary" onClick={finish}>Terminer</button>
      </div>
    </div>
  ) : <button type="button" className="btn btn--sm btn--ghost" onClick={startEdit} disabled={!serverCfg}>Personnaliser</button>;

  return (
    <div className="page page--wide" ref={pageRef}>
      <PageHeader title={title} actions={actions} />
      <div className="sr-only" role="status" aria-live="polite">{note}</div>
      {editing && saveError && <div role="alert" className="ds-note ds-note--crit">Enregistrement impossible. <button className="btn btn--sm btn--ghost" onClick={() => { setSaveError(false); setTick((x) => x + 1); }}>Réessayer</button></div>}
      {editing && hiddenHere.length > 0 && cfg && (
        <div className="ds-card dash-hidden" role="group" aria-label="Widgets masqués">
          <span className="section-title">Masqués ici</span>
          {hiddenHere.map((id) => { const it = cfg.items.find((i) => i.id === id); return it ? <button key={id} type="button" className="btn btn--sm" onClick={() => apply(M.setHidden(cfg, id, device, false), `${metaOf(it.type)?.title} affiché`)}>+ {metaOf(it.type)?.title ?? it.type}</button> : null; })}
        </div>
      )}
      {typeof above === "function" ? above({ isDefault: summaries.find((d) => d.id === activeId)?.isDefault ?? false, config: serverCfg }) : above}
      {summaries.length > 1 && (
        <div className="dash-tabs"><Segmented mode="tabs" label="Tableaux de bord" value={activeId ?? ""} onChange={(v) => !editing && setChosen(v)} options={summaries.map((d) => ({ value: d.id, label: <span className="dash-tabs__name" title={d.name}>{d.name}</span>, disabled: editing && d.id !== activeId }))} /></div>
      )}
      {list.isError || detail.isError ? <div role="alert" className="ds-note ds-note--crit">Tableau de bord indisponible. <button className="btn btn--sm btn--ghost" onClick={() => { list.refetch(); detail.refetch(); }}>Réessayer</button></div>
        : !cfg ? <div className="ds-skel" aria-hidden="true"><i /><i /><i /></div>
        : cfg.items.length === 0 || (device === "desktop" ? M.visibleDesktop(cfg).length : M.phoneOrder(cfg).length) === 0 && !editing ? (
          <div className="ds-card"><div className="ds-note">{cfg.items.length === 0 ? "Ce tableau est vide." : "Aucun widget affiché."} {!editing && <button className="btn btn--sm btn--ghost" onClick={startEdit}>Personnaliser</button>}</div></div>
        ) : (
          <div className={device === "mobile" && !narrow ? "dash-phone" : undefined} data-preview={device === "mobile" && !narrow ? "mobile" : undefined}>
            <DashboardView config={cfg} blocked={blocked} device={device} editing={editing} onChange={(n) => apply(n)} menuFor={menuFor} onRemoveBlocked={removeBlocked} />
          </div>
        )}
      {modal === "catalog" && hist && <CatalogModal target={target} full={hist.present.items.length >= MAX_ITEMS} onPick={addable} onClose={() => setModal(null)} />}
      {modal === "manage" && activeId && <ManageModal target={target} list={summaries} activeId={activeId} limit={list.data?.limits.dashboards ?? 20} onSelect={(id) => { setChosen(id); if (editing) { setEditing(false); setHist(null); } }} onClose={() => setModal(null)} />}
      {settingsItem && hist && <SettingsModal item={settingsItem} format={M.formatFor(hist.present, settingsItem.id, device)} device={device} onClose={() => setModal(null)}
        onSave={(e: WidgetEdit) => { let c = M.setSettings(hist.present, settingsItem.id, e.settings); c = M.setFormat(c, settingsItem.id, e.format, device); c = M.setEmpty(c, settingsItem.id, e.empty === (DEFAULT_EMPTY[settingsItem.type] ?? "show") ? undefined : e.empty); apply(c, "Réglages enregistrés"); }} />}
      {conflict && <ConflictModal onReload={reload} onKeep={keepMine} />}
    </div>
  );
}
