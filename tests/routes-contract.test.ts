import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createApp } from '../backend/src/app.js';

// Non-regression of the historical HomeLab API: every route recorded in tests/routes-baseline.json (L1-A inventory)
// must still be served by the app (method + path). New routes may be added, existing ones must not disappear.
type Layer = { route?: { path: string; methods: Record<string, boolean> }; name?: string; handle?: { stack?: Layer[] }; regexp?: RegExp };
function mountPath(l: Layer): string {
  const src = l.regexp?.source ?? '';
  const m = src.match(/^\^((?:\\\/[^\\()?]+)*)\\\/\?\(\?=\\\/\|\$\)$/);
  return m ? m[1].replace(/\\\//g, '/') : '';
}
function collect(stack: Layer[], prefix = ''): Set<string> {
  const out = new Set<string>();
  for (const l of stack) {
    if (l.route) {
      for (const method of Object.keys(l.route.methods)) out.add(`${method.toUpperCase()} ${prefix}${l.route.path === '/' ? '' : l.route.path}`.replace(/:\w+/g, ':p') || '/');
    } else if (l.name === 'router' && l.handle?.stack) {
      for (const r of collect(l.handle.stack, prefix + mountPath(l))) out.add(r);
    }
  }
  return out;
}

describe('historical HomeLab API contract', () => {
  const app = createApp() as unknown as { _router: { stack: Layer[] } };
  const served = collect(app._router.stack);
  const baseline = JSON.parse(readFileSync('tests/routes-baseline.json', 'utf8')) as [string, string, string][];

  it('introspection works (sanity)', () => {
    expect(served.size).toBeGreaterThan(150);
    expect(served.has('GET /api/health')).toBe(true);
  });
  it('still serves every route of the L1-A baseline', () => {
    const missing = baseline.map(([m, p]) => `${m} ${p}`.replace(/:\w+/g, ':p')).filter((r) => !served.has(r));
    expect(missing).toEqual([]);
  });
});
