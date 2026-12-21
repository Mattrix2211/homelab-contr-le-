// Catalogue of integrations configurable from the UI. Each field maps to a
// property of `env.<integration>` which the adapters already read at call
// time; DB values (decrypted) are applied over the environment defaults.
// "Installation" settings (port, JWT secret, DB path, Docker socket) stay in
// the environment; everything an operator tunes day to day lives here.

import { env } from "../config/env.js";
import { getStatus as getHaStatus, homeAssistantLastError } from "./homeassistant.js";
import { getNodeStatus, proxmoxLastError } from "./proxmox.js";
import { listPools, truenasLastError } from "./truenas.js";
import { prometheusLastError, promMetrics } from "./prometheus.js";
import { getStats as getAdguardStats, adguardLastError } from "./adguard.js";
import { listProxies, npmLastError } from "./npm.js";
import { listPeers, wireguardLastError } from "./wireguard.js";
import { getStatus as getFrigateStatus, frigateLastError } from "./frigate.js";
import { getDeviceCount, zigbee2mqttLastError } from "./zigbee2mqtt.js";
import { listContainers, dockerLastError } from "./docker.js";
import { grocy, grocyLastError } from "./grocy.js";
import { mealie, mealieLastError } from "./mealie.js";
import { readAllKuma } from "./uptimeKuma.js";
import { zigbeeViaHomeAssistant } from "./haInsight.js";

export type FieldKind = "url" | "text" | "secret" | "bool" | "select";
export interface FieldDef {
  key: string; // property under env.<integration>
  label: string;
  kind: FieldKind;
  required?: boolean;
  help?: string;
  options?: { value: string; label: string }[];
}
export interface TestResult {
  ok: boolean;
  message: string;
}
export interface IntegrationDef {
  id: keyof typeof env & string;
  label: string;
  description: string;
  fields: FieldDef[];
  test: () => Promise<TestResult>;
}

// A connector "never throws": failure is signalled by null/[] plus a
// *LastError(). Both are inspected, so a reachable-but-empty answer and a
// dead endpoint are distinguished.
function verdict(value: unknown, lastError: string | null, okMessage: string): TestResult {
  if (lastError) return { ok: false, message: lastError };
  if (value === null || value === undefined) return { ok: false, message: "Aucune réponse exploitable" };
  return { ok: true, message: okMessage };
}

// Tests the instance that THIS catalog entry configures (n = 1 for the main one), not "the first configured instance".
const kumaTest = (n: number) => async (): Promise<TestResult> => {
  const id = n === 1 ? "default" : `kuma${n}`; const r = (await readAllKuma()).find((x) => x.instance.id === id);
  if (!r) return { ok: false, message: "Instance non configurée : adresse et clé API requises, et l’intégration doit être activée" };
  return r.available ? { ok: true, message: `${r.monitors?.length ?? 0} sonde(s) · point de vue ${r.instance.vantage === "independent" ? "indépendant" : "interne"}` } : { ok: false, message: r.error ?? "Instance injoignable" };
};

const url = (label = "Adresse (URL)"): FieldDef => ({ key: "baseUrl", label, kind: "url", required: true, help: "Ex. http://192.168.1.10:8123" });

