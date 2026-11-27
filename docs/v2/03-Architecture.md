# 03 — Architecture technique et données

## État initial
Le README actuel déclare Node.js 20, TypeScript, Express, SQLite/better-sqlite3, WebSocket, React/Vite, TanStack Query, CSS MK Design System et Docker Compose. Il déclare également une authentification par cookie JWT httpOnly, CSRF, limitation de débit et rôles viewer/operator/admin. Ces déclarations ne constituent pas un audit. Vérifier versions supportées et compatibilités avant tout choix de mise à niveau.

## Architecture directrice validée
Monolithe modulaire : conserver React, Express et SQLite selon ADR-01. Chaque domaine possède routes, services, politiques d'accès, modèles, tests et manifeste. Le noyau fournit identité, espaces, préférences, tâches, événements, notifications, recherche, audit et orchestration. Les connecteurs sont derrière des interfaces typées, sans appels directs aux services externes depuis le navigateur.

```mermaid
flowchart TD
  UI[Master Dashboard React / PWA] --> API[API Express / BFF]
  API --> CORE[Noyau : identité, droits, configuration, événements]
  API --> MOD[Modules métier]
  CORE --> DB[(SQLite Master Dashboard)]
  MOD --> DB
  MOD --> ADAPT[Adaptateurs typés]
  ADAPT --> ACT[Actual Budget]
  ADAPT --> GRO[Grocy]
  ADAPT --> MEA[Mealie]
  ADAPT --> HA[Home Assistant]
  ADAPT --> CAL[Apple iCloud / CalDAV]
  ADAPT --> AGENT[Agent technique authentifié et limité]
  AGENT --> LAB[Infrastructure existante]
```

## Sources de vérité

La cartographie normative est dans [11-Donnees.md](11-Donnees.md). Les choix validés et ouverts sont dans [07-Decisions.md](07-Decisions.md).

## Contrat connecteur
`validateConfig`, `testConnection`, `capabilities`, `getHealth`, `sync(cursor)`, `execute(action, idempotencyKey)` ; schéma de configuration versionné permettant de générer les formulaires. Les méthodes d'écriture sont optionnelles et déclarées par capacité. Timeouts, retry exponentiel borné, cache daté, circuit breaker, quotas et erreurs normalisées. Stocker les identifiants externes et versions ; ne pas écraser les modifications concurrentes silencieusement.

## Données natives proposées
User, Household, Membership, Role, Permission, ModulePreference, IntegrationConfig, ExternalRef, SyncCursor, Task, Recurrence, Project, AssetProperty, Vehicle, Pet, Subscription, ForecastItem, ExpenseLink, ReceiptOperation, AutomationRule, Event, Notification, AuditEntry. Chaque ressource possède scope/owner, identifiant stable, dates, version si pertinente. Les migrations sont versionnées, testées sur copie et accompagnées d'un plan de retour arrière.

## Réception de courses

Le protocole et les états proposés, à qualifier avant implémentation, sont dans [19-POC.md](19-POC.md). Aucun mouvement de stock à la simple coche ou planification.

## Sécurité
- Autorisation serveur par ressource, action et espace ; refus par défaut. Ne jamais se fier à la navigation masquée.
- Secrets chiffrés au repos avec clé maîtresse hors base, rotation et sauvegarde sécurisée ; aucun token dans logs, URLs de navigation ou stockage navigateur.
- Validation des URL d'intégration, protections SSRF, autorisation explicite des hôtes privés nécessaires au homelab ; interdire redirections et destinations non autorisées.
- Cookie sécurisé, CSRF, expiration/révocation sessions, limitation de débit ; HTTPS et politique réseau.
- Socket Docker = privilèges élevés : isoler les opérations dans un agent technique à accès restreint, API allowlist, séparation réseau et identité. Aucun endpoint de commande arbitraire, montage ou image libre depuis le portail.
- Les utilisateurs du foyer ne reçoivent pas automatiquement des droits techniques. Les canaux WebSocket filtrent également les données par autorisation.
- Sauvegardes chiffrées, contrôle d'intégrité et restauration testée ; distinguer sauvegarde Master Dashboard et sauvegardes des moteurs externes.

## Réutilisation
Actual Budget SDK, Grocy API, Mealie API, Home Assistant API, CalDAV et connecteurs existants : effectuer POC sur versions installées. BonApp : auditer branche, licence, composants, routes, connecteur et tests ; extraire progressivement les briques utilisables sans fork permanent. Bibliothèques React envisageables : composants accessibles, TanStack Table, Recharts, formulaires typés et scanner web ; décider après audit des dépendances et licences. Ne pas introduire une deuxième bibliothèque UI complète sans besoin démontré.

## Déploiement
Docker Compose minimal, services optionnels connectés à la demande. Bootstrap technique documenté ; assistant graphique après lancement. Catalogue de connexion P0 ; installation de services par agent privilégié distinct seulement après qualification et arbitrage. Mesurer CPU/RAM/disque au repos et en synchronisation sur l'hôte cible avant d'ajouter des services.


> Édition consolidée du 26 novembre 2026. Spécification cible, non déclaration de fonctionnalités livrées. Statut des décisions : [07-Decisions.md](07-Decisions.md). Preuves et limites : [20-Baseline-Branches.md](20-Baseline-Branches.md).

## Consolidation L0-B

Architecture validée : monolithe modulaire React/Express/SQLite avec agent technique isolé ; alimentation B cible, A transitoire, C reportée. Grocy stocks et Mealie recettes/menus conservés. Liste canonique ouverte. Voir 07-Decisions.md, 11-Donnees.md et 18-Reutilisation.md. Toute formulation hypothétique antérieure sur ces choix est remplacée par les décisions du registre 07.
