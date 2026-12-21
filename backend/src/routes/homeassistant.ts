import { Router } from "express";
import { callService, getEntitiesSummary, getStatus, homeAssistantAvailable } from "../integrations/homeassistant.js";
import { getDeviceCount, zigbee2mqttAvailable } from "../integrations/zigbee2mqtt.js";
import { runAction } from "../engines/actions.js";
import { readHaHealth } from "../integrations/haInsight.js";
import { KIND_LABEL, causes, domainOf, groupBy, kindOf } from "../engines/haEntities.js";

export const homeAssistantRouter = Router();

homeAssistantRouter.get("/status", async (_req, res) => {
  if (!homeAssistantAvailable()) return res.json({ available: false });
  const status = await getStatus();
  res.json({ available: true, status });
});

homeAssistantRouter.get("/entities-summary", async (_req, res) => {
  if (!homeAssistantAvailable()) return res.json({ available: false, summary: null });
  res.json({ available: true, summary: await getEntitiesSummary() });
});

// B3-05e lot 7: breakdown of the entities that are not answering, by integration, device, domain and zone (area), with the likely causes and their certainty.
homeAssistantRouter.get("/entities-health", async (_req, res) => {
  if (!homeAssistantAvailable()) return res.json({ available: false });
  let raw; try { raw = await readHaHealth(); } catch { return res.json({ available: true, readable: false, error: "Home Assistant ne répond pas : l’état des entités est inconnu" }); }
  if (!raw) return res.json({ available: false });
  const { rows, integrationOf, integrationTotals } = raw; const counts = { unavailable: 0, unknown: 0, orphan: 0 }; for (const e of rows) counts[kindOf(e)]++;
  const domainTotal = new Map<string, number>(); // only the problem rows are known per domain from this read: the share is not guessed
  res.json({
    available: true, readable: true, enrichment: raw.enrichment, totalEntities: raw.total, problemEntities: rows.length, counts, kindLabels: KIND_LABEL,
    notObservable: { disabled: "Les entités désactivées n’ont pas d’état : invisibles par l’API REST", unused: "L’usage (automatisations, tableaux de bord) n’est pas exposé par l’API REST" },
    byIntegration: integrationOf ? groupBy(rows, (e) => integrationOf.get(e.entityId) ?? "", (k) => (k === "—" ? "Intégration non identifiée" : k), integrationTotals ?? undefined) : null,
    byDevice: groupBy(rows.filter((e) => e.deviceId), (e) => e.deviceId, (k) => rows.find((e) => e.deviceId === k)?.device || k),
    byDomain: groupBy(rows, (e) => domainOf(e.entityId), (k) => k, domainTotal.size ? domainTotal : undefined),
    byZone: groupBy(rows, (e) => e.area, (k) => (k === "—" ? "Sans zone" : k)),
    causes: causes(rows, integrationOf ?? new Map(), integrationTotals ?? new Map()),
  });
});

homeAssistantRouter.get("/zigbee-devices", async (_req, res) => {
  if (!zigbee2mqttAvailable()) return res.json({ available: false, count: null });
  res.json({ available: true, count: await getDeviceCount() });
});

homeAssistantRouter.post("/restart", async (req, res) => {
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });
  try {
    await runAction(
      { userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, userRole: req.auth.user.role },
      "homeassistant.restart",
      "home-assistant",
      undefined,
      () => callService("homeassistant", "restart")
    );
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err.status ?? 502).json({ error: err.message ?? "action_failed" });
  }
});
