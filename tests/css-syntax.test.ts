import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { transformSync } from '../frontend/node_modules/esbuild/lib/main.js';
// A stray "}" used to ship in ds.css (B3-02) and only surfaced as a build warning: make it a test failure.
describe('stylesheets', () => {
  for (const f of readdirSync('frontend/src/styles').filter((n) => n.endsWith('.css'))) {
    it(`${f} parses without warning`, () => {
      const r = transformSync(readFileSync(`frontend/src/styles/${f}`, 'utf8'), { loader: 'css', minify: true, logLevel: 'silent' });
      expect(r.warnings.map((w) => `${w.text} @${w.location?.line}`)).toEqual([]);
    });
  }
});
