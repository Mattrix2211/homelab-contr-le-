# Inventaire de non-régression Homelab — L1-A

Baseline a1a9ae8 ; routes préservées lors de l’extraction createApp. Cet inventaire ne prétend pas que chaque route est testée. Les tests automatisés portent sur auth/CSRF, hôtes simulés, préférences, actions conteneur simulées, erreurs et SQLite. Les autres connecteurs restent à qualifier.

| Méthode | Route | Source |
|---|---|---|
| GET | `/api/health` | `backend/src/app.ts` |
| POST | `/api/auth/login` | `backend/src/routes/auth.ts` |
| POST | `/api/auth/logout` | `backend/src/routes/auth.ts` |
| GET | `/api/auth/me` | `backend/src/routes/auth.ts` |
| GET | `/api/hosts` | `backend/src/routes/hosts.ts` |
| GET | `/api/hosts/:id` | `backend/src/routes/hosts.ts` |
| GET | `/api/services` | `backend/src/routes/services.ts` |
| GET | `/api/services/:id` | `backend/src/routes/services.ts` |
| GET | `/api/containers` | `backend/src/routes/containers.ts` |
| GET | `/api/containers/:id/logs` | `backend/src/routes/containers.ts` |
| POST | `/api/containers/:id/actions` | `backend/src/routes/containers.ts` |
| GET | `/api/proxmox/status` | `backend/src/routes/proxmox.ts` |
| GET | `/api/proxmox/guests` | `backend/src/routes/proxmox.ts` |
| GET | `/api/proxmox/tasks` | `backend/src/routes/proxmox.ts` |
| POST | `/api/proxmox/guests/:vmid/actions` | `backend/src/routes/proxmox.ts` |
| GET | `/api/metrics/available` | `backend/src/routes/metrics.ts` |
| GET | `/api/metrics/range` | `backend/src/routes/metrics.ts` |
| GET | `/api/events` | `backend/src/routes/events.ts` |
| GET | `/api/events/alerts` | `backend/src/routes/events.ts` |
| GET | `/api/events/audit` | `backend/src/routes/events.ts` |
| GET | `/api/quick-actions` | `backend/src/routes/quickActions.ts` |
| POST | `/api/quick-actions` | `backend/src/routes/quickActions.ts` |
| DELETE | `/api/quick-actions/:id` | `backend/src/routes/quickActions.ts` |
| POST | `/api/quick-actions/:id/run` | `backend/src/routes/quickActions.ts` |
| GET | `/api/config/integrations` | `backend/src/routes/config.ts` |
| GET | `/api/config/users` | `backend/src/routes/config.ts` |
| POST | `/api/config/users` | `backend/src/routes/config.ts` |
| PATCH | `/api/config/users/:id/role` | `backend/src/routes/config.ts` |
| DELETE | `/api/config/users/:id` | `backend/src/routes/config.ts` |
| GET | `/api/search` | `backend/src/routes/search.ts` |
| GET | `/api/links` | `backend/src/routes/links.ts` |
| GET | `/api/home-assistant/status` | `backend/src/routes/homeassistant.ts` |
| GET | `/api/home-assistant/entities-summary` | `backend/src/routes/homeassistant.ts` |
| GET | `/api/home-assistant/zigbee-devices` | `backend/src/routes/homeassistant.ts` |
| POST | `/api/home-assistant/restart` | `backend/src/routes/homeassistant.ts` |
| GET | `/api/truenas/available` | `backend/src/routes/truenas.ts` |
| GET | `/api/truenas/pools` | `backend/src/routes/truenas.ts` |
| GET | `/api/truenas/datasets` | `backend/src/routes/truenas.ts` |
| GET | `/api/truenas/disks` | `backend/src/routes/truenas.ts` |
| GET | `/api/truenas/snapshots` | `backend/src/routes/truenas.ts` |
| POST | `/api/truenas/snapshots` | `backend/src/routes/truenas.ts` |
| POST | `/api/truenas/disks/:name/smart-test` | `backend/src/routes/truenas.ts` |
| POST | `/api/truenas/pools/:id/scrub` | `backend/src/routes/truenas.ts` |
| GET | `/api/backups` | `backend/src/routes/backups.ts` |
| POST | `/api/backups` | `backend/src/routes/backups.ts` |
| DELETE | `/api/backups/:id` | `backend/src/routes/backups.ts` |
| POST | `/api/backups/:id/run` | `backend/src/routes/backups.ts` |
| GET | `/api/network/adguard/stats` | `backend/src/routes/network.ts` |
| POST | `/api/network/adguard/protection` | `backend/src/routes/network.ts` |
| GET | `/api/network/npm/proxies` | `backend/src/routes/network.ts` |
| GET | `/api/network/npm/certificates` | `backend/src/routes/network.ts` |
| GET | `/api/network/wireguard/peers` | `backend/src/routes/network.ts` |
| GET | `/api/frigate/status` | `backend/src/routes/frigate.ts` |
| GET | `/api/updates` | `backend/src/routes/updates.ts` |
| GET | `/api/automation-rules` | `backend/src/routes/automation.ts` |
| POST | `/api/automation-rules` | `backend/src/routes/automation.ts` |
| POST | `/api/automation-rules/:id/enabled` | `backend/src/routes/automation.ts` |
| DELETE | `/api/automation-rules/:id` | `backend/src/routes/automation.ts` |
| GET | `/api/notification-channels` | `backend/src/routes/notifications.ts` |
| POST | `/api/notification-channels` | `backend/src/routes/notifications.ts` |
| POST | `/api/notification-channels/:id/test` | `backend/src/routes/notifications.ts` |
| DELETE | `/api/notification-channels/:id` | `backend/src/routes/notifications.ts` |
| GET | `/api/preferences/cockpit-layout` | `backend/src/routes/preferences.ts` |
| POST | `/api/preferences/cockpit-layout` | `backend/src/routes/preferences.ts` |
| GET | `/api/preferences/display` | `backend/src/routes/preferences.ts` |
| POST | `/api/preferences/display` | `backend/src/routes/preferences.ts` |
| GET | `/api/preferences/notifications-last-seen` | `backend/src/routes/preferences.ts` |
| POST | `/api/preferences/notifications-seen` | `backend/src/routes/preferences.ts` |
| GET | `/api/uptime-kuma/monitors` | `backend/src/routes/uptimeKuma.ts` |
| GET | `/api/anomalies` | `backend/src/routes/anomalies.ts` |

