import { describe, expect, it } from 'vitest';
import * as M from '../frontend/src/dashboard/model.js';
import { META } from '../frontend/src/dashboard/meta.js';
import { CATALOG } from '../backend/src/engines/dashboards/catalog.js';
import { homeLayoutToConfig } from '../backend/src/engines/dashboards/migrate.js';
import { MAX_ITEMS, type DashboardConfig } from '../frontend/src/dashboard/types.js';

const base = (): DashboardConfig => homeLayoutToConfig({ widgets: [
  { id: 'tasks', visible: true, size: 'm', x: 0, y: 0, w: 6, h: 8 }, { id: 'calendar', visible: true, size: 'm', x: 6, y: 0, w: 6, h: 8 },
  { id: 'finance', visible: true, size: 's', x: 0, y: 8, w: 4, h: 5 }, { id: 'alerts', visible: false, size: 's' },
] }) as DashboardConfig;
const snapshot = (c: DashboardConfig) => JSON.stringify(c);

describe('catalogue contract: frontend meta and backend catalogue stay in sync', () => {
  it('same set of widget types', () => { expect(META.map((m) => m.type).sort()).toEqual(CATALOG.map((c) => c.type).sort()); });
  it('every format has a valid geometry inside the 12-column grid', () => {
    for (const m of META) for (const f of ['compact', 'standard', 'detail'] as const) {
      const g = m.formats[f]; expect(g.w).toBeLessThanOrEqual(12); expect(g.minW).toBeLessThanOrEqual(g.w); if (typeof g.h === 'number') expect(g.minH).toBeLessThanOrEqual(g.h);
    }
  });
  it('settings fields line up with the server schema keys', () => {
    for (const m of META) { const c = CATALOG.find((x) => x.type === m.type)!; for (const f of m.settings) expect(Object.keys((c.settings as any).shape)).toContain(f.key); }
  });
});

describe('device independence', () => {
  it('a phone move only changes the mobile order; desktop is byte-identical', () => {
    const c = base(), before = JSON.stringify(c.layouts.desktop);
    const next = M.moveItem(c, 'finance', -1, 'mobile');
    expect(JSON.stringify(next.layouts.desktop)).toBe(before);
    expect(M.phoneOrder(next).map((m) => m.i).slice(0, 3)).toEqual(['tasks', 'finance', 'calendar']);
  });
  it('a desktop move never changes the phone layout', () => {
    const c = base(), before = JSON.stringify(c.layouts.mobile);
    const next = M.moveItem(c, 'calendar', -1, 'desktop');
    expect(JSON.stringify(next.layouts.mobile)).toBe(before);
    expect(M.readingOrder(M.visibleDesktop(next)).map((d) => d.i)[0]).toBe('calendar');
  });
  it('hide per device; mobile format override leaves the desktop format alone', () => {
    let c = M.setHidden(base(), 'finance', 'mobile', true);
    expect(c.layouts.desktop.find((d) => d.i === 'finance')!.hidden).toBe(false);
    expect(M.phoneOrder(c).map((m) => m.i)).not.toContain('finance');
    c = M.setFormat(c, 'tasks', 'compact', 'mobile');
    expect(M.formatFor(c, 'tasks', 'mobile')).toBe('compact'); expect(M.formatFor(c, 'tasks', 'desktop')).toBe('standard');
    expect(c.layouts.desktop.find((d) => d.i === 'tasks')).toMatchObject({ w: 6, h: 8 });
  });
  it('showing a hidden widget on mobile puts it last without renumbering others', () => {
    let c = M.setHidden(base(), 'alerts', 'desktop', false);
    c = M.setHidden(c, 'alerts', 'mobile', false);
    expect(M.phoneOrder(c).at(-1)!.i).toBe('alerts');
    expect(M.visibleDesktop(c).find((d) => d.i === 'alerts')!.y).toBeGreaterThanOrEqual(13);
  });
});

