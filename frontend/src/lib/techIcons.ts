// Technology logos (simple-icons, CC0) and equipment icons (Material Design Icons, Apache-2.0). Icons are imported one by one so the bundler keeps only these.
import { siDocker, siProxmox, siTruenas, siHomeassistant, siPortainer, siAdguard, siGrafana, siPrometheus, siFrigate, siNginxproxymanager, siNginx, siWireguard, siZigbee2mqtt,
  siUptimekuma, siRaspberrypi, siMqtt, siPlex, siJellyfin, siNextcloud, siVaultwarden, siMariadb, siPostgresql, siRedis, siLinux, siDebian, siUbuntu, siEsphome, siTailscale,
  siCloudflare, siPihole, siSyncthing, siGitea, siPaperlessngx, siImmich } from "simple-icons";
import { mdiServer, mdiServerNetwork, mdiNas, mdiRouterWireless, mdiSwapHorizontalBold, mdiDocker, mdiLayersTriple, mdiCube, mdiMonitor, mdiHarddisk, mdiApplicationOutline, mdiLan, mdiDesktopTower, mdiVirtualReality } from "@mdi/js";
import type { InfraNode } from "../api/types";

export type TechIcon = { path: string; brand: boolean; label: string };
const b = (i: { path: string; title: string }): TechIcon => ({ path: i.path, brand: true, label: i.title });
// keyword (lower-case, found in name / image / address / role) → logo. Order matters: the most specific first.
const BRANDS: [string[], TechIcon][] = [
  [["nginx proxy manager", "nginxproxymanager", "npm"], b(siNginxproxymanager)], [["adguard"], b(siAdguard)], [["pihole", "pi-hole"], b(siPihole)], [["home assistant", "homeassistant", "hass"], b(siHomeassistant)],
  [["uptime kuma", "uptime-kuma", "kuma"], b(siUptimekuma)], [["zigbee2mqtt", "zigbee"], b(siZigbee2mqtt)], [["mqtt", "mosquitto"], b(siMqtt)], [["esphome"], b(siEsphome)],
  [["portainer"], b(siPortainer)], [["grafana"], b(siGrafana)], [["prometheus"], b(siPrometheus)], [["frigate"], b(siFrigate)], [["wireguard", "wg-easy"], b(siWireguard)],
  [["tailscale"], b(siTailscale)], [["cloudflare"], b(siCloudflare)], [["plex"], b(siPlex)], [["jellyfin"], b(siJellyfin)], [["nextcloud"], b(siNextcloud)], [["vaultwarden"], b(siVaultwarden)],
  [["mariadb"], b(siMariadb)], [["postgres"], b(siPostgresql)], [["redis"], b(siRedis)], [["syncthing"], b(siSyncthing)], [["gitea"], b(siGitea)], [["paperless"], b(siPaperlessngx)], [["immich"], b(siImmich)],
  [["proxmox", "pve"], b(siProxmox)], [["truenas", "freenas"], b(siTruenas)], [["raspberry"], b(siRaspberrypi)], [["nginx"], b(siNginx)],
  [["debian"], b(siDebian)], [["ubuntu"], b(siUbuntu)],
];
const EQUIP: Record<string, TechIcon> = {
  proxmox: { path: mdiServerNetwork, brand: false, label: "Hyperviseur" }, truenas: { path: mdiNas, brand: false, label: "NAS" }, nas: { path: mdiNas, brand: false, label: "NAS" },
  standalone: { path: mdiDesktopTower, brand: false, label: "Machine" }, host: { path: mdiServer, brand: false, label: "Machine" }, vm: { path: mdiMonitor, brand: false, label: "Machine virtuelle" },
  lxc: { path: mdiCube, brand: false, label: "LXC" }, "docker-host": { path: mdiDocker, brand: false, label: "Hôte Docker" }, stack: { path: mdiLayersTriple, brand: false, label: "Pile Compose" },
  container: { path: mdiCube, brand: false, label: "Conteneur" }, service: { path: mdiApplicationOutline, brand: false, label: "Service" }, storage: { path: mdiHarddisk, brand: false, label: "Stockage" },
  router: { path: mdiRouterWireless, brand: false, label: "Routeur" }, switch: { path: mdiSwapHorizontalBold, brand: false, label: "Commutateur" }, network: { path: mdiLan, brand: false, label: "Réseau" }, device: { path: mdiVirtualReality, brand: false, label: "Équipement" },
};
const DOCKER = b(siDocker), LINUX = b(siLinux);
export { DOCKER as dockerIcon, LINUX as linuxIcon };

const hay = (n: Pick<InfraNode, "name" | "role" | "address" | "meta">) => [n.name, n.role, n.address, typeof n.meta?.image === "string" ? n.meta.image : "", ...(Array.isArray(n.meta?.containerNames) ? (n.meta.containerNames as string[]) : [])].join(" ").toLowerCase().replace(/[-_./:@]+/g, " ");
const has = (text: string, key: string) => ` ${text} `.includes(` ${key.replace(/[-_]/g, " ")}`);   // a keyword must START a word: "hass" matches "hassio", not "chassis"
/** Logo of the technology when it is recognised, otherwise the generic equipment icon of its nature. Never invents a technology. */
export function techIcon(n: Pick<InfraNode, "kind" | "type" | "name" | "role" | "address" | "meta">): TechIcon {
  const text = hay(n);
  for (const [keys, icon] of BRANDS) if (keys.some((k) => has(text, k))) return icon;
  return EQUIP[n.kind] ?? EQUIP[n.type] ?? EQUIP.device;
}
/** Technology name used by the "technology" filter (logo label, or the nature when no brand is recognised). */
export const techName = (n: Parameters<typeof techIcon>[0]) => techIcon(n).label;
