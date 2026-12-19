import { describe, expect, it } from 'vitest';
import { homeLayoutToConfig, cockpitLayoutToConfig, withSetupCard } from '../backend/src/engines/dashboards/migrate.js';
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
      // coordinates are the legacy ones; a height is kept only when the user's layout stored one, otherwise the card follows its content
      const stored = new Map((legacy?.widgets ?? []).map((w) => [w.id, w.h]));
      expect(got.map((c) => ({ i: c.i, x: c.x, y: c.y, w: c.w, h: c.h }))).toEqual(expected.map((l) => ({ i: l.i, x: l.x, y: l.y, w: l.w, h: typeof stored.get(l.i) === 'number' ? Math.max(2, stored.get(l.i)!) : 'auto' })));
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
    // global state + alerts first (always shown by the legacy page), the four legacy sections in the user's order and visibility,
    // "Activité récente" follows "resources", "Conteneurs" is new: hidden because the user had customised the layout
    expect(cfg.items.map((i) => i.id)).toEqual(['status', 'alerts', 'services', 'machines', 'quickActions', 'resources', 'containers', 'activity']);
    expect(cfg.layouts.desktop.map((c) => [c.i, c.hidden])).toEqual([['status', false], ['alerts', false], ['services', false], ['machines', true], ['quickActions', false], ['resources', false], ['containers', true], ['activity', false]]);
    expect(cfg.layouts.mobile.map((c) => c.i)).toEqual(cfg.items.map((i) => i.id));
    expect(cfg.layouts.desktop.every((c) => c.h === 'auto')).toBe(true);
    expect(cockpitLayoutToConfig(null).items).toHaveLength(8);
    expect(cockpitLayoutToConfig(null).layouts.desktop.find((c) => c.i === 'containers')!.hidden).toBe(false);   // never customised: the richer default
    // hidden resources hides its activity with it
    expect(cockpitLayoutToConfig([{ id: 'resources', visible: false }]).layouts.desktop.find((c) => c.i === 'activity')!.hidden).toBe(true);
    // only what the account can use
    const only = cockpitLayoutToConfig(null, { usable: (t) => t !== 'alerts' && t !== 'cockpit-quick-actions' && t !== 'cockpit-activity' });
    expect(only.items.map((i) => i.type)).not.toContain('alerts');
    expect(configSchema.safeParse(only).success).toBe(true);
  });
});

describe('automatic heights and usable widgets', () => {
  it('never customised: every card is "auto" and only usable types are carried', () => {
    const all = homeLayoutToConfig(null);
    expect(all.layouts.desktop.every((c) => c.h === 'auto')).toBe(true);
    const some = homeLayoutToConfig(null, { usable: (t) => t === 'household' || t === 'shortcuts' });
    expect(some.items.map((i) => i.type).sort()).toEqual(['household', 'shortcuts']);
    expect(configSchema.safeParse(some).success).toBe(true);
  });
  it('a customised layout keeps its coordinates exactly (the setup card is never prepended to it by the caller)', () => {
    const legacy = { widgets: [{ id: 'finance', visible: true, size: 's' as const, x: 8, y: 0, w: 4, h: 5 }, { id: 'tasks', visible: true, size: 'm' as const, x: 0, y: 0, w: 8, h: 9 }] };
    const cfg = homeLayoutToConfig(legacy);
    expect(cfg.layouts.desktop.find((c) => c.i === 'finance')).toMatchObject({ x: 8, y: 0, w: 4, h: 5 });
    expect(cfg.layouts.desktop.find((c) => c.i === 'tasks')).toMatchObject({ x: 0, y: 0, w: 8, h: 9 });
  });
  it('the setup card goes first on a never-customised Home, once', () => {
    const cfg = withSetupCard(homeLayoutToConfig(null, { usable: (t) => t !== 'tasks' }));
    expect(cfg.items[0].type).toBe('setup-checklist');
    expect(cfg.layouts.desktop[0]).toMatchObject({ x: 0, y: 0, w: 12, h: 'auto' });
    expect(cfg.layouts.mobile[0]).toMatchObject({ order: 0 });
    expect(configSchema.safeParse(cfg).success).toBe(true);
    expect(withSetupCard(cfg)).toBe(cfg);
  });
});

describe('Cockpit default widths: pairs share a row only when both halves exist', () => {
  const w = (cfg: ReturnType<typeof cockpitLayoutToConfig>, id: string) => cfg.layouts.desktop.find((c) => c.i === id)!.w;
  it('full account: status 7 | alerts 5, services 6 | resources 6, containers 6 | activity 6', () => {
    const c = cockpitLayoutToConfig(null);
    expect([w(c, 'status'), w(c, 'alerts'), w(c, 'services'), w(c, 'resources'), w(c, 'containers'), w(c, 'activity')]).toEqual([7, 5, 6, 6, 6, 6]);
    expect(c.items.find((i) => i.id === 'activity')!.settings).toEqual({ limit: 6 });
    expect(c.items.find((i) => i.id === 'containers')!.settings).toEqual({ limit: 5 });
  });
  it('restricted account (no alerts, no activity): the remaining cards use the full width instead of leaving a hole', () => {
    const c = cockpitLayoutToConfig(null, { usable: (t) => t !== 'alerts' && t !== 'cockpit-activity' && t !== 'cockpit-quick-actions' });
    expect([w(c, 'status'), w(c, 'containers')]).toEqual([12, 12]);
  });
});
