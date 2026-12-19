import { useCallback, useMemo, useState } from "react";
import ReactGridLayout, { useContainerWidth } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { DEFAULT_EMPTY } from "../meta";
import { applyGrid, compactRows, formatFor, itemOf, moveItem, phoneOrder, readingOrder, toGrid, visibleDesktop } from "../model";
import type { Blocked, DashboardConfig, Device } from "../types";
import { GRID_COLS } from "../types";
import { WidgetCard, type EditControls } from "./WidgetCard";
import type { MenuItem } from "../../ds";

/**
 * Renders one dashboard for one device. Desktop = 12-column grid (drag/resize while editing, automatic heights by default);
 * mobile = a single column in the phone's own order. Both read their own layout: the other one is never touched.
 */
export function DashboardView({ config, blocked, device, editing, onChange, menuFor, onRemoveBlocked }: {
  config: DashboardConfig; blocked: Record<string, Blocked>; device: Device; editing: boolean;
  onChange?: (next: DashboardConfig) => void; menuFor?: (id: string) => MenuItem[]; onRemoveBlocked?: (id: string) => void;
}) {
  const [measured, setMeasured] = useState<Record<string, number>>({});
  const [empty, setEmpty] = useState<Record<string, boolean>>({});
  const { width, containerRef, mounted } = useContainerWidth();
  const onMeasure = useCallback((id: string, rows: number) => setMeasured((m) => (m[id] === rows ? m : { ...m, [id]: rows })), []);
  const onEmpty = useCallback((id: string, e: boolean) => setEmpty((m) => (m[id] === e ? m : { ...m, [id]: e })), []);

  const policyOf = (id: string) => itemOf(config, id)?.empty ?? DEFAULT_EMPTY[itemOf(config, id)?.type ?? ""] ?? "show";
  const reduced = useMemo(() => new Set(Object.keys(empty).filter((id) => empty[id] && policyOf(id) === "reduce" && !editing)), [empty, config, editing]);
  const hiddenEmpty = (id: string) => !editing && !!empty[id] && policyOf(id) === "hide";

  const cell = (id: string, auto: boolean, ids: string[], idx: number) => {
    const it = itemOf(config, id)!;
    const controls: EditControls = {
      menu: menuFor?.(id) ?? [], drag: device === "desktop",
      up: idx > 0 ? () => onChange?.(moveItem(config, id, -1, device, measured)) : undefined,
      down: idx < ids.length - 1 ? () => onChange?.(moveItem(config, id, 1, device, measured)) : undefined,
    };
    return <WidgetCard key={id} item={it} format={formatFor(config, id, device)} cols={device === "desktop" ? config.layouts.desktop.find((d) => d.i === id)?.w ?? 4 : GRID_COLS}
      blocked={blocked[id]} onRemoveBlocked={onRemoveBlocked ? () => onRemoveBlocked(id) : undefined} editing={editing} controls={editing ? controls : undefined} auto={auto} onEmpty={onEmpty} onMeasure={onMeasure} />;
  };

  if (device === "mobile") {
    const ids = phoneOrder(config).map((m) => m.i);
    return (
      <div className="dash-list" data-device="mobile">
        {ids.filter((id) => !hiddenEmpty(id)).map((id) => <div key={id} className="dash-list__cell">{cell(id, false, ids, ids.indexOf(id))}</div>)}
        <Probes ids={ids.filter(hiddenEmpty)} render={(id) => cell(id, false, ids, 0)} />
      </div>
    );
  }
  const vis = visibleDesktop(config);
  const ids = readingOrder(vis).map((d) => d.i);
  const shown = vis.filter((d) => !hiddenEmpty(d.i));
  const layout = compactRows(toGrid({ ...config, layouts: { ...config.layouts, desktop: shown } }, measured, reduced));   // display only: stored coordinates are never rewritten by this
  return (
    <div ref={containerRef as React.RefObject<HTMLDivElement>} className="widget-area" data-device="desktop">
      {mounted && (
        <ReactGridLayout
          layout={layout} width={width}
          gridConfig={{ cols: GRID_COLS, rowHeight: 40, margin: [16, 16], containerPadding: [0, 0] }}
          dragConfig={{ enabled: editing, handle: ".widget__head--drag", cancel: "button, select, input, a, [role=menu]" }}
          resizeConfig={{ enabled: editing }}
          onDragStop={(l) => onChange?.(applyGrid(config, l, measured, reduced))}
          onResizeStop={(l) => onChange?.(applyGrid(config, l, measured, reduced))}
        >
          {shown.map((d) => <div key={d.i}>{cell(d.i, d.h === "auto" || reduced.has(d.i), ids, ids.indexOf(d.i))}</div>)}
        </ReactGridLayout>
      )}
      <Probes ids={vis.filter((d) => hiddenEmpty(d.i)).map((d) => d.i)} render={(id) => cell(id, false, ids, 0)} />
    </div>
  );
}

/** Widgets hidden because they are empty stay mounted off-screen so they reappear by themselves when data shows up. */
function Probes({ ids, render }: { ids: string[]; render: (id: string) => React.ReactNode }) {
  if (ids.length === 0) return null;
  return <div hidden aria-hidden="true">{ids.map((id) => <div key={id}>{render(id)}</div>)}</div>;
}
