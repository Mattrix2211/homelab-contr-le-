import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { mdiArrowDown, mdiArrowUp } from "@mdi/js";
import { COMPONENTS } from "../registry";
import { DEFAULT_EMPTY, metaOf } from "../meta";
import { rowsFor } from "../model";
import type { Blocked, DashboardItem, EmptyPolicy, Format } from "../types";
import { WidgetStateProvider } from "./WidgetState";
import { Icon, IconButton, MenuButton, type MenuItem } from "../../ds";

/** What a blocked card says. Deliberately generic: it never tells whether a resource exists, only what the user can do about it. */
export const BLOCKED_TEXT: Record<Blocked, string> = {
  type_unavailable: "Vous n’avez plus accès à ce widget.",
  module_disabled: "Le module de ce widget est désactivé.",
  resource_unavailable: "Cette ressource n’est pas accessible (retirée ou non autorisée).",
};

export interface EditControls { menu: MenuItem[]; up?: () => void; down?: () => void; drag: boolean }

/** One widget: header, body (lazy component), loading / blocked / unavailable states and the "if empty" policy. */
export function WidgetCard({ item, format, cols, blocked, editing, controls, auto, onEmpty, onMeasure, onRemoveBlocked }: {
  item: DashboardItem; format: Format; cols: number; blocked?: Blocked; editing: boolean; controls?: EditControls;
  /** blocked widget: remove it from the dashboard (also outside edit mode) */ onRemoveBlocked?: () => void;
  /** desktop grid with automatic height: report the content height (in rows) */ auto?: boolean;
  onEmpty?: (id: string, empty: boolean) => void; onMeasure?: (id: string, rows: number) => void;
}) {
  const meta = metaOf(item.type);
  // undefined = the widget has not said anything yet. A card re-mounted off-screen (hidden while empty) must not announce "not empty" before its widget has spoken:
  // that made it flap in and out of the grid forever.
  const [emptyMsg, setEmptyMsg] = useState<string | null | undefined>(undefined);
  const report = useCallback((m: string | null) => setEmptyMsg(m), []);
  const policy: EmptyPolicy = item.empty ?? DEFAULT_EMPTY[item.type] ?? "show";
  const reduced = !!emptyMsg && policy === "reduce" && !editing;
  useEffect(() => { if (emptyMsg !== undefined) onEmpty?.(item.id, !!emptyMsg); }, [emptyMsg, item.id, onEmpty]);

  const section = useRef<HTMLElement>(null), body = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!auto || !inner.current || !section.current || !body.current) return;
    const ro = new ResizeObserver(() => {
      const chrome = section.current!.offsetHeight - body.current!.clientHeight;   // header + padding + border
      const rows = rowsFor(chrome + inner.current!.offsetHeight);
      onMeasure?.(item.id, rows);
    });
    ro.observe(inner.current);
    return () => ro.disconnect();
  }, [auto, item.id, onMeasure, reduced, blocked]);

  const Component = COMPONENTS[item.type];
  const title = meta?.title ?? "Widget";
  let content: ReactNode;
  if (blocked) {
    content = (
      <div className="widget__blocked" role="status">
        <span>{BLOCKED_TEXT[blocked]}</span>
        {onRemoveBlocked && <button type="button" className="btn btn--sm btn--ghost" aria-label={`Retirer ${meta?.title ?? "ce widget"} du tableau`} onClick={onRemoveBlocked}>Retirer</button>}
      </div>
    );
  } else if (!Component) {
    content = <div className="ds-note">Ce widget n’est pas encore disponible.</div>;
  } else {
    // The widget stays mounted while reduced (so it keeps reporting and comes back when data arrives); only a one-line message is shown.
    content = (
      <>
        {reduced && <div className="ds-note">{emptyMsg}</div>}
        <div hidden={reduced}><Suspense fallback={<div className="ds-skel" aria-hidden="true"><i /><i /></div>}><Component settings={item.settings} format={format} cols={cols} /></Suspense></div>
      </>
    );
  }
  return (
    <WidgetStateProvider report={report}>
      <section ref={section} className={`ds-card widget widget--cell${blocked ? " widget--blocked" : ""}${reduced ? " widget--reduced" : ""}${editing ? " widget--editing" : ""}`} aria-label={title} data-widget-type={item.type}>
        <div className={`widget__head${controls?.drag ? " widget__head--drag" : ""}`}>
          {meta && <span className="widget__icon" aria-hidden="true"><Icon path={meta.icon} size={16} /></span>}
          <div className="section-title">{title}</div>
          {editing && controls && (
            <>
              <IconButton path={mdiArrowUp} label={`Monter ${title}`} onClick={controls.up} disabled={!controls.up} />
              <IconButton path={mdiArrowDown} label={`Descendre ${title}`} onClick={controls.down} disabled={!controls.down} />
              <MenuButton label={`Actions pour ${title}`} items={controls.menu} />
            </>
          )}
        </div>
        <div ref={body} className="widget__body"><div ref={inner} className="widget__inner">{content}</div></div>
      </section>
    </WidgetStateProvider>
  );
}
