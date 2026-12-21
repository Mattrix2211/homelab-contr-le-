import { describe, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { autoLayout, initialFolds } from '../frontend/src/lib/topologyLayout.js';

// Manual (PERF=1): time of the automatic topology layout (dagre) for several infrastructure sizes, with and without the initial folds.
const d = process.env.PERF === '1' ? describe : describe.skip;
const mk = (n: number): any[] => { const out: any[] = [{ id: 'pve', type: 'host', kind: 'proxmox', name: 'pve', parentId: null, review: 'accepted', live: { state: 'operational' } }, { id: 'dock', type: 'device', kind: 'docker-host', name: 'dock', parentId: 'pve', review: 'accepted', live: { state: 'operational' } }];
  for (let i = 0; i < n; i++) { const s = `s${Math.floor(i / 8)}`; if (i % 8 === 0) out.push({ id: s, type: 'device', kind: 'stack', name: s, parentId: 'dock', review: 'accepted', live: { state: 'operational' } }); out.push({ id: `c${i}`, type: 'service', kind: 'container', name: `c${i}`, parentId: s, review: 'accepted', live: { state: 'operational' } }); } return out; };
d('layout perf', () => it('dagre layout', () => {
  for (const n of [15, 150, 600, 1500]) {
    const nodes = mk(n); const t = performance.now(); for (let i = 0; i < 5; i++) autoLayout(nodes, new Set()); const open = (performance.now() - t) / 5;
    const f = initialFolds(nodes); const t2 = performance.now(); for (let i = 0; i < 5; i++) autoLayout(nodes, f); const folded = (performance.now() - t2) / 5;
    appendFileSync(process.env.PERF_OUT ?? 'perf-layout.jsonl', JSON.stringify({ resources: nodes.length, layoutAllOpenMs: Math.round(open), layoutInitialFoldsMs: Math.round(folded) }) + '\n');
  }
}, 120000));
