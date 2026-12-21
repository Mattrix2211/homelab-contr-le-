# CLAUDE.md

## Règles permanentes — Squale (reprise 2026-11)

Le projet évolue de « HomeLab Control Center » vers **Squale** (gestion globale du foyer :
finances, alimentation, organisation, maison/énergie, immobilier, véhicules, animaux, contrats ;
Homelab devient un module). Même dépôt, historique conservé, branche de travail `develop/master-dashboard`.

- **Rôles** : le PO définit/valide le structurant ; je suis Lead Dev/Architecte et décide seul des choix
  techniques courants. Solliciter le PO seulement pour : changement de périmètre, architecture structurante,
  risque sur les données, action irréversible, blocage externe, déploiement production.
- **Livraison** : incréments verticaux (1 socle → 2 finances/Actual Budget → 3 alimentation/Grocy+Mealie+BonApp →
  4 organisation/CalDAV → 5 foyer complet + automatisations → 6 consolidation). Pas de nouveaux cahiers des
  charges ni audits redondants ; `docs/v2/` est le référentiel (ne pas le relire en entier).
- **Une fonctionnalité est livrée** quand son parcours est réellement utilisable : accessible depuis l'UI,
  persistée, permissions serveur, design system commun, configurable sans code, erreurs gérées, mobile,
  testée. Jamais de faux boutons/pages vides/simulations présentées comme définitives.
- **Configuration sans code** : tout réglage courant (modules, intégrations, secrets, fréquences, seuils,
  utilisateurs, notifications, automatisations, apparence) se fait dans l'UI ; ne pas coder en dur les besoins du foyer.
- **Sécurité** : refus par défaut, contrôles côté serveur, secrets jamais exposés au frontend, admin technique ≠
  accès aux données privées d'un autre utilisateur, automatisations avec identité explicite (jamais admin),
  pas d'accès direct illimité au socket Docker à terme (L1-D). Une intégration HS ne doit jamais faire tomber l'app.
- **Autorisation technique (L1-B)** : `engines/authz.ts` ; rôle (quoi) × `users.tech_scope`/`resource_grants` (quoi
  précisément). Tout nouveau routeur technique est monté avec `requireFullTech` tant qu'il n'a pas de modèle par
  ressource. Toute nouvelle diffusion (WS, recherche, notifications) filtre par utilisateur.
- **Intégrations externes** : réutiliser (repo → SDK officiel → lib éprouvée → code sous licence → spécifique),
  documenter la provenance. Ne pas distinguer « testé sur mock » de « qualifié en réel » : le dire.
- **Tests** : conserver la CI ; ajouter des tests proportionnés (sécurité, permissions, intégrité, migrations,
  sync, calculs financiers, stocks). `npm run qualify` (lint+typecheck+build+vitest). E2E : `npm run test:e2e`
  (en conteneur cloud, utiliser un `executablePath` vers `/opt/pw-browsers/chromium`).
- **Git** : commits cohérents et réguliers, push sur `develop/master-dashboard`, pas de force push, pas de merge
  dans `main` ni de déploiement sans autorisation. Nouvelle migration = nouveau fichier `NNN_*.sql`.
- **Docs** : `docs/PROGRESS.md` est l'unique suivi (état, prochaines tâches, risques) ; ne pas créer un rapport par tâche.
- **Comptes rendus** : format Réalisé / Qualification / Git / Blocages / Suite ; jamais de pourcentage d'avancement inventé.

