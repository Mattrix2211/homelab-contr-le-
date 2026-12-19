import { beforeAll, describe, expect, it } from 'vitest';
import { runMigrations, db } from '../backend/src/db/client.js';
import { activeHostDefs, activeServiceDefs, dockerHostId, legacyReferenced, listNodes } from '../backend/src/engines/infra.js';
import { refreshSnapshot } from '../backend/src/engines/monitoring.js';
import { promInstanceFor } from '../backend/src/integrations/prometheus.js';
import { usersRepo, grantsRepo } from '../backend/src/db/repo.js';

// A fresh install must never display an infrastructure that does not exist: the legacy registry is a migration set only.
describe('fresh install: no fictitious infrastructure', () => {
  beforeAll(() => { delete process.env.LEGACY_REGISTRY_SEED; runMigrations(); });
  it('starts with an empty topology and an empty snapshot', async () => {
    const s = await refreshSnapshot();
    expect(listNodes({ includeInactive: true })).toEqual([]);
    expect(activeHostDefs()).toEqual([]); expect(activeServiceDefs()).toEqual([]); expect(dockerHostId()).toBe('');
    expect(s.hosts).toEqual([]); expect(s.services).toEqual([]);
  });
  it('the registry only seeds when an access grant already references its historical ids', () => {
    expect(legacyReferenced()).toBe(false);
    const id = usersRepo.create('u@fresh.invalid', 'x', 'viewer', 'u', 'restricted');
    grantsRepo.replaceForUser(id, [{ resourceType: 'host', resourceId: 'm83', level: 'view' }]);
    expect(legacyReferenced()).toBe(true);
    activeHostDefs();
    expect(listNodes().some((n) => n.id === 'm83')).toBe(true);
    db.prepare('DELETE FROM infra_nodes').run();
  });
  it('the Prometheus instance label works for any resource id and never invents an address', () => {
    process.env.PROMETHEUS_INSTANCE_MON_SRV_2 = 'srv2.invalid:9100';
    expect(promInstanceFor({ id: 'mon-srv-2', ip: '' })).toBe('srv2.invalid:9100');
    expect(promInstanceFor({ id: 'x', ip: '192.0.2.5' })).toBe('192.0.2.5:9100');
    expect(promInstanceFor({ id: 'nas', ip: 'unknown' })).toBe('nas');
  });
});
