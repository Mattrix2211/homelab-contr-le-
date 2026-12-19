// Worker thread = its own SQLite connection to the same file (as a second process would have). Waits on a shared barrier, then
// tries to consume the same approval; reports whether it got the claim and, if so, performs a fake "business effect" (a counter row).
import { parentPort, workerData } from 'node:worker_threads';
const { missionId, agentId, userId, exec, barrier, effectsTable } = workerData as any;
const { consumeApproval, finishMission, stillAuthorized } = await import('../../backend/src/engines/agents/gateway.js');
const { db } = await import('../../backend/src/db/client.js');
parentPort!.postMessage({ ready: true });
Atomics.wait(new Int32Array(barrier), 0, 0);               // released by the main thread: all workers start together
const r = consumeApproval(agentId, userId, missionId, exec);
if (r.allowed && r.claim) {
  if (stillAuthorized(r.claim)) db.prepare(`INSERT INTO ${effectsTable} (mission_id, worker) VALUES (?, ?)`).run(missionId, String(workerData.n));
  finishMission(r.claim, 'done');
}
parentPort!.postMessage({ n: workerData.n, allowed: r.allowed, reason: r.reason });
