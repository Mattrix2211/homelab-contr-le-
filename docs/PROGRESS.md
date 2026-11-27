# Master Dashboard — suivi d'avancement

Unique fichier de suivi (état réel, pas d'estimation en %). Dernière mise à jour : 2026-11-27.
Distinction utilisée : **implémenté** (code), **testé** (tests automatisés exécutés), **qualifié réel** (validé sur
l'intégration réelle). Rien ci-dessous n'est encore qualifié sur l'infrastructure réelle du foyer.

## Terminé (implémenté + testé en CI/local)
- L0, L0-B, L1-A acceptés.
- **L1-B** : autorisation technique par ressource (`tech_scope`/`resource_grants`), WS filtré par utilisateur et
  révoqué en direct, cache frontend vidé à chaque changement de compte/401, login qui clôt la session présentée,
  suppression d'utilisateur corrigée, automatisations exécutées avec les droits *courants* de leur auteur
  (rôle + cible, refus audité + règle désactivée), snapshot périmé jamais utilisé pour déclencher.
- **États trompeurs corrigés** : « hors ligne » seulement après 3 sondages en échec (sinon « inconnu » + compteur) ;
  services HA/TrueNAS héritent de l'état réel de leur hôte ; notifications : échec = erreur (plus de faux succès) ;
  test de connexion d'intégration : désactivée / incomplète / réel.
- **L1-C (partie utile)** : coffre AES-256-GCM (clés versionnées, trousseau hors DB, rotation), config des
  intégrations depuis l'UI (secrets en écriture seule, test réel, audit sans valeurs).
- **L1-D** : `agent/` isolé (HMAC, anti-rejeu, cibles protégées/allowlist, ops bornées) ; le backend n'a plus le socket
  Docker (dockerode retiré) ; compose : seul `docker-agent` monte le socket (fs read-only, sans capabilities).
- **Foyers** : foyers, espace personnel privé (propriétaire seul) + commun, modules par foyer, niveaux par membre ;
  l'accès métier ne dérive jamais du rôle/périmètre technique (testé, y compris comptes hérités `tech_scope=all`).
- **Design system / navigation / accueil** : thèmes clair/sombre/système, accent, densité ; navigation groupée pilotée
  par les modules activés ; accueil à widgets (ordre, taille, visibilité) ; pages Foyer et Apparence. Captures
  desktop/mobile vérifiées (clair + accent perso, pas de débordement horizontal).
- **Finances (Incrément 2, tranche 1)** : moteur Actual Budget (`@actual-app/api` 26.11.0, MIT) dans un worker isolé par
  espace ; comptes, transactions, catégories (jeu par défaut modifiable), budget mensuel, import CSV avec mapping
  (formats FR, débit/crédit, dédoublonnage idempotent, tout-ou-rien si lignes illisibles). Parcours réel exécuté
  dans Chromium contre le vrai backend + vrai moteur : création compte, import, réimport (0 doublon), budget, mobile.

## Qualification (réellement exécutée)
- `npm run qualify` : lint, typecheck (backend, frontend, agent, finance-worker), build, vitest **78/78**
  (authz, lifecycle, intégrations/coffre, agent protocole + client, foyers, finances dont **moteur Actual réel**).
- E2E Chromium 3/3 (dont changement de compte dans un même navigateur, avec latence).
- Qualification ciblée Actual (local, sans serveur de sync) : création/persistance/réouverture, import avec
  `imported_id`, mois de budget OK ; singleton par process ⇒ worker par espace ; l'upload cloud échoue sans serveur
  (non fatal, journalisé). **Non testé** : serveur de sync Actual, banque, gros volumes, mémoire en prod.
- Tout le reste reste testé sur connecteurs simulés (Docker agent testé en protocole, pas sur un vrai daemon).

## En cours / Prochaines tâches (ordre)
1. Finances tranche 2 : abonnements/contrats récurrents, prévisions, graphiques de répartition, transactions
   catégorisables après import, règles de catégorisation, crédits/épargne.
2. L1-E : sauvegarde/restauration coordonnée (DB + trousseau + dossiers `finance/`) ; la sauvegarde SQLite seule ne
   contient PAS les données financières.
3. Incrément 3 alimentation (Grocy/Mealie/BonApp) — POC d'autorité de la liste de courses d'abord.
4. Incrément 4 organisation (CalDAV lecture d'abord).
5. Périmètres par ressource pour Proxmox/TrueNAS/HA ; invitations de comptes par le responsable du foyer ;
   sélecteur de foyer actif (un seul foyer supposé côté UI).
6. Widgets d'accueil financiers ; glisser-déposer ; PWA ; accessibilité complète.

## Blocages
Aucun.

## Risques résiduels
- Données financières hors SQLite (`/data/finance/<espace>`) : à inclure dans la sauvegarde (L1-E) ; perte du
  trousseau `secrets.keyring.json` = secrets à ressaisir (le sauvegarder séparément de la DB).
- Suppression d'un utilisateur supprime ses espaces privés en cascade (SQLite) mais pas encore les dossiers
  `finance/` correspondants (à nettoyer / archiver explicitement).
- Images Docker backend (désormais contexte racine, worker inclus) et agent : construites par la CI, jamais lancées
  contre un vrai socket Docker ici ; better-sqlite3 v13 du worker sous Alpine validé par la CI uniquement.
- Comptes hérités `tech_scope='all'` conservés (accepté) ; l'admin serveur reste tout-puissant (accès fichiers).
- « Revenus » d'Actual inclut les soldes initiaux ; les dépenses non catégorisées ne comptent pas dans « dépensé ».
- Protection `AGENT_PROTECTED_CONTAINERS` par défaut `*backend*` : peut masquer d'autres conteneurs du même nom.
- Version déployée inconnue ; migrations 004–007 additives : sauvegarder avant déploiement.

## Derniers commits significatifs
- `b9df4a8`/`b198521` L1-B ; `fix(L1-B)` états/automatisations ; `feat(L1-C)` coffre ; `feat(L1-D)` agent ;
  `feat` foyers + design system ; `feat(finance)` moteur Actual isolé (voir `git log`).
