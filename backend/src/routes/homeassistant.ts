import { Router } from "express";
import { callService, getEntitiesSummary, getStatus, homeAssistantAvailable, homeAssistantLastError } from "../integrations/homeassistant.js";
import { getDeviceCount, zigbee2mqttAvailable } from "../integrations/zigbee2mqtt.js";
import { runAction } from "../engines/actions.js";
import { readHaHealth, zigbeeViaHomeAssistant } from "../integrations/haInsight.js";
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

// B3-05e v2: a precise, NON-destructive diagnosis of the collection, step by step. Restarting Home Assistant is never the first answer to a collection problem.
type StepState = "ok" | "warn" | "fail" | "skip";
interface Step { id: string; label: string; state: StepState; detail: string }
homeAssistantRouter.get("/diagnostic", async (_req, res) => {
  const steps: Step[] = [];
  if (!homeAssistantAvailable()) {
    steps.push({ id: "config", label: "Configuration de l’intégration", state: "fail", detail: "Adresse ou jeton non renseignés : à compléter dans Administration › Intégrations." });
    return res.json({ available: false, steps, verdict: "not_configured", checks: ["Renseigner l’adresse et le jeton d’accès longue durée de Home Assistant dans Administration › Intégrations, puis lancer le test de connexion."] });
  }
  steps.push({ id: "config", label: "Configuration de l’intégration", state: "ok", detail: "Adresse et jeton renseignés." });
  const status = await getStatus();
  if (!status) {
    const err = homeAssistantLastError() ?? "pas de réponse";
    const auth = /401|403/.test(err);
    steps.push({ id: "api", label: "API de Home Assistant", state: "fail", detail: auth ? "Home Assistant répond mais refuse le jeton (accès non autorisé)." : "Home Assistant ne répond pas à Squale." });
    return res.json({ available: true, reachable: false, steps, verdict: auth ? "unauthorized" : "unreachable", checks: auth
      ? ["Vérifier que le jeton d’accès longue durée n’a pas été révoqué (profil Home Assistant › Sécurité).", "Recréer un jeton si besoin et le saisir dans Administration › Intégrations."]
      : ["Vérifier que l’adresse de Home Assistant est joignable depuis le serveur de Squale (même réseau, port 8123 ouvert).", "Ouvrir Home Assistant dans le navigateur pour confirmer qu’il est démarré.", "Consulter le journal de Home Assistant avant de songer à un redémarrage."] });
  }
  steps.push({ id: "api", label: "API de Home Assistant", state: "ok", detail: `Répond, version ${status.version}.` });
  let health = null as Awaited<ReturnType<typeof readHaHealth>>;
  try { health = await readHaHealth(); } catch { /* reported below */ }
  if (!health) steps.push({ id: "entities", label: "Lecture des entités", state: "fail", detail: "L’API répond mais la liste des entités n’a pas pu être lue." });
  else {
    const c = { unavailable: 0, unknown: 0, orphan: 0 }; for (const e of health.rows) c[kindOf(e)]++;
    const bad = health.rows.length;
    steps.push({ id: "entities", label: "Lecture des entités", state: "ok", detail: `${health.total} entités lues, ${bad} sans réponse (${c.unavailable} indisponibles, ${c.unknown} inconnues, ${c.orphan} orphelines probables).` });
    steps.push({ id: "enrichment", label: "Zones, appareils et intégrations", state: health.enrichment === "complete" ? "ok" : "warn", detail: health.enrichment === "complete" ? "Regroupements complets." : health.enrichment === "partial" ? "Partiel : l’API de gabarits n’a pas fourni la liste des intégrations." : "Absent : l’API de gabarits ne répond pas, regroupement impossible." });
  }
  let zig = null as Awaited<ReturnType<typeof zigbeeViaHomeAssistant>>;
  try { zig = await zigbeeViaHomeAssistant(); } catch { /* skip */ }
  steps.push(zig && zig.bridge !== "unknown" ? { id: "zigbee", label: "Pont Zigbee2MQTT (via MQTT)", state: zig.bridge === "online" ? "ok" : "warn", detail: `Pont ${zig.bridge === "online" ? "en ligne" : "hors ligne"}${zig.devices !== null ? `, ${zig.devices} appareils` : ""}.` } : { id: "zigbee", label: "Pont Zigbee2MQTT (via MQTT)", state: "skip", detail: "Aucune entité de pont trouvée : l’intégration MQTT n’expose pas Zigbee2MQTT." });
  const checks: string[] = [];
  if (health && health.rows.length > 0) checks.push("Ouvrir « Entités sans réponse » ci-dessous : une entité indisponible n’est pas forcément un appareil en panne (batterie, radio, intégration désactivée, entité restaurée).");
  if (health && health.enrichment !== "complete") checks.push("Vérifier que l’API de gabarits est accessible avec ce jeton (Outils de développement › Modèle dans Home Assistant).");
  if (zig && zig.bridge === "offline") checks.push("Vérifier le service Zigbee2MQTT et le courtier MQTT avant tout redémarrage de Home Assistant.");
  res.json({ available: true, reachable: true, version: status.version, steps, verdict: steps.some((s) => s.state === "fail") ? "partial" : "ok", checks });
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