export const INTEGRATIONS: IntegrationDef[] = [
  {
    id: "grocy", label: "Grocy (stocks et courses)", description: "Moteur des stocks et de la liste de courses du module Alimentation.",
    fields: [url(), { key: "apiKey", label: "Clé API Grocy", kind: "secret", required: true, help: "Grocy > Paramètres > Gérer les clés API" }],
    test: async () => { try { const v: any = await grocy("GET", "/api/system/info"); return { ok: true, message: `Grocy ${v?.grocy_version?.Version ?? ""} joignable` }; } catch { return { ok: false, message: grocyLastError() ?? "Injoignable" }; } },
  },
  {
    id: "mealie", label: "Mealie (recettes et planning)", description: "Moteur des recettes et du planning des repas.",
    fields: [url(), { key: "apiKey", label: "Jeton API Mealie", kind: "secret", required: true, help: "Mealie > Profil > Jetons API" }],
    test: async () => { try { const v: any = await mealie("GET", "/api/app/about"); return { ok: true, message: `Mealie ${v?.version ?? ""} joignable` }; } catch { return { ok: false, message: mealieLastError() ?? "Injoignable" }; } },
  },
  {
    id: "docker", label: "Docker (agent isolé)", description: "Conteneurs : lecture, journaux et actions limitées, via l'agent Docker isolé (le serveur n'a pas accès au socket).",
    fields: [{ key: "agentUrl", label: "Adresse de l'agent", kind: "url", required: true, help: "Ex. http://docker-agent:4100" },
      { key: "agentKey", label: "Clé partagée de l'agent", kind: "secret", required: true, help: "Même valeur que AGENT_KEY côté agent (32 caractères minimum)" }],
    test: async () => { const c = await listContainers(); const e = dockerLastError(); return e ? { ok: false, message: e } : { ok: true, message: `${c.length} conteneur(s) vu(s) par l'agent` }; },
  },
  {
    id: "proxmox", label: "Proxmox VE", description: "État de l'hôte, VM et conteneurs LXC.",
    fields: [url(), { key: "tokenId", label: "Identifiant du jeton API", kind: "text", required: true, help: "user@realm!nom" },
      { key: "tokenSecret", label: "Secret du jeton", kind: "secret", required: true },
      { key: "node", label: "Nom du nœud", kind: "text" },
      { key: "insecureTls", label: "Accepter un certificat auto-signé", kind: "bool" }],
    test: async () => { const n = await getNodeStatus(); return verdict(n, proxmoxLastError(), "Nœud Proxmox joignable"); },
  },
  {
    id: "homeassistant", label: "Home Assistant", description: "États, services et notifications mobiles.",
    fields: [url(), { key: "token", label: "Jeton d'accès longue durée", kind: "secret", required: true }],
    test: async () => { const s = await getHaStatus(); return verdict(s, homeAssistantLastError(), "Home Assistant joignable"); },
  },
  {
    id: "truenas", label: "TrueNAS", description: "Pools, disques, snapshots.",
    fields: [url(), { key: "apiKey", label: "Clé API", kind: "secret", required: true }],
    test: async () => { const p = await listPools(); const e = truenasLastError(); return e ? { ok: false, message: e } : { ok: true, message: `${p.length} pool(s) lu(s)` }; },
  },
  {
    id: "prometheus", label: "Prometheus", description: "Métriques et détection d'anomalies.",
    fields: [url()],
    test: async () => { const v = await promMetrics.up("localhost:9090"); const e = prometheusLastError(); return e ? { ok: false, message: e } : { ok: true, message: v === null ? "Joignable (cible de test absente)" : "Joignable" }; },
  },
  {
    id: "adguard", label: "AdGuard Home", description: "Statistiques DNS et protection.",
    fields: [url(), { key: "username", label: "Utilisateur", kind: "text" }, { key: "password", label: "Mot de passe", kind: "secret" }],
    test: async () => { const s = await getAdguardStats(); return verdict(s, adguardLastError(), "AdGuard joignable"); },
  },
  {
    id: "npm", label: "Nginx Proxy Manager", description: "Hôtes proxy et certificats.",
    fields: [url(), { key: "identity", label: "E-mail", kind: "text" }, { key: "secret", label: "Mot de passe", kind: "secret" }],
    test: async () => { const p = await listProxies(); const e = npmLastError(); return e ? { ok: false, message: e } : { ok: true, message: `${p.length} hôte(s) proxy` }; },
  },
  {
    id: "wireguard", label: "WireGuard (wg-easy)", description: "Pairs VPN.",
    fields: [url(), { key: "password", label: "Mot de passe", kind: "secret" }],
    test: async () => { const p = await listPeers(); const e = wireguardLastError(); return e ? { ok: false, message: e } : { ok: true, message: `${p.length} pair(s)` }; },
  },
  {
    id: "frigate", label: "Frigate", description: "Caméras et événements.",
    fields: [url()],
    test: async () => { const s = await getFrigateStatus(); return verdict(s, frigateLastError(), "Frigate joignable"); },
  },
  {
    id: "zigbee2mqtt", label: "Zigbee2MQTT", description: "Appareils Zigbee.",
    fields: [url()],
    test: async () => {
      const n = await getDeviceCount(); if (n !== null) return verdict(n, zigbee2mqttLastError(), `${n} appareil(s)`);
      // Zigbee2MQTT exposes a WebSocket on /api, not always a REST list: the direct read is best-effort. Home Assistant's MQTT integration already knows the bridge.
      const via = await zigbeeViaHomeAssistant();
      if (via) return { ok: via.bridge !== "offline", message: `Pont ${via.bridge === "online" ? "en ligne" : via.bridge === "offline" ? "HORS LIGNE" : "d’état inconnu"} via Home Assistant (MQTT)${via.devices !== null ? ` · ${via.devices} appareil(s)` : ""} · lecture HTTP directe indisponible (${zigbee2mqttLastError() ?? "pas de réponse"})` };
      return { ok: false, message: `Lecture HTTP directe indisponible (${zigbee2mqttLastError() ?? "pas de réponse"}) et Home Assistant ne voit pas le pont Zigbee2MQTT` };
    },
  },
  {
    id: "uptimeKuma", label: "Uptime Kuma", description: "Sondes de disponibilité.",
    fields: [url(), { key: "apiKey", label: "Clé API", kind: "secret" }, { key: "label", label: "Nom affiché", kind: "text" }, { key: "vantage", label: "Point de vue", kind: "select", options: [{ value: "internal", label: "Interne (dans l’infrastructure surveillée)" }, { value: "independent", label: "Indépendant (hors de l’infrastructure surveillée)" }], help: "Une instance indépendante continue de surveiller quand Squale ou son serveur est hors service." }],
    test: kumaTest(1),
  },
  {
    id: "uptimeKuma2", label: "Uptime Kuma (2e instance)", description: "Sondes de disponibilité.",
    fields: [url(), { key: "apiKey", label: "Clé API", kind: "secret" }, { key: "label", label: "Nom affiché", kind: "text" }, { key: "vantage", label: "Point de vue", kind: "select", options: [{ value: "internal", label: "Interne (dans l’infrastructure surveillée)" }, { value: "independent", label: "Indépendant (hors de l’infrastructure surveillée)" }], help: "Une instance indépendante continue de surveiller quand Squale ou son serveur est hors service." }],
    test: kumaTest(2),
  },
  {
    id: "uptimeKuma3", label: "Uptime Kuma (3e instance)", description: "Sondes de disponibilité.",
    fields: [url(), { key: "apiKey", label: "Clé API", kind: "secret" }, { key: "label", label: "Nom affiché", kind: "text" }, { key: "vantage", label: "Point de vue", kind: "select", options: [{ value: "internal", label: "Interne (dans l’infrastructure surveillée)" }, { value: "independent", label: "Indépendant (hors de l’infrastructure surveillée)" }], help: "Une instance indépendante continue de surveiller quand Squale ou son serveur est hors service." }],
    test: kumaTest(3),
  },
  {
    id: "uptimeKuma4", label: "Uptime Kuma (4e instance)", description: "Sondes de disponibilité.",
    fields: [url(), { key: "apiKey", label: "Clé API", kind: "secret" }, { key: "label", label: "Nom affiché", kind: "text" }, { key: "vantage", label: "Point de vue", kind: "select", options: [{ value: "internal", label: "Interne (dans l’infrastructure surveillée)" }, { value: "independent", label: "Indépendant (hors de l’infrastructure surveillée)" }], help: "Une instance indépendante continue de surveiller quand Squale ou son serveur est hors service." }],
    test: kumaTest(4),
  },
];

export function findIntegration(id: string): IntegrationDef | undefined {
  return INTEGRATIONS.find((i) => i.id === id);
}
