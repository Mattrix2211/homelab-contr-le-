# 01 — Audit de Squale (état réel du dépôt)

Révision auditée : **`develop/master-dashboard` @ 4ff93c83479782d5aed06870f6eaf813cd3526fc** (2026-11-30), package `squale-qualification` 2.0.0-beta.3-int.1. Lecture du code, pas seulement de la documentation. Rien n'a été exécuté (pas de `npm install`/`qualify`) : les verdicts de tests ci-dessous sont **ceux annoncés par le dépôt/CI**, pas reproduits ici.
Comparaison : `main` @ e748195 (ancien MK HomeLab Control Center, 8 733 lignes TS/CSS, **aucun test, aucune CI**).

## 1. Vue d'ensemble [F]
- Monorepo à 4 paquets npm : `backend/` (Express + better-sqlite3), `frontend/` (React/Vite), `agent/` (agent Docker isolé), `finance-worker/` (Actual Budget isolé). ≈ **25 900 lignes** TS/TSX (hors node_modules). Node 22 épinglé (`>=22 <23`).
- Migrations SQLite numérotées **001→023** (additives), pas d'ORM, requêtes préparées dans `db/repo.ts` et moteurs.
- Modules métier (`config/modules.ts`) : finance, food, organization, property, vehicles, pets, home — `implemented: true` ; subscriptions — `false`. Infra/Homelab = module technique séparé.
- Intégrations (`integrations/catalog.ts`, configurables par l'UI, secrets en écriture seule) : Grocy, Mealie, Docker (via agent), Proxmox, Home Assistant, TrueNAS, Prometheus, AdGuard, NPM, WireGuard, Frigate, Zigbee2MQTT, Uptime Kuma, CalDAV.

## 2. Backend et moteurs [F]
| Élément | État réel | Réutilisable pour Life OS |
|---|---|---|
| `engines/actions.ts` | Point unique des mutations (niveaux 1-3, niveau 3 volontairement non câblé), audit + events | **Oui — l'unique voie d'action des agents** |
| `engines/households.ts` | `canAccessSpace` ; privé = propriétaire seul (ni admin technique ni responsable) ; commun = niveau par module none/read/write | **Oui — base des permissions de Carla et des agents** |
| `engines/authz.ts` | rôle × `tech_scope`/`resource_grants`, `filterSnapshot`, `requireFullTech` | Oui (périmètre Homelab de l'agent admin) |
| `engines/revocation.ts` | Événements de révocation (session/utilisateur), WS coupé | **Oui — kill-switch d'agent** |
| `secrets/vault.ts` | AES-GCM, trousseau hors DB, rotation (`addRotationKey`) | Oui (clés LLM, jetons Garmin) |
| `engines/automation.ts`, `flows.ts` | Règles avec identité de l'auteur, droits *actuels*, refus = audit + désactivation | Oui (automatisations déterministes ≠ IA) |
| `engines/userNotify.ts`, `integrations/notifications.ts` | Notifications par utilisateur | Base du service transversal « notifications » |
| `engines/calendar.ts` (CalDAV lecture), `organization.ts` | Calendrier/tâches/projets/jalons par espace | Base des services transversaux |
| `agent/` (Docker) | Seul à monter le socket ; HMAC + nonce ±30 s ; opérations typées (start/stop/restart/pause/unpause, logs) | **Modèle à reproduire** pour `agent-runner` |
| `finance-worker/` | Un process Actual par espace, IPC, sans secrets | Modèle d'isolation par espace |
| `ws/index.ts` | Snapshot **filtré par utilisateur** (`filterSnapshot`), coupure à la révocation | Oui (flux d'états d'agents) |
| `engines/systemBackup.ts`, `backupRemote/Schedule`, `cli/backup.ts`, `bootstrap/restore.ts` | Sauvegarde/restauration système implémentées | À étendre (config agents, historique de runs) |

## 3. Frontend, design system B3-02, widgets B3-03 [F]
- **B3-02** : `frontend/src/ds/` (controls, data, layout, SpaceSwitch) + `styles/tokens.css`, thème/accent/densité par tokens, `components/InfoButton.tsx`, sélecteur d'espace Personnel/Commun mémorisé. Prototypes de 6 pages et archive visuelle avant/après en CI (`recette-visuelle.yml`). Généralisation « suite » faite sur Administration, Stockage, Finances, Foyer, Budget, Alimentation. **Statut : TERMINÉ** (confirmé par le PO le 2026-12-19 ; le code lu à 4ff93c8 contenait déjà la généralisation et les décisions PO, commit 9a7b2a1).
- **B3-03** : **proposition seulement** (102 lignes). Prévus : `dashboard/registry.ts` (contrat `WidgetType` avec `requires`, `formats`, `settings` zod, `emptyPolicy`), table `dashboards` (migration `024_dashboards.sql`, **non créée**), grille 12 colonnes, mobile indépendant. Existant : `Home.tsx` (react-grid-layout 2.3), `WidgetFrame` « déjà prêt » d'après le document. Rien n'est lazy-loadé par registre.
- Lacune : aucun composant de graphique/visualisation sportive ni de chat/streaming dans `develop`.

## 4. Permissions, foyers, espaces [F]
`users.role` et `tech_scope` **ne donnent jamais** accès aux espaces métier (règle CLAUDE.md + tests `households*.test.ts`, `confidentiality.test.ts` qui cite le cas Carla). Limite documentée : l'administrateur serveur lit le fichier SQLite (`docs/v2/13-Menaces.md`). → Un agent doit être un **principal de service** avec grants explicites, jamais un « admin ».

## 5. Persistance, sauvegardes, secrets [F]
SQLite WAL (`journal_mode=WAL`, `foreign_keys=ON`). Sauvegarde système + restauration implémentées (L0-B : protocole décrit dans `docs/v2/15-Sauvegarde.md`) ; **risques résiduels déclarés** : archives non répliquées hors serveur, mot de passe de planification chiffré par le trousseau. Secrets : coffre + `.env` pour l'amorçage ; `AGENT_KEY` requis.

## 6. Tests et CI [F]
- 45 fichiers dans `tests/` (≈ **283** cas `it/test` comptés par grep, **estimation**), dont `authz`, `confidentiality`, `households*`, `routes-contract` (baseline des routes), `sqlite`, `backup*`, `finance*`, `food*`, `agent*`. E2E Playwright (a11y axe, visual, mobile-nav, design-system…).
- Workflows : `qualification.yml` (`npm run qualify` + E2E + build des images agent/backend + démarrage backend isolé sans réseau/socket), `install-qualification.yml`, `recette-visuelle.yml`.
- **Lacune [F]** : Home Assistant et CalDAV iCloud « testés contre simulateurs uniquement » ; Proxmox/TrueNAS/AdGuard/NPM réels non tous qualifiés (PROGRESS.md).

## 7. Dette, lacunes, adaptations indispensables
| # | Constat | Gravité pour Life OS | Action |
|---|---|---|---|
| L1 | Aucun modèle de **principal non humain** (users = humains avec mot de passe/session) | Bloquant | Table `agents` + `agent_grants` + jeton de service court (Agent Gateway) |
| L2 | `automation.ts` historique (Homelab) : périmètre technique complet uniquement (PROGRESS « risques résiduels ») | Moyen | Aligner sur l'identité/permissions courantes avant d'y brancher des agents |
| L3 | Pas de service **documents** ni **objectifs de vie** ; rappels `remind_days` stockés mais non diffusés | Moyen | Services transversaux (02) |
| L4 | Aucune ingestion santé/sport ; aucun client MCP | Moyen | Module Sport + adaptateur (04) |
| L5 | Purge absente des espaces privés supprimés (tâches, actifs) | Faible/moyen | Politique de rétention avant d'ajouter des données de santé |
| L6 | Données santé = catégorie sensible (RGPD art. 9) ; chiffrement au repos limité au coffre | À décider | D-10 (08) |
| L7 | Qualification « réel » manquante (HA, CalDAV) — dépendances de l'agent domotique | Moyen | Qualifier avant d'exposer à un agent |
| L8 | B3-03 non implémenté | Bloque les widgets Life OS | Respecter l'ordre PO : B3-02 → B3-03 → B3-05 → B3-04… |

**Migration SQLite → PostgreSQL : non justifiée [R].** Charge : un seul écrivain, volumes faibles (quelques milliers de lignes/an de bien-être, historiques de runs bornés), restauration simple (un fichier + clés), pas de dépendance réseau. Réouvrir seulement si : écritures concurrentes mesurées en contention (`SQLITE_BUSY` récurrent) ; besoin de recherche vectorielle/plein texte > ~10⁶ lignes non servable par FTS5 ; multi-nœud/HA exigé. PostgreSQL existe pour d'autres applications (GarminIA, `docker-compose` `postgres:16`), mais l'ajouter à Squale créerait une dépendance de sauvegarde et de disponibilité sans gain mesuré.

## 8. Dépendances B3 ↔ Life OS [R]
```mermaid
flowchart LR
  B302[B3-02 design system : terminé] --> B303[B3-03 moteur de widgets]
  B303 --> B305[B3-05 Homelab]
  B305 --> B304[B3-04 Finances]
  B303 --> SPORT[SLO Sport: widgets Sport/Coach]
  B305 --> ADMIN[Agent admin homelab]
  B304 --> FIN[Assistant financier]
  SEC[SLO sécurité agents] --> AG[Tout agent]
```
Le programme Life OS **n'interrompt pas** B3 : SLO-01 (fondations sécurité, sans UI) et le module Sport (sans IA) sont indépendants de B3-04/05 ; seuls les widgets attendent B3-03.
