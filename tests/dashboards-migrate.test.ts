import { describe, expect, it } from 'vitest';
import { homeLayoutToConfig, cockpitLayoutToConfig } from '../backend/src/engines/dashboards/migrate.js';
import { configSchema } from '../backend/src/engines/dashboards/model.js';
import { phoneOrder, toLayout, type GridPref } from '../frontend/src/lib/homeGrid.js';

// The legacy Home reconcile (pages/Home.tsx) appended unknown widgets visible with their default size, in catalogue order.
const ORDER = ['tasks', 'calendar', 'finance', 'upcoming', 'alerts', 'homelab', 'household', 'shortcuts'];
const DEF: Record<string, 's' | 'm' | 'l'> = { tasks: 'm', calendar: 'm' };
const reconcile = (saved: GridPref[] = []): GridPref[] => [...saved.filter((w) => ORDER.includes(w.id)), ...ORDER.filter((id) => !saved.some((w) => w.id === id)).map((id) => ({ id, visible: true, size: DEF[id] ?? 's' }) as GridPref)];

const fixtures: Record<string, { widgets?: GridPref[]; mobileOrder?: string[] } | null> = {
  'never customised': null,
  'sizes only (pre-grid)': { widgets: [{ id: 'tasks', visible: true, size: 'm' }, { id: 'calendar', visible: true, size: 'm' }, { id: 'finance', visible: true, size: 's' }, { id: 'alerts', visible: false, size: 'm' }, { id: 'shortcuts', visible: true, size: 'l' }] },
  'custom coordinates': { widgets: [{ id: 'finance', visible: true, size: 's', x: 8, y: 0, w: 4, h: 5 }, { id: 'tasks', visible: true, size: 'm', x: 0, y: 0, w: 8, h: 9 }, { id: 'alerts', visible: true, size: 'l', x: 0, y: 9, w: 12, h: 4 }] },
  'hidden widget with geometry': { widgets: [{ id: 'tasks', visible: false, size: 'm', x: 3, y: 2, w: 6, h: 7 }, { id: 'calendar', visible: true, size: 'm' }] },
  'own phone order': { widgets: [{ id: 'tasks', visible: true, size: 'm', x: 0, y: 0, w: 6, h: 8 }, { id: 'calendar', visible: true, size: 'm', x: 6, y: 0, w: 6, h: 8 }, { id: 'finance', visible: true, size: 's', x: 0, y: 8, w: 4, h: 5 }], mobileOrder: ['finance', 'calendar'] },
  'unknown legacy id dropped': { widgets: [{ id: 'removed-widget' as any, visible: true, size: 'm' }, { id: 'household', visible: true, size: 's' }] },
};

describe('home layout -> dashboard config (no loss, same positions)', () => {
  for (const [name, legacy] of Object.entries(fixtures)) {
    it(name, () => {
      const cfg = homeLayoutToConfig(legacy as any);
      expect(configSchema.safeParse(cfg).success).toBe(true);
      const widgets = reconcile(legacy?.widgets);
      // same desktop geometry as what the legacy page rendered
      const expected = toLayout(widgets);
      const got = cfg.layouts.desktop.filter((c) => !c.hidden);
      expect(got.map((c) => ({ i: c.i, x: c.x, y: c.y, w: c.w, h: c.h }))).toEqual(expected.map((l) => ({ i: l.i, x: l.x, y: l.y, w: l.w, h: l.h })));
      // same visibility, same phone order, independent of desktop
      const hiddenIds = widgets.filter((w) => !w.visible).map((w) => w.id).sort();
      expect(cfg.layouts.desktop.filter((c) => c.hidden).map((c) => c.i).sort()).toEqual(hiddenIds);
      expect(cfg.layouts.mobile.filter((c) => c.hidden).map((c) => c.i).sort()).toEqual(hiddenIds);
      const phone = cfg.layouts.mobile.filter((c) => !c.hidden).sort((a, b) => a.order - b.order).map((c) => c.i);
      expect(phone).toEqual(phoneOrder(widgets, legacy?.mobileOrder).map((w) => w.id));
      // every legacy widget survives as exactly one item
      expect(cfg.items.map((i) => i.id).sort()).toEqual([...ORDER].sort());
    });
  }
  it('keeps a hidden widget\'s stored geometry so re-showing it restores its place', () => {
    const cfg = homeLayoutToConfig(fixtures['hidden widget with geometry'] as any);
    expect(cfg.layouts.desktop.find((c) => c.i === 'tasks')).toMatchObject({ hidden: true, x: 3, y: 2, w: 6, h: 7 });
  });
});

describe('cockpit layout -> dashboard config', () => {
  it('one composite widget per section, same order and visibility; missing sections appended visible', () => {
    const cfg = cockpitLayoutToConfig([{ id: 'services', visible: true }, { id: 'machines', visible: false }, { id: 'ghost', visible: true }]);
    expect(configSchema.safeParse(cfg).success).toBe(true);
    expect(cfg.items.map((i) => i.id)).toEqual(['services', 'machines', 'quickActions', 'resources']);
    expect(cfg.layouts.desktop.map((c) => [c.i, c.hidden])).toEqual([['services', false], ['machines', true], ['quickActions', false], ['resources', false]]);
    expect(cfg.layouts.mobile.map((c) => c.i)).toEqual(['services', 'machines', 'quickActions', 'resources']);
    expect(cockpitLayoutToConfig(null).items).toHaveLength(4);
  });
});
