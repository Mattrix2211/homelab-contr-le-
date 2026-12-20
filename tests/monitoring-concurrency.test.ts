import { beforeAll, describe, expect, it, vi } from 'vitest';

// Several collectors refresh at once (10 s loop, a container action, a manual refresh). An OLDER observation that finishes LATER must never overwrite
// a more recent one. Docker is the controllable source here; the other integrations are disabled in tests.
const ct = (id: string, name: string, state = 'running') => ({ id, name, image: 'x', status: state === 'running' ? 'online' : 'offline', state, ports: [], createdAt: '2026-01-01T00:00:00Z' });
let pending: ((v: any[]) => void)[] = []; let mode: 'slow' | 'fast' = 'fast'; let fastData: any[] = [];
vi.mock('../backend/src/integrations/docker.js', async (orig) => ({ ...(await orig<any>()), dockerAvailable: () => true, dockerLastError: () => null,
  listContainers: () => mode === 'slow' ? new Promise<any[]>((r) => { pending.push(r); }) : Promise.resolve(fastData), setContainerActionGuard: () => undefined }));
import { runMigrations } from '../backend/src/db/client.js';
import { getSnapshot, refreshSnapshot, staleDiscardCount, installSnapshot, setRefreshOverride } from '../backend/src/engines/monitoring.js';
beforeAll(() => { runMigrations(); });
const names = () => getSnapshot().containers.map((c) => `${c.name}:${c.state}`).sort();

describe('concurrent refreshes', () => {
  it('a slow, older refresh that finishes AFTER a newer one is discarded and cannot overwrite it', async () => {
    mode = 'slow'; const older = refreshSnapshot();                       // starts first, waits on the engine
    mode = 'fast'; fastData = [ct('n1', 'app-new')]; await refreshSnapshot();   // starts later, finishes first
    expect(names()).toEqual(['app-new:running']);
    const before = staleDiscardCount();
    pending.shift()!([ct('o1', 'app-old')]); await older;                  // the old observation finally arrives
    expect(names()).toEqual(['app-new:running']);                         // …and is dropped
    expect(staleDiscardCount()).toBe(before + 1);
  });
  it('in-order refreshes still apply normally', async () => {
    mode = 'fast'; fastData = [ct('a', 'one')]; await refreshSnapshot(); fastData = [ct('a', 'one', 'exited')]; await refreshSnapshot();
    expect(names()).toEqual(['one:exited']);
  });
  it('the recette seam: with an override installed a route-triggered refresh returns the staged world, never live data', async () => {
    installSnapshot({ hosts: [], services: [], containers: [ct('s', 'staged')], generatedAt: new Date().toISOString() });
    setRefreshOverride(() => getSnapshot()); fastData = [ct('live', 'live-data')];
    await refreshSnapshot(); expect(names()).toEqual(['staged:running']);
    setRefreshOverride(null);
  });
});
