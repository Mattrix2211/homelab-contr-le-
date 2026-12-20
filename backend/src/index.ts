import http from "node:http";
import "./bootstrap/applyRestore.js";
import { env } from "./config/env.js";
import { runMigrations } from "./db/client.js";
import { seedAdmin } from "./db/seed.js";
import { startMonitoringLoop } from "./engines/monitoring.js";
import { createSnapshotBroadcaster } from "./ws/index.js";
import { startUpdatesLoop } from "./engines/updates.js";
import { startAutomationLoop } from "./engines/automation.js";
import { startAnomalyLoop } from "./engines/anomaly.js";
import { startCapacityLoop } from "./engines/capacity.js";
import { dispatchAlert } from "./integrations/notifications.js";
import { setAlertListener } from "./engines/monitoring.js";
import { isCoveredAlertSource } from "./engines/incidents.js";
import { ensureDefaultHousehold } from "./engines/households.js";
import { afterRestoreHousekeeping, startBackupLoop } from "./engines/backupSchedule.js";
import { startReminderLoop } from "./engines/reminders.js";
import { startFlowLoop } from "./engines/flows.js";
import { startAssetFinanceReconciler } from "./engines/assetFinance.js";
import { createApp } from "./app.js";
import { applyAllIntegrationSettings } from "./integrations/settings.js";

runMigrations();
applyAllIntegrationSettings();
seedAdmin();
ensureDefaultHousehold();
afterRestoreHousekeeping();
const app = createApp();
const server = http.createServer(app);
const broadcaster = createSnapshotBroadcaster(server);

// a resource covered by an open incident does not notify on its own: the incident already did, once
setAlertListener((a) => { if (!isCoveredAlertSource(a.source)) dispatchAlert(a); });
startMonitoringLoop(10_000, (snapshot) => broadcaster.broadcast(snapshot));
startUpdatesLoop();
startAutomationLoop();
startAnomalyLoop();
startCapacityLoop();
startBackupLoop();
startAssetFinanceReconciler();
startReminderLoop();
startFlowLoop();

server.listen(env.port, () => {

  console.log(`[server] Squale backend listening on :${env.port}`);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});

// Defense in depth: an unhandled rejection anywhere (a missed .catch on
// fire-and-forget work, for instance) terminates the process by default on
// modern Node - log and keep serving everyone else instead of one bad
// promise taking down the whole cockpit. An uncaught synchronous exception
// leaves state genuinely undefined, so that one still exits (the
// docker-compose restart policy brings it back up cleanly).
process.on("unhandledRejection", (reason) => {

  console.error("[process] unhandled rejection", reason);
});
process.on("uncaughtException", (err) => {

  console.error("[process] uncaught exception", err);
  process.exit(1);
});
