# B3-05 — Audit du module Homelab

Audit du code existant (état au commit `24077c3`), établi **à la lecture du code**, sans infrastructure réelle.
Rien ci-dessous n'est « qualifié sur infrastructure réelle » : les colonnes « ce que le connecteur fournit » décrivent ce que le code interroge, pas ce qu'une instance répond.

## 1. Sources, fraîcheur, permissions

| Information | Source réelle | Disponibilité | Fréquence | Horodatage | Permission | Valeur fixe / simulée |
|---|---|---|---|---|---|---|
| Machines (état, CPU, RAM, uptime) | Proxmox API (hôte `proxmox`), TrueNAS API (`truenas`), Home Assistant (`standalone`) ; repli Prometheus `up{instance}` | Si l'intégration est configurée, sinon Prometheus, sinon `unknown/not_configured` | Boucle 10 s (`startMonitoringLoop`) | `collectedAt` par ressource ; Prometheus : `freshness: unverified` (pas d'horodatage d'échantillon) | Filtré par `computeScope` (grants hôte → services → conteneurs) | **Oui** : liste d'hôtes `rpi` / `m83` / `m710q` et leurs IP dans `config/registry.ts` |
| Température | Prometheus `node_hwmon_temp_celsius` (1er échantillon) | Seulement si node_exporter expose hwmon | 10 s | aucun | idem | Une seule sonde renvoyée (`result[0]`) : ambigu si plusieurs capteurs |
| Services (état) | Conteneur Docker associé par nom (`containerNames`, correspondance *contient*) ; Home Assistant et TrueNAS : simple « configuré » | Docker via agent signé ; sinon `unknown` | 10 s | `collectedAt` | idem | **Oui** : 15 services et leurs noms de conteneurs dans le registre |
| Conteneurs | Agent Docker (HMAC, jeu d'opérations fermé) | Si `DOCKER_AGENT_URL`+clé | 10 s | `createdAt` seulement ; dernier bon snapshot gardé | idem | Non |
| Logs conteneur | Agent Docker `getContainerLogs(tail)` | idem | À la demande | — | opérateur+ | Non |
| Actions conteneur | `engines/actions.ts` → agent (start/stop/restart/pause) | idem | À la demande | audit | `minRole` + niveau 1-2 ; niveau 3 jamais câblé | Non |
| Invités Proxmox (VM/LXC) | `listGuests()` : `/nodes/<PROXMOX_NODE>/qemu` + `/lxc` | Un **seul nœud** (`PROXMOX_NODE`, défaut `m83`) | À la demande + découverte | aucun | full-tech | **Oui** : défaut `m83` |
| Tâches Proxmox | `recentTasks(20)` | idem | À la demande | oui (Proxmox) | full-tech | Non |
| Historique / graphiques | `/api/metrics/range` : PromQL libre, 1 min → 30 j, pas 5 s → 1 h | Prometheus seulement | À la demande | séries Prometheus | **full-tech** (tout compte restreint = 403) | Non |
| Alertes | Table `events` (`raiseAlert`), rollup hôte/Docker | Toujours | 10 s | `created_at`, `resolved_at` | Full-tech ; restreint : **permission `alerts_view`** (texte neutre reconstruit) | Non |
| Uptime Kuma | `/metrics` Prometheus-format, **une seule instance**, clé API | Si configuré | À la demande | aucun | full-tech | Non |
| AdGuard, NPM, WireGuard, Frigate, Zigbee2MQTT | Une instance chacun | Si configuré | À la demande | variable | full-tech | Non |
| Mises à jour d'images | Docker Hub (digests) | Si activé | `UPDATE_CHECK_INTERVAL_MINUTES` (60) | oui | full-tech | Non |
| Anomalies | `anomalies` engine (30 min) | Activé par défaut | 30 min | oui | full-tech | Seuils codés dans le moteur — à lister en B3-05b |
| Topologie | `infra_nodes` / `infra_edges` (021-022) + découverte conteneurs/invités | Toujours | À chaque tick (conteneurs) | `first_seen_at`, `last_seen_at` | Filtré par grants ; écriture admin | **Amorçage depuis le registre** |

## 2. Dépendances à une infrastructure fictive ou figée

1. **`config/registry.ts`** : trois machines (`rpi`, `m83`, `m710q`, avec leurs IP) et 15 services câblés. `ensureSeeded()` réinjecte ce registre dans toute base vide : une installation neuve **affiche une infrastructure qui n'existe pas**.
2. **`config/env.ts`** : `PROMETHEUS_INSTANCE_RPI|M83|M710Q` (clés figées), `PROXMOX_NODE` défaut `m83`.
3. **`promInstanceFor`** : instance Prometheus déduite de `<ip>:9100`, valide seulement si l'IP du registre est juste.
4. **`activeServiceDefs`** : le lien service → conteneur repose sur des noms codés ; un conteneur renommé devient « introuvable ».
5. **`buildHostStatus`** : le type de machine (`proxmox`/`truenas`/`standalone`) pilote la source de vérité ; il n'y a pas de notion de VM, LXC, hôte Docker ni de stockage comme nœud d'état.
6. **`dockerHostId()`** : un seul hôte Docker, repli sur `m83`.

Aucune de ces valeurs ne doit rester comme comportement par défaut. Décision B3-05a : le registre devient un **jeu de migration** (utilisé uniquement si des droits ou des tableaux de bord référencent déjà ces identifiants) ; une installation neuve démarre vide et vit de la découverte validée.

## 3. Limites structurelles

- Un seul Proxmox / nœud, un seul Docker, un seul Uptime Kuma, un seul Prometheus.
- Pas de stockage (ZFS, LVM, disques), de sauvegardes vzdump, de snapshots, de verrous ni de journal de tâches exploités dans l'UI.
- Aucune notion d'incident parent (le rollup hôte/Docker existe côté alertes, pas comme modèle).
- Données Prometheus sans horodatage d'échantillon : la fraîcheur est « non vérifiable », jamais présentée comme « à jour ».
- Pas d'interface de topologie (`engines/infra.ts` et `routes/infra.ts` existent ; page `Infrastructure.tsx` = liste).
- Les pages Stockage / Réseau / Surveillance appellent chacune leur intégration : pas de mutualisation des requêtes entre widgets au-delà du snapshot partagé.

## 4. Ce qui est réutilisé tel quel

Snapshot partagé 10 s + WebSocket ; `deriveState` (états présentés, jamais « OK » sans donnée fraîche) ; `authz` (grants en cascade) ; `infra_*` (identifiants stables, validation humaine, maintenance, arrêt volontaire) ; proxy Prometheus `/metrics/range` ; agent Docker signé (aucun accès direct au socket depuis Squale).

## 5. Plan qui en découle

- **B3-05a** : modèle de nœuds étendu (hyperviseur, VM, LXC, hôte Docker, stack, stockage, équipement réseau), relations d'hébergement, doublons inter-sources fusionnables, registre en migration seule, graphe interactif + vue hiérarchique mobile, fiche par ressource.
- **B3-05b** : fiches détaillées, historiques Prometheus 1 h → 30 j mutualisés côté serveur, fraîcheur réelle, nouveaux widgets.
