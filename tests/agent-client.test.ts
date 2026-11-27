import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createAgentServer } from '../agent/src/server.js';
import { env } from '../backend/src/config/env.js';
import { dockerAvailable, dockerLastError, getContainerLogs, listContainers, performContainerAction } from '../backend/src/integrations/docker.js';

const KEY = 'z'.repeat(40);
const acted: string[] = [];
const server = createAgentServer({
  list: async () => [{ id: 'a1', name: 'portainer', status: 'online' }],
  resolve: async (r) => (r === 'a1' || r === 'portainer' ? { id: 'a1', name: 'portainer' } : r === 'self' ? { id: 's', name: 'x-docker-agent-1' } : null),
  logs: async () => 'hello', action: async (id, a) => { acted.push(`${id}:${a}`); }, imageDigest: async () => 'sha256:1',
}, { key: KEY, allowedActions: new Set(['restart']), allowedNames: ['*'], protectedNames: ['*docker-agent*'] });

beforeAll(async () => {
  vi.unstubAllGlobals(); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  env.docker.enabled = true; env.docker.agentUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; env.docker.agentKey = KEY;
});
afterAll(() => { server.close(); });

describe('backend docker client <-> agent (no socket in the backend)', () => {
  it('lists, reads logs and performs an allowed action through the signed protocol', async () => {
    expect(dockerAvailable()).toBe(true);
    expect((await listContainers())[0].name).toBe('portainer');
    expect(dockerLastError()).toBeNull();
    expect(await getContainerLogs('a1')).toBe('hello');
    await performContainerAction('a1', 'restart');
    expect(acted).toEqual(['a1:restart']);
  });
  it('surfaces agent refusals instead of pretending success', async () => {
    await expect(performContainerAction('self', 'restart')).rejects.toThrow('agent_target_protected');
    await expect(performContainerAction('a1', 'stop')).rejects.toThrow('agent_action_not_allowed');
    expect(acted).toEqual(['a1:restart']);
  });
  it('a wrong key makes the integration report an error, not an empty healthy list', async () => {
    env.docker.agentKey = 'w'.repeat(40);
    expect(await listContainers()).toEqual([]);
    expect(dockerLastError()).toBe('agent_unauthorized');
    env.docker.agentKey = KEY;
  });
});
