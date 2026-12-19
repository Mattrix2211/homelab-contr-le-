import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from '../backend/node_modules/bcryptjs/index.js';

const guest = (vmid: number, o: any = {}) => ({ vmid, name: `g${vmid}`, type: 'lxc', status: 'running', cpu: 12.34, mem: 100, maxmem: 400, disk: 1000, maxdisk: 4000, uptime: 99, ...o });
const backupsFail = false;
vi.mock('../backend/src/integrations/proxmox.js', async (orig) => ({ ...(await orig<any>()),
  proxmoxAvailable: () => true, getNodeStatus: async () => ({ status: 'online', uptime: 5, cpu: 10, memory: { used: 1, total: 2 }, rootfs: { used: 1, total: 2 } }),
  listGuests: async () => [guest(100), guest(101, { lock: 'backup', status: 'stopped' })],
  listStorages: async () => ({ ok: true, items: [{ id: 'local', type: 'dir', content: ['backup', 'iso'], usedBytes: 10, totalBytes: 100, active: true, shared: false }] }),
  listBackups: async () => (backupsFail ? { ok: false, error: 'proxmox http 500' } : { ok: true, items: [{ storage: 'local', vmid: 100, volid: 'a', sizeBytes: 1, createdAt: '2026-01-02T00:00:00.000Z' }, { storage: 'local', vmid: 100, volid: 'b', sizeBytes: 1, createdAt: '2026-01-05T00:00:00.000Z' }] }),
  snapshotCounts: async () => new Map([[100, 2], [101, null]]),
  listTasks: async () => ({ ok: true, items: [{ upid: 'u', type: 'vzdump', id: '100', user: 'root@pam', status: 'ERROR: boom', startedAt: null, endedAt: null, failed: true }] }),
}));
import { createApp } from '../backend/src/app.js';
import { runMigrations } from '../backend/src/db/client.js';
import { usersRepo } from '../backend/src/db/repo.js';

const app = createApp(); const pw = 'fictional-password'; let admin = '', carla = '';
beforeAll(async () => {
  runMigrations(); usersRepo.create('a@p.invalid', bcrypt.hashSync(pw, 4), 'admin', 'a', 'all'); usersRepo.create('c@p.invalid', bcrypt.hashSync(pw, 4), 'viewer', 'c', 'restricted');
  const login = async (e: string) => (await request(app).post('/api/auth/login').send({ email: e, password: pw })).headers['set-cookie'][0].split(';')[0];
  admin = await login('a@p.invalid'); carla = await login('c@p.invalid');
});
describe('GET /api/proxmox/overview', () => {
  it('shows allocated vs consumed, locks, snapshot counts, latest backup per guest, storages and failed tasks', async () => {
    const r = await request(app).get('/api/proxmox/overview').set('Cookie', admin); expect(r.status).toBe(200);
    const g100 = r.body.guests.find((g: any) => g.vmid === 100), g101 = r.body.guests.find((g: any) => g.vmid === 101);
    expect(g100).toMatchObject({ allocated: { memBytes: 400, diskBytes: 4000 }, consumed: { cpuPercent: 12.3, memBytes: 100, diskBytes: 1000 }, snapshots: 2, lastBackupAt: '2026-01-05T00:00:00.000Z', backupsKnown: true, lock: null });
    expect(g101).toMatchObject({ lock: 'backup', snapshots: null, lastBackupAt: null, backupsKnown: true });   // unknown snapshots stay null, never 0
    expect(r.body.storages.items[0]).toMatchObject({ id: 'local', usedBytes: 10, totalBytes: 100 }); expect(r.body.tasks.items[0].failed).toBe(true);
  });
  it('is closed to restricted accounts', async () => { expect((await request(app).get('/api/proxmox/overview').set('Cookie', carla)).status).toBe(403); });
});
