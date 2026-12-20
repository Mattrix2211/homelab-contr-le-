import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";

import { env } from "./config/env.js";
import { loadAuth, requireAuth } from "./middleware/auth.js";
import { requireFullTech } from "./engines/authz.js";
import { infraRouter } from "./routes/infra.js";
import { diagnosticsRouter } from "./routes/diagnostics.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

import { VERSION } from "./version.js";
import { authRouter } from "./routes/auth.js";
import { hostsRouter } from "./routes/hosts.js";
import { servicesRouter } from "./routes/services.js";
import { containersRouter } from "./routes/containers.js";
import { proxmoxRouter } from "./routes/proxmox.js";
import { metricsRouter } from "./routes/metrics.js";
import { eventsRouter } from "./routes/events.js";
import { quickActionsRouter } from "./routes/quickActions.js";
import { configRouter } from "./routes/config.js";
import { searchRouter } from "./routes/search.js";
import { linksRouter } from "./routes/links.js";
import { homeAssistantRouter } from "./routes/homeassistant.js";
import { truenasRouter } from "./routes/truenas.js";
import { backupsRouter } from "./routes/backups.js";
import { networkRouter } from "./routes/network.js";
import { frigateRouter } from "./routes/frigate.js";
import { updatesRouter } from "./routes/updates.js";
import { automationRouter } from "./routes/automation.js";
import { notificationsRouter } from "./routes/notifications.js";
import { preferencesRouter } from "./routes/preferences.js";
import { uptimeKumaRouter } from "./routes/uptimeKuma.js";
import { incidentsRouter } from "./routes/incidents.js";
import { administrationRouter } from "./routes/administration.js";
import { anomaliesRouter } from "./routes/anomalies.js";
import { capacityRouter } from "./routes/capacity.js";
import { householdsRouter } from "./routes/households.js";
import { setupRouter } from "./routes/setup.js";
import { financeRouter } from "./routes/finance.js";
import { systemBackupsRouter } from "./routes/systemBackups.js";
import { foodRouter } from "./routes/food.js";
import { homeRouter } from "./routes/home.js";
import { organizationRouter } from "./routes/organization.js";
import { calendarRouter, meRouter } from "./routes/calendar.js";
import "./engines/registrations.js";
import { foodBatchRouter } from "./routes/foodBatch.js";
import { flowsRouter } from "./routes/flows.js";
import { assetsRouter } from "./routes/assets.js";
import { integrationsRouter } from "./routes/integrations.js";
import { dashboardsRouter } from "./routes/dashboards.js";

export function createApp() {
const app = express();
// Behind the frontend nginx (one hop): trust its X-Forwarded-For so rate
// limiting keys on the real client IP instead of the proxy container.
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(cors({ origin: env.corsOrigin, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(loadAuth);

const apiLimiter = rateLimit({ windowMs: 60_000, limit: env.apiRateLimitPerMin, standardHeaders: true, legacyHeaders: false });
app.use("/api", apiLimiter);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "squale-backend", version: VERSION, time: new Date().toISOString() });
});

app.use("/api/auth", authRouter);

// Everything below requires an authenticated session.
app.use("/api/hosts", requireAuth, hostsRouter);
app.use("/api/services", requireAuth, servicesRouter);
app.use("/api/containers", requireAuth, containersRouter);
app.use("/api/proxmox", requireAuth, requireFullTech, proxmoxRouter);
app.use("/api/diagnostics", requireAuth, diagnosticsRouter);
app.use("/api/infra", requireAuth, infraRouter); // reads are filtered per user; writes are admin-only
app.use("/api/metrics", requireAuth, requireFullTech, metricsRouter);
app.use("/api/events", requireAuth, eventsRouter);
app.use("/api/quick-actions", requireAuth, quickActionsRouter);
app.use("/api/config", requireAuth, configRouter);
app.use("/api/search", requireAuth, searchRouter);
app.use("/api/links", requireAuth, requireFullTech, linksRouter);
app.use("/api/home-assistant", requireAuth, requireFullTech, homeAssistantRouter);
app.use("/api/truenas", requireAuth, requireFullTech, truenasRouter);
app.use("/api/backups", requireAuth, requireFullTech, backupsRouter);
app.use("/api/network", requireAuth, requireFullTech, networkRouter);
app.use("/api/frigate", requireAuth, requireFullTech, frigateRouter);
app.use("/api/updates", requireAuth, requireFullTech, updatesRouter);
app.use("/api/automation-rules", requireAuth, requireFullTech, automationRouter);
app.use("/api/notification-channels", requireAuth, requireFullTech, notificationsRouter);
app.use("/api/preferences", requireAuth, preferencesRouter);
app.use("/api/dashboards", requireAuth, dashboardsRouter);
app.use("/api/uptime-kuma", requireAuth, requireFullTech, uptimeKumaRouter);
app.use("/api/incidents", requireAuth, incidentsRouter);
app.use("/api/administration", requireAuth, administrationRouter);
app.use("/api/integrations", requireAuth, requireFullTech, integrationsRouter);
app.use("/api/households", requireAuth, householdsRouter);
app.use("/api/setup", requireAuth, setupRouter);
app.use("/api/finance", requireAuth, financeRouter);
app.use("/api/system-backups", requireAuth, requireFullTech, systemBackupsRouter);
app.use("/api/food", requireAuth, foodRouter);
app.use("/api/food", requireAuth, foodBatchRouter);
app.use("/api/org", requireAuth, organizationRouter);
app.use("/api/org", requireAuth, calendarRouter);
app.use("/api/me", requireAuth, meRouter);
app.use("/api/flows", requireAuth, flowsRouter);
app.use("/api/assets", requireAuth, assetsRouter);
app.use("/api/home", requireAuth, homeRouter);
app.use("/api/anomalies", requireAuth, requireFullTech, anomaliesRouter);
app.use("/api/capacity", requireAuth, requireFullTech, capacityRouter);

app.use("/api", notFoundHandler);
app.use(errorHandler);


return app;
}
