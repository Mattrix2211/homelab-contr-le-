import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, vi } from 'vitest';
import nock from 'nock';
nock.disableNetConnect();
nock.enableNetConnect(/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/);
const dir = mkdtempSync(join(tmpdir(), 'squale-test-'));
process.env.DB_PATH = join(dir, 'fixture.db');
process.env.DOTENV_CONFIG_PATH = join(dir, 'no-env-file');
process.env.JWT_SECRET = 'fictional-test-key-not-a-production-secret';
process.env.COOKIE_SECURE = 'false';
process.env.NODE_ENV = 'test';
process.env.SQUALE_IN_CONTAINER = 'false';   // the test runner is not Squale's container; tests that need the containerised case override the signals
for (const name of ['DOCKER','PROMETHEUS','PROXMOX','HOMEASSISTANT','TRUENAS','UPTIME_KUMA','ADGUARD','NPM','WIREGUARD','FRIGATE','ZIGBEE2MQTT','UPDATE_CHECK','ANOMALY_DETECTION']) process.env[name + '_ENABLED'] = 'false';
// Fail closed: any unexpected outbound fetch fails the test. Supertest uses local HTTP.
vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Outbound fetch forbidden in tests'); }));
afterAll(async () => {
 const { db } = await import('../backend/src/db/client.js');
 db.close();
 nock.cleanAll();
 nock.enableNetConnect();
 rmSync(dir, { recursive: true, force: true });
});
