import { describe, expect, it } from 'vitest';
import { confirmHostStatuses, inheritHostState, OFFLINE_CONFIRM_TICKS } from '../backend/src/engines/monitoring.js';
const host = (status: string) => ({ id: 'hx', name: 'Hx', role: '', ip: '', kind: 'standalone', status, unavailableReason: 'API injoignable' }) as any;
describe('connector errors are not confirmed outages', () => {
  it('reports unknown until the failure is confirmed, then offline, and recovers at once', () => {
    for (let i = 1; i < OFFLINE_CONFIRM_TICKS; i++) {
      const [h] = confirmHostStatuses([host('offline')]);
      expect(h.status).toBe('unknown');
      expect(h.unavailableReason).toContain(`${i}/${OFFLINE_CONFIRM_TICKS}`);
    }
    expect(confirmHostStatuses([host('offline')])[0].status).toBe('offline');
    expect(confirmHostStatuses([host('online')])[0].status).toBe('online');
    expect(confirmHostStatuses([host('offline')])[0].status).toBe('unknown'); // streak restarted
  });
  it('services mirroring a host never claim online when the host is not', () => {
    const svc = [{ id: 'home-assistant', hostId: 'hx', status: 'online' }, { id: 'other', hostId: 'hx', status: 'online' }] as any;
    const out = inheritHostState(svc, [host('unknown')]);
    expect(out[0].status).toBe('unknown');
    expect(out[1].status).toBe('online');
    expect(inheritHostState([{ id: 'truenas', hostId: 'hx', status: 'unknown', unavailableReason: 'non configurée' }] as any, [host('online')])[0].unavailableReason).toBe('non configurée');
  });
});
