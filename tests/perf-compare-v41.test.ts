import { describe, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { autoLayout as v41, initialFolds } from '../frontend/src/lib/topologyLayout.js';
// Manual (PERF=1): V3 (revision 7494959, extracted to PERF_V3_SRC) against V4.1 on the SAME synthetic infrastructures.
const d = process.env.PERF === '1' ? describe : describe.skip;
const mk = (n: number): any[] => { const out: any[] = [{ id: 'pve', type: 'host', kind: 'proxmox', name: 'pve', parentId: null, review: 'accepted', live: { state: 'operational' } }, { id: 'dock', type: 'device', kind: 'docker-host', name: 'dock', parentId: 'pve', review: 'accepted', live: { state: 'operational' } }];
  for (let i = 0; i < n; i++) { const s = `s${Math.floor(i / 8)}`; if (i % 8 === 0) out.push({ id: s, type: 'device', kind: 'stack', name: s, parentId: 'dock', review: 'accepted', live: { state: 'operational' } }); out.push({ id: `c${i}`, type: 'service', kind: 'container', name: `c${i}`, parentId: s, review: 'accepted', live: { state: 'operational' } }); } return out; };
const time = (fn: () => void, runs = 5) => { fn(); const t = performance.now(); for (let i = 0; i < runs; i++) fn(); return Math.round(((performance.now() - t) / runs) * 10) / 10; };
d('V3 vs V4.1 layout', () => it('layout time', async () => {
  const v3 = (await import(/* @vite-ignore */ process.env.PERF_V3_SRC + '/topologyLayout.ts')) as typeof import('../frontend/src/lib/topologyLayout.js');
  for (const n of [40, 150, 600, 1500]) {
    const nodes = mk(n); const f3 = v3.initialFolds(nodes); const f4 = initialFolds(nodes);
    appendFileSync(process.env.PERF_OUT!, JSON.stringify({ resources: nodes.length, v3_open_ms: time(() => v3.autoLayout(nodes, new Set())), v41_tree_open_ms: time(() => v41(nodes, new Set())), v41_lanes_open_ms: time(() => v41(nodes, new Set(), undefined, { mode: 'lanes', width: 2000 })), v3_folded_ms: time(() => v3.autoLayout(nodes, f3)), v41_folded_ms: time(() => v41(nodes, f4)) }) + '\n');
  }
}, 300000));