describe('editing operations', () => {
  it('add / duplicate / remove keep both layouts complete and consistent', () => {
    let c = M.addItem(base(), 'host-metrics', 'standard', { hostId: 'h1' });
    expect(c.items).toHaveLength(9); const id = c.items.at(-1)!.id;
    expect(c.layouts.desktop.some((d) => d.i === id)).toBe(true); expect(c.layouts.mobile.some((d) => d.i === id)).toBe(true);
    c = M.duplicateItem(c, id); expect(c.items.filter((i) => i.type === 'host-metrics')).toHaveLength(2);
    expect(new Set(c.items.map((i) => i.id)).size).toBe(c.items.length);
    c = M.removeItem(c, id);
    expect(c.items.some((i) => i.id === id)).toBe(false); expect(c.layouts.desktop.every((d) => c.items.some((i) => i.id === d.i))).toBe(true);
  });
  it('refuses to exceed the 40-widget cap and unknown types', () => {
    let c = base(); while (c.items.length < MAX_ITEMS) c = M.addItem(c, 'household', 'compact');
    expect(M.addItem(c, 'household', 'compact')).toBe(c); expect(M.addItem(base(), 'nope', 'standard').items).toHaveLength(8);
  });
  it('grid result: untouched auto height stays auto, a manual resize becomes fixed', () => {
    let c = M.addItem(base(), 'household', 'standard'); const id = c.items.at(-1)!.id;
    const measured = { [id]: 4 };
    const g = M.toGrid(c, measured); expect(g.find((x) => x.i === id)!.h).toBe(4);
    expect(M.applyGrid(c, g, measured).layouts.desktop.find((d) => d.i === id)!.h).toBe('auto');
    expect(M.applyGrid(c, g.map((x) => (x.i === id ? { ...x, h: 7 } : x)), measured).layouts.desktop.find((d) => d.i === id)!.h).toBe(7);
  });
  it('automatic height follows the measured content (no minimum padding); the type size only stands in until measured; px -> rows', () => {
    const c = M.addItem(base(), 'household', 'standard'); const id = c.items.at(-1)!.id;
    expect(M.toGrid(c, { [id]: 1 }).find((x) => x.i === id)!.h).toBe(1);
    expect(M.toGrid(c, {}).find((x) => x.i === id)!.h).toBeGreaterThanOrEqual(3);          // not measured yet
    expect(M.toGrid(c, { [id]: 1 }).find((x) => x.i === id)!.minH).toBe(1);               // cannot be shrunk below its content
    expect(M.rowsFor(40)).toBe(1); expect(M.rowsFor(200)).toBe(4);
  });
  it('"hauteur selon le contenu": only the height changes, place and width are kept; a manual height keeps its type minimum', () => {
    const c = M.addItem(base(), 'household', 'standard'); const id = c.items.at(-1)!.id;
    const manual = M.applyGrid(c, M.toGrid(c).map((x) => (x.i === id ? { ...x, h: 7 } : x)));
    expect(manual.layouts.desktop.find((d) => d.i === id)!.h).toBe(7);
    expect(M.toGrid(manual).find((x) => x.i === id)!.minH).toBeGreaterThanOrEqual(2);
    const back = M.setAutoHeight(manual, id), a = back.layouts.desktop.find((d) => d.i === id)!, b = manual.layouts.desktop.find((d) => d.i === id)!;
    expect(a).toMatchObject({ h: 'auto', x: b.x, y: b.y, w: b.w });
    expect(M.fitAllHeights(manual).layouts.desktop.every((d) => d.h === 'auto')).toBe(true);
    expect(manual.layouts.desktop.find((d) => d.i === id)!.h).toBe(7);                    // pure
  });
  it('reset re-flows without losing visibility; operations are pure', () => {
    const c = base(), s = snapshot(c);
    const r = M.resetDevice(M.moveItem(c, 'calendar', -1, 'desktop'), 'desktop');
    expect(r.layouts.desktop.filter((d) => d.hidden).map((d) => d.i)).toEqual(['alerts']);
    expect(snapshot(c)).toBe(s);
  });
});

describe('undo / redo', () => {
  it('walks back and forth, ignores no-op pushes, is bounded', () => {
    let h = M.newHistory(base()); const c1 = M.setHidden(h.present, 'tasks', 'mobile', true);
    h = M.push(h, c1); expect(M.push(h, c1)).toBe(h);
    h = M.undo(h); expect(M.phoneOrder(h.present).map((m) => m.i)).toContain('tasks');
    h = M.redo(h); expect(M.phoneOrder(h.present).map((m) => m.i)).not.toContain('tasks');
    expect(M.undo(M.newHistory(1)).present).toBe(1);
    let b = M.newHistory(0); for (let i = 1; i <= 80; i++) b = M.push(b, i, 50); expect(b.past).toHaveLength(50);
  });
});

describe('compactRows (display only)', () => {
  it('lets a card move up into the room left by a card that left, never changes the order or overlaps', async () => {
    const { compactRows } = await import('../frontend/src/dashboard/model');
    const out = compactRows([{ i: 'a', x: 0, y: 0, w: 12, h: 4 }, { i: 'b', x: 0, y: 4, w: 6, h: 3 }, { i: 'c', x: 6, y: 4, w: 6, h: 3 }, { i: 'm', x: 0, y: 12, w: 12, h: 5 }]);
    expect(out.find((c) => c.i === 'm')!.y).toBe(7);
    expect(out.map((c) => c.i)).toEqual(['a', 'b', 'c', 'm']);
    expect(compactRows(out)).toEqual(out);                       // idempotent
  });
});
