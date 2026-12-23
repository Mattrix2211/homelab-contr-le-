import { describe, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { runMigrations } from '../backend/src/db/client.js';
import { createManualNode, isExpectedStopped, listNodes } from '../backend/src/engines/infra.js';
import { createSchedule } from '../backend/src/engines/schedules.js';
import { periodsFor } from '../backend/src/engines/statePeriods.js';
// Manual (PERF=1): cost of the V4.1 additions on the hot paths (monitoring tick, availability report) on an isolated database.
const d = process.env.PERF === '1' ? describe : describe.skip;
const time = (fn: () => void, runs: number) => { fn(); const t = performance.now(); for (let i = 0; i < runs; i++) fn(); return Math.round(((performance.now() - t) / runs) * 1000) / 1000; };
d('backend hot paths', () => it('isExpectedStopped / periodsFor', () => {
  runMigrations(); const plain = Array.from({ length: 300 }, (_, i) => createManualNode({ type: 'service', kind: 'container', name: `c${i}` }));
  const withS = createManualNode({ type: 'host', kind: 'standalone', name: 'planifiée' }); createSchedule(withS, { mode: 'off', kind: 'weekly', days: [1, 2, 3, 4, 5, 6, 7], start: '22:00', end: '07:00', tz: 'Europe/Paris' }, 'perf');
  const out = {
    listNodes_ms: time(() => { listNodes(); }, 20),
    isExpectedStopped_noSchedule_ms: time(() => { for (const id of plain) isExpectedStopped(id); }, 20) / plain.length,
    isExpectedStopped_withSchedule_ms: time(() => { isExpectedStopped(withS); }, 200),
    periodsFor_400d_noSchedule_ms: time(() => { periodsFor(plain[0]); }, 50),
    periodsFor_400d_withSchedule_ms: time(() => { periodsFor(withS); }, 20),
  };
  appendFileSync(process.env.PERF_OUT!, JSON.stringify(out) + '\n');
}, 120000));