- **Doctrine de développement (permanente)** : avant tout développement significatif — rechercher, comparer, réutiliser,
  adapter, puis développer uniquement ce qui manque. Privilégier les solutions open source éprouvées ; réutiliser les
  composants graphiques existants quand leur qualité visuelle est meilleure ; vérifier licence, maintenabilité et coût réel
  d'intégration ; ne pas multiplier les dépendances ; proposer spontanément une meilleure solution que celle envisagée.
  Une veille open source / UX-UI est assurée par le PO (via ChatGPT) qui proposera des projets à intégrer : les évaluer
  selon cette même démarche. Calendar Card Pro est la référence de finition graphique ; UX et qualité visuelle sont des
  exigences majeures (critère d'acceptation), pas des finitions. Préserver cohérence produit, sécurité, performances et
  configuration sans code.

- **Réutilisation prioritaire (permanente, tout le projet)** : pour toute fonctionnalité importante, dans cet ordre — (1) chercher les solutions open source existantes (Homepage, Homarr, Beszel, Netdata, Grafana, Uptime Kuma, Portainer, React Flow, Recharts, ECharts, composants HA/HACS…) ; (2) lire réellement leur code, leurs API et leur licence ; (3) identifier ce qui est réutilisable tel quel, intégrable ou adaptable ; (4) comparer coût de maintenance, performances, complexité ; (5) ne développer que ce qui manque à la vision du PO. Réutilisation CONCRÈTE : composants, bibliothèques déjà en dépendance (vérifier d’abord `package.json` : Recharts, React Flow, dagre, simple-icons, MDI, react-grid-layout…), code sous licence compatible, API des services déjà installés (Prometheus, Uptime Kuma, Proxmox, Docker, Home Assistant). Pas une simple liste de projets étudiés dans un rapport. Interdits : quinze services supplémentaires, assemblage d’iframes, interfaces hétérogènes — Squale garde une interface homogène, fluide et personnalisable. Avant d’écrire un composant générique (graphique, graphe, icône, tableau, formulaire), chercher s’il existe déjà dans le dépôt ou ses dépendances. Ne pas réécrire ce qui fonctionne sans bénéfice démontré. Chaque module livre un audit court « réutilisé / développé / écarté » dans `docs/`.

- **Politique UX — aide contextuelle (critère d'acceptation permanent)** : Squale est une application, pas un
  manuel. Pas de paragraphe sous les titres de page, pas de descriptions redondantes sous cartes/widgets/sections, pas
  de texte expliquant l'évident ; intitulés courts, icônes compréhensibles, actions explicites ; jamais de texte pour
  remplir un vide. Les explications, exemples et méthodes de calcul utiles vont dans le composant partagé
  `components/InfoButton.tsx` (icône « i », popover sur ordinateur, feuille modale sur iPhone, clavier/tactile, clair/sombre) —
  seulement quand l'aide apporte une vraie valeur, pas sur chaque élément. Restent TOUJOURS visibles : erreurs,
  avertissements, confirmations sensibles, contraintes de saisie, états vides utiles ; ne jamais masquer une information
  critique dans une aide. S'applique à tous les modules existants et futurs.

- **Accès aux données métier (foyers)** : uniquement via `engines/households.ts` (`canAccessSpace`) — espace privé =
  son propriétaire seul (ni admin technique, ni responsable du foyer), espace commun = membres selon niveau par
  module. `users.role` et `tech_scope` (même « all » hérité) ne donnent JAMAIS accès aux espaces métier. Tout futur
  module métier filtre par `spaceId` et passe par `canAccessSpace`.
- **Composants isolés** : `agent/` (seul à monter le socket Docker, protocole HMAC fermé), `finance-worker/` (un process
  Actual Budget par espace, IPC, sans secrets). Le backend n'a ni socket Docker ni SDK Actual en processus.
- **Secrets & intégrations** : coffre `secrets/vault.ts` (AES-GCM, trousseau hors DB), config par l'UI
  (`integrations/catalog.ts` + `settings.ts`), secrets en écriture seule. Ajouter une intégration = l'ajouter au catalogue.
- **Automatisations** : s'exécutent avec les droits *actuels* de leur auteur (rôle + périmètre sur la cible), refus =
  audit + règle désactivée. Aucune panne n'est « confirmée » avant 3 sondages en échec (`confirmHostStatuses`).
- **Alimentation** : Grocy (stock + courses) et Mealie (recettes + planning) sont les moteurs ; Squale ne copie jamais
  la liste de courses. Toute mutation de stock passe par `engines/food.ts` (Idempotency-Key, journal `food_movements`,
  réception en deux temps reprenable). Simulateurs : `scripts/demo/fake-food.mjs` (≠ qualification réelle).
- **Démo** : `scripts/demo/seed.mjs` + `scripts/demo/shots.mjs` régénèrent `docs/demo/` ; chaque nouveau module y ajoute ses captures.
- **UI** : thème/accent/densité via tokens (`--accent`, `[data-theme]`, `[data-density]`), navigation pilotée par
  `lib/nav.ts` (modules activés), accueil à widgets (`pages/Home.tsx`). Pas de couleur en dur.

---

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Squale (formerly MK HomeLab Control Center): a personal cockpit for a home lab (Proxmox host,
TrueNAS NAS, Raspberry Pi running Home Assistant, and a Docker LXC running
Portainer/AdGuard/Frigate/Prometheus/Grafana/etc.). It aggregates state from
these systems into one dark, keyboard-first UI — it does not replace
Grafana/Proxmox/Portainer/TrueNAS/Home Assistant, it sits above them.
Implements the full spec (Phase 1 + 2 + 3) — see `docs/SPEC.md` (full
original spec, sections 1-47) and `docs/ARCHITECTURE.md` (technical
decisions, the exact assumptions behind each Phase 2 integration's API
shape, and the concrete interpretation chosen for open-ended Phase 3 items
like "automatisations" and "détection d'anomalies" — read this before
making architectural changes).

## Commands

Backend (`backend/`):
```bash
npm install
npm run dev         # tsx watch, http://localhost:4000
npm run build        # tsc -> dist/
npm run typecheck    # tsc --noEmit
npm start             # run dist/index.js (after build)
```

Frontend (`frontend/`):
```bash
npm install
npm run dev          # vite, http://localhost:5173, proxies /api and /ws to :4000
npm run build         # tsc -b && vite build -> dist/
npm run typecheck     # tsc --noEmit -p tsconfig.json
npm run preview        # serve the production build locally
```

There is no test suite in either package yet (no `test` script, no test
runner installed). Both `dev` scripts require environment variables
(`JWT_SECRET`, `ADMIN_PASSWORD` at minimum for the backend) — see
`.env.example` at the repo root and copy/export what you need, or run
everything via `docker compose up -d` after `cp .env.example .env`.

Full stack via Docker (from repo root):
```bash
cp .env.example .env   # edit JWT_SECRET, ADMIN_PASSWORD, integrations
docker compose up -d
```
`backend` mounts `/var/run/docker.sock` read-write (only into that
container — never the frontend) and a named volume for the SQLite file at
`/data`. `frontend` is nginx serving the built SPA and reverse-proxying
`/api` and `/ws` to `backend`.

## Architecture

Two independent npm packages, no shared code between them (types are
hand-duplicated in `frontend/src/api/types.ts` to mirror
`backend/src/types.ts` — keep them in sync manually when changing the API
shape).

### Backend (`backend/src/`)

Plain Express + `better-sqlite3`, no ORM, no framework beyond that.
Everything flows through:

- **`config/env.ts`** — all environment variables, with every integration
  optional (`*_ENABLED` flags) and defaulted so the app runs with just
  Docker enabled.
- **`config/registry.ts`** — the LEGACY static topology. Since B3-05a it is
  only a migration set: a fresh install starts with an EMPTY topology
  (`infra_nodes`/`infra_edges`, `engines/infra.ts`) filled by discovery with
  human validation or by manual add; the registry seeds only when existing
  grants/events reference its ids or `LEGACY_REGISTRY_SEED=1`. Add resources
  through the topology (UI "Découvrir"/"Ajouter"), never hardcode them.
  B3-05b adds read-only supervision: `engines/seriesCatalog.ts` (server-built
  PromQL, shared cache), `engines/dockerInsight.ts`, `engines/logRedaction.ts`,
  routes `/api/infra/:id/series`, `/api/containers/summary|usage|:id/detail`,
  `/api/proxmox/overview`, migrations 027 (`users.alerts_view`) and 028
  (groups/duplicates). Recette on a realistic synthetic infra:
  `RECETTE_SYNTHETIC=infra` (`scripts/recette/backend-synthetic-infra.ts`).
- **`integrations/*.ts`** — one adapter per external system (docker,
  proxmox, prometheus, homeassistant, truenas, adguard, npm, wireguard,
  frigate, zigbee2mqtt, uptimeKuma, dockerRegistry, notifications). Each exposes an
  `*Available()` check and a `*LastError()` getter, and **never throws**
  out of a monitoring call — failures return `null`/`[]` so one dead
  integration doesn't take down the cockpit. Follow this pattern for any
  new integration. Several of these (TrueNAS's exact REST paths, wg-easy,
  Zigbee2MQTT's optional HTTP API) rest on a documented convention rather
  than a live-tested instance — see `docs/ARCHITECTURE.md`'s "Phase 2/3
  implementation notes" before assuming a call shape is wrong.
- **`engines/monitoring.ts`** — polls all integrations on an interval
  (`startMonitoringLoop`, ~10s), builds a single in-memory `Snapshot`
  (`getSnapshot()`), and reconciles alerts into the `events` table,
  including the System Map rollup (a downed host or dead Docker daemon
  collapses its dependent services into one alert instead of many —
  `setAlertListener()` is how the notification engine hears about new
  alerts without monitoring.ts depending on it). REST routes read from this
  cache rather than hitting integrations directly.
- **`engines/actions.ts`** — the single choke point for every mutating
  action. `ACTIONS` maps an action key to `{ level, minRole }` (levels 1-3
  match `docs/SPEC.md` section 21: level 1 = immediate, level 2 = confirm,
  level 3 = destructive and **intentionally never wired to a handler
  here** — those stay behind "Open native UI" links only). `runAction()`
  checks the role, runs the integration call, and always writes one
  `audit_log` row and one `events` row. Any new mutation must go through
  this, not call an integration directly from a route. `RunActionContext.
  userId` is nullable specifically so `engines/automation.ts` can attribute
  a rule-triggered run without a signed-in user.
- **`engines/automation.ts`** — evaluates enabled `automation_rules` every
  30s against the monitoring snapshot (in-memory `downSince` map tracks how
  long a condition has been true; resets on restart, which is an accepted
  tradeoff for a home lab); fires through `runAction()` with a per-rule
  cooldown. Only level 1/2 action keys are dispatchable.
- **`engines/updates.ts`** — background Docker Hub digest check on its own
  interval (`UPDATE_CHECK_INTERVAL_MINUTES`, not the 10s loop, since it's
  network-heavy); cached and read by `routes/updates.ts`.
- **`engines/anomaly.ts`** — statistical anomaly detection (section 44):
  baselines per-host CPU/RAM as a mean/stddev over `ANOMALY_LOOKBACK_DAYS`
  via Prometheus `queryRange`, flags the current value past
  `ANOMALY_Z_THRESHOLD` standard deviations, raises through the same
  `raiseAlert()` dedupe path as `monitoring.ts`. Own interval
  (`ANOMALY_CHECK_INTERVAL_MINUTES`) since the baseline query is heavy;
  requires Prometheus. See `docs/ARCHITECTURE.md`'s Phase 3 notes.
- **`db/`** — `client.ts` opens the SQLite file (WAL mode) and runs
  `migrations/*.sql` in order on boot (tracked in `_migrations`); add a new
  numbered `.sql` file for schema changes, never edit an applied one.
  `repo.ts` holds all hand-written prepared-statement queries. Per
  `docs/ARCHITECTURE.md`, this DB is for config/users/audit/events/backups/
  automation_rules/notification_channels/user_preferences only — time-series
  metrics stay in Prometheus, never get duplicated here.
- **`routes/*.ts`** — thin: parse/validate with `zod`, call an engine or
  integration, return JSON. Auth (`requireAuth`) and role checks
  (`requireRole`) are applied per-router in `index.ts`, not inside routes.
- **`ws/index.ts`** — authenticates the WebSocket handshake against the
  same session cookie as REST, then broadcasts every monitoring snapshot.
- **`middleware/auth.ts`** — session model: an httpOnly JWT cookie holding
  only a session id (actual expiry/CSRF token lives in the `sessions`
  table, so logout is immediate rather than waiting out a JWT TTL); CSRF is
  double-submit via an `x-csrf-token` header checked against the session
  row on every mutating request.

### Frontend (`frontend/src/`)

React + Vite + TypeScript, TanStack Query for server state, plain CSS (no
Tailwind/UI framework) built on MK Design System v2.0 tokens.

- **`styles/tokens.css`** — the MK Design System v2.0 color/font/spacing
  tokens (dark-only for this HomeLab declination). Never hardcode colors —
  use the CSS custom properties. Fonts: Space Grotesk (display), Inter
  (body), JetBrains Mono (all technical/numeric data — IPs, percentages,
  temps, uptimes).
- **`styles/global.css`** — every component class (`.card`, `.status-badge`,
  `.drawer`, `.modal`, `.palette`, etc.). Components are styled by class
  name here, not with CSS-in-JS or modules.
- **`api/client.ts`** + **`api/hooks.ts`** — thin fetch wrapper
  (auto-attaches the CSRF token to mutating requests) and one TanStack
  Query hook per backend endpoint. Add new endpoints here, not with ad-hoc
  `fetch` calls in components.
- **`api/hooks.ts` → `useLiveSnapshot()`** — subscribes to `/ws` and writes
  pushed snapshots directly into the query cache for `hosts`/`services`/
  `containers`, so pages update without polling; REST `refetchInterval` is
  just the fallback if the socket drops.
- **`store/auth.tsx`**, **`store/toast.tsx`** — the only two React
  contexts. Auth holds the current user + CSRF token; there is no separate
  state library.
- **`components/ActionButton.tsx`** — the frontend half of the
  confirmation-level model: level 1 runs immediately, level ≥2 opens
  `ConfirmModal` first. Use this for any new mutating UI action rather than
  a bare button + fetch.
- **`components/AppShell.tsx`** — layout root (Sidebar + TopBar + routed
  page), owns the Ctrl+K command palette shortcut and mounts
  `useLiveSnapshot()` once.
- **`pages/`** — one file per sidebar page (Cockpit, Infrastructure,
  Services, Storage, Network, HomeAssistant, Monitoring, Events,
  Administration). When an integration a section needs isn't configured,
  the page shows an `EmptyState` naming the env vars to set rather than
  faking data — follow that pattern (not a placeholder that pretends the
  feature doesn't exist) for any new integration-backed section.
- **Dashboards (Home + Cockpit)** — both pages are `<DashboardPage target=…>`
  on the widget engine (`frontend/src/dashboard/`, backend
  `engines/dashboards/`). Types are declared in `backend/.../catalog.ts`
  (rights, settings schema, empty policy), `frontend/.../meta.ts` (title,
  icon, formats) and `registry.tsx` (lazy component). A new section = a
  new widget type there, never an unconditional block in a page. Default
  layouts only carry widgets the account can use (`migrate.ts`); heights are
  `"auto"` unless the user chose one; stored coordinates are never rewritten
  by display code. See `docs/B3-03-WIDGETS.md` and `docs/B3-03-ARCHITECTURE.md`.
  Legacy `user_preferences.home_layout`/`cockpit_layout` are only read for
  the lazy first migration and never modified.

### Cross-cutting conventions

- Every status value is one of `online | degraded | warning | offline |
  unknown` (`Status` type, both sides). `unknown` means "integration not
  configured or unreachable" (with `unavailableReason` set) — distinct from
  `offline`, which means the integration successfully reports the
  thing is down. Preserve this distinction; don't collapse them.
- Secrets (Proxmox token, Home Assistant long-lived token, TrueNAS API key,
  Docker socket) only ever live in the backend process/env. The frontend
  never receives them — `routes/config.ts` returns booleans/"configured"
  only. Non-secret "open native UI" URLs are the one exception
  (`config/env.ts` → `env.links`, `routes/links.ts`) and are safe to expose
  as-is.

## B3-05 (L4–L5) additions
- **Incidents** (`engines/incidentsCore.ts` pure rules, `engines/incidents.ts` lifecycle, `routes/incidents.ts`): one incident per root cause, a cause is a *hypothesis* until the root is itself measured down; unavailable/stale/unknown/voluntary-stop are never failures; downstream resources that cannot be measured are `impacted`, not members. The engine runs before `reconcileAlerts` so covered alerts do not notify again.
- **Uptime Kuma** is multi-instance (`UPTIME_KUMA_*`, `UPTIME_KUMA_2..4_*`), each with a vantage point (`internal` / `independent`); never merge probes from different vantage points.
- **Administration** (`routes/administration.ts`, `engines/protection.ts`, `engines/permissions.ts`): every interrupting action goes through `runAction`, which refuses protected resources (mandatory ones are computed, never stored, never removable). Dedicated permissions `logs.view` and `proxmox.actions`; Proxmox actions are off until an administrator enables them. No delete/purge/terminal exists and none must be added.
- Recette: `scripts/recette/b305-extended.mjs` (synthetic infra, scenarios incl. `probe-conflict`, `independent-lost`; `RECETTE_INFRA=large`). Administration actions in recette run only on synthetic resources.

## Stabilisation int.2 (2026-12-20)
- **Reconnaissance de soi** : `engines/selfIdentity.ts` (signaux indépendants) + `engines/protection.ts` ; `unknown`/`no_inventory` ⇒ refus prudent des arrêts/redémarrages ; l'agent Docker refuse aussi (`agent/src/server.ts`). Voir `docs/PROTECTION-DE-SQUALE.md`. Ne jamais coder en dur un nom de conteneur.
- **Instantané unique** : `monitoring.ts` ne laisse jamais une observation ancienne remplacer une plus récente (`refreshSeq`) ; le banc de recette installe UN monde (`installSnapshot`) et attend `ensureScenario`.
- **Capacité** : `engines/capacityMath.ts` (pur) + `engines/capacity.ts` ; jamais de prévision sans historique minimum, toujours une fourchette et une confiance. `docs/CAPACITE.md`.
- **Mise à jour** : `scripts/preflight.sh` (lecture seule), `scripts/bootstrap-update.sh` (depuis une bêta dont `update.sh` ignore `--rev`), `scripts/qualify/update-from-beta2.sh`. Les migrations 001–019 sont figées dans `tests/fixtures/beta2-migrations` : ne jamais les modifier.
