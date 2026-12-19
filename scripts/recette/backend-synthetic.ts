// Recette-only entry point: the REAL backend (routes, authentication, authorisation filtering, WebSocket broadcaster, database, events) with the
// monitoring snapshot replaced by SYNTHETIC data. Nothing is injected in the browser: every number a profile sees has been through the same
// filtering as in production. No product file is modified; the snapshot object returned by getSnapshot() is updated in place (no real
// integration is polled, so the loop that would replace it is not started).
//   cd backend && npx tsx ../scripts/recette/backend-synthetic.ts
import http from "node:http";
import { env } from "../../backend/src/config/env.js";
import { runMigrations, db } from "../../backend/src/db/client.js";
import { seedAdmin } from "../../backend/src/db/seed.js";
import { getSnapshot, raiseAlert, setAlertListener } from "../../backend/src/engines/monitoring.js";
import { createSnapshotBroadcaster } from "../../backend/src/ws/index.js";
import { ensureDefaultHousehold } from "../../backend/src/engines/households.js";
import { applyAllIntegrationSettings } from "../../backend/src/integrations/settings.js";
import { createApp } from "../../backend/src/app.js";
import { eventsRepo } from "../../backend/src/db/repo.js";
// @ts-expect-error plain JS module shared with the other recette scripts
import { SYNTH } from "./fixtures-homelab.mjs";

const IDS: Record<string, string> = { h1: "rpi", h2: "m83", h3: "m710q", h4: "backup" };   // real registry ids for the first three
const remap = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/"(h[1-4])"/g, (_m: string, k: string) => `"${IDS[k]}"`));
const TS = ["collectedAt", "lastSuccessAt", "lastSampleAt", "lastChangeAt", "lastConfirmedUpAt", "lastSeenAt"];
// timestamps are re-based on "now" at each tick, so nothing ever looks stale because the recette runs long
const rebase = (o: any, shift: number): any => Array.isArray(o) ? o.map((x) => rebase(x, shift)) : o && typeof o === "object" ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, TS.includes(k) && typeof v === "string" ? new Date(Date.parse(v) + shift).toISOString() : rebase(v, shift)])) : o;

runMigrations(); applyAllIntegrationSettings(); seedAdmin(); ensureDefaultHousehold();
const snap: any = getSnapshot();
const tick = () => {
  const shift = Date.now() - SYNTH.NOW;
  Object.assign(snap, rebase({ hosts: remap(SYNTH.hosts), services: remap(SYNTH.services), containers: SYNTH.containers }, shift), { generatedAt: new Date().toISOString() });
  return snap;
};
tick();
// synthetic events through the real event store (alerts are the active ones), dated as in the fixture
setAlertListener(() => {});
for (const e of remap(SYNTH.events) as any[]) {
  if (e.active) raiseAlert(e.source, e.severity === "critical" ? "critical" : "warning", e.message);
  else eventsRepo.record({ category: e.category, severity: e.severity, source: e.source, message: e.message, metadata: null } as any);
  db.prepare("UPDATE events SET created_at = ? WHERE message = ?").run(new Date(Date.now() - (SYNTH.NOW - Date.parse(e.created_at))).toISOString().replace("T", " ").slice(0, 19), e.message);
}
const app = createApp(); const server = http.createServer(app); const bc = createSnapshotBroadcaster(server);
setInterval(() => bc.broadcast(tick()), 10_000);
server.on("listening", () => setTimeout(() => bc.broadcast(tick()), 500));
server.listen(env.port, () => console.log(`[recette] synthetic Squale backend on :${env.port}`));