## Parcours à préserver

| Route UI | Page | Couverture L1-A |
|---|---|---|
| `/login` | Login | Playwright simulé |
| `/` | Cockpit | Inventorié ; pas de parcours navigateur complet |
| `/infrastructure` | Infrastructure | Inventorié ; pas de parcours navigateur complet |
| `/services` | Services | Inventorié ; pas de parcours navigateur complet |
| `/storage` | Storage | Inventorié ; pas de parcours navigateur complet |
| `/network` | Network | Inventorié ; pas de parcours navigateur complet |
| `/home-assistant` | HomeAssistant | Inventorié ; pas de parcours navigateur complet |
| `/monitoring` | Monitoring | Inventorié ; pas de parcours navigateur complet |
| `/events` | Events | Inventorié ; pas de parcours navigateur complet |
| `/administration` | Administration | Inventorié ; pas de parcours navigateur complet |
| `/parametres` | Settings | Playwright simulé |
| `*` | Navigate | Inventorié ; pas de parcours navigateur complet |

Fonctions transversales : recherche/CommandPalette, notifications, métriques/Prometheus et anomalies, logs/actions Docker, Proxmox, HA, TrueNAS, réseau AdGuard/NPM/WireGuard/Zigbee2MQTT, Frigate, Uptime Kuma, mises à jour, sauvegardes externes, règles, audit et liens natifs. Aucun retrait dans L1-A. Préférences, API et algorithmes existants conservés. Les connexions réelles ne sont pas activées en test.
