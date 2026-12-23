# Squale — suivi d'avancement

Unique fichier de suivi (état réel, pas d'estimation en %). Dernière mise à jour : 2026-12-21.
Distinction utilisée : **implémenté** (code), **testé** (tests automatisés exécutés), **qualifié réel** (validé sur
l'intégration réelle). La section « Qualification » dit précisément ce qui l'est (instances locales réelles : Grocy, Mealie, Actual Budget) et ce qui ne
l'est pas (CalDAV/iCloud, Home Assistant, agent Docker sur un vrai démon, Proxmox/TrueNAS/AdGuard/NPM : simulateurs ou non testés).

## Terminé (implémenté + testé en CI/local)
- **B3-05e (2026-12-21) — fiabilisation du Homelab** : lots 1 à 8 implémentés et testés sur données SYNTHÉTIQUES (protections multi-signaux, cibles Prometheus et historiques, cycle de vie et nettoyage de l'inventaire, invités Proxmox proposés, arrêt volontaire et disponibilité indéterminée, Uptime Kuma multi-instance, regroupement d'alertes, santé des entités Home Assistant, Zigbee2MQTT via MQTT de HA). Migrations 032–035. **Aucune qualification réelle**, performance non mesurée : voir `docs/B3-05E-LIVRAISON.md` (causes racines, tableau, procédures, réglages restants).
- L0, L0-B, L1-A acceptés. **L1-B/C/D** livrés (autorisation par ressource, WS filtré, coffre de secrets, agent Docker isolé) — voir `git log`.
- **Foyers / design / navigation / accueil** : espaces privé/commun, modules par foyer, thèmes clair/sombre/système, accent,
  densité, navigation pilotée par les modules, accueil à widgets (dont widgets Finances).
- **Sauvegarde / restauration** : archive unique chiffrée (scrypt + AES-GCM) = SQLite (snapshot en ligne) + données Actual de
  tous les espaces + trousseau ; hashes, `integrity_check`, FK, compatibilité de schéma ; restauration en 2 temps (préparée,
  appliquée au redémarrage, état précédent conservé, sessions fermées) ; planification + rétention ; UI Administration.
- **Cycle de vie des données financières** : supprimer un utilisateur propriétaire de données → 409 tant que l'admin n'a pas
  choisi archiver/purger ; retrait d'un membre → archivage ; purge = confirmation explicite ; liste des archives.
- **Finances** : indicateurs corrigés (soldes initiaux ≠ revenus, virements ≠ dépenses, épargne = virements vers comptes hors
  budget, dépenses non catégorisées visibles) ; transactions modifiables/catégorisables/supprimables, virements ; règles de
  catégorisation (moteur de règles d'Actual, appliquées à l'import + sur l'existant) ; graphiques (revenus/dépenses 6 mois,
  répartition, prévision) ; abonnements/contrats/revenus récurrents (échéances d'Actual) ; prévision du solde ; crédits
  (amortissement) ; objectifs d'épargne ; budget mensuel ; import CSV atomique et idempotent (testé en concurrence).
- **Alimentation** : Grocy = stock + liste de courses (source de vérité unique), Mealie = recettes + planning ; stock avec
  statuts (périmé / à consommer / bas / épuisé), consommation, ajout, « jeté » ; courses (jamais deux fois le même produit,
  ajout des produits sous le seuil, réception des courses avec reprise sûre) ; recettes classées selon le stock (anti-gaspi) et
  association ingrédient → produit ; planning hebdomadaire → ingrédients manquants aux courses sans doublon ; scanner de
  codes-barres (caméra via ZXing, saisie manuelle, création de produit) ; historique des mouvements ; Idempotency-Key.
- **Organisation** : tâches (priorité, échéance, récurrence quotidienne→annuelle, reprise sûre : une double validation ne
  décale pas deux fois), vues À faire / Aujourd'hui / En retard / Terminées, assignation aux membres du foyer, projets avec
  jalons, budget et avancement, widget d'accueil ; espaces privé/commun ; testé (8 cas). **Calendrier** : vue mensuelle unifiée (événements CalDAV avec récurrences, tâches, jalons, échéances financières), comptes CalDAV
  **par espace** (personnel privé / partagé), lecture seule, mot de passe chiffré ; **rappels réels** (bientôt / aujourd'hui /
  en retard) idempotents → cloche + canaux personnels (Discord, notify Home Assistant) avec résultat réel. CalDAV testé contre un
  simulateur uniquement : **Apple iCloud non qualifié**.
- **Automatisations transversales** : éditeur « si… alors… » sans code (déclencheurs : stock bas, péremption, tâche en retard,
  budget dépassé, échéance d'abonnement ; actions : notifier, créer une tâche, ajouter aux courses) ; registres extensibles pour
  les nouveaux modules ; exécution avec les droits *actuels* de l'auteur (désactivation + audit sinon), idempotence par clé
  (règle × occurrence × période), simulation sans effet, historique ; testé (6 cas). Les règles Homelab (service/hôte → action
  technique) restent dans leur moteur existant, réservé au périmètre technique complet.
- **Véhicules / Animaux / Immobilier** : un seul moteur « actifs » (`engines/assets.ts`, migration 012, `/api/assets`), accès par
  `canAccessSpace` avec le module du type d'actif ; métriques (consommation, coût/km, TCO, poids/tendance, rendement brut,
  trésorerie nette), échéances (`assetDues` pour le calendrier Organisation), écriture optionnelle et idempotente dans
  Finances ; UI mobile/clair/sombre ; testé (`tests/assets.test.ts`, 15 cas) ; seed et captures de démo régénérées.
- **Maison & énergie** (module `home`, au-dessus de l'intégration Home Assistant existante) : sélection graphique des entités
  (pièce, nom, « pilotable »), tableau de bord par pièce (indisponible / ancien / introuvable affichés honnêtement), commandes
  limitées à une liste fermée (lumières, prises, volets, scènes, consigne 5–30 °C) et aux entités autorisées, toutes auditées ;
  énergie (compteur kWh avec remises à zéro ou puissance W intégrée, tarif simple/heures creuses, aujourd'hui/mois/30 j + coût,
  graphique) ; règles d'alerte de seuil (`evaluateHomeAlerts`, `homeSignals` pour l'automatisation, sans notification) ;
  un seul foyer peut lier Home Assistant (409 `home_engine_in_use`). Testé contre le simulateur `scripts/demo/fake-ha.mjs`.
- **Bêta fonctionnelle — modules métier tous livrés** : Finances, Alimentation (+ batch cooking FIFO avec péremption/rappels,
  disponibilité des recettes **comparée aux quantités** avec conversion g/kg, ml/cl/l), Organisation + Calendrier, Maison & énergie,
  Véhicules, Animaux, Immobilier (moteur « actifs » commun, lien optionnel vers une dépense Finances sans double saisie),
  Automatisations. Les échéances des modules alimentent le calendrier unifié, les rappels (par droit de lecture du module) et
  des déclencheurs d'automatisation ; seuils de capteurs Maison → automatisations.
- **Sauvegardes hors serveur** : copie WebDAV (NAS/Nextcloud) de chaque archive déjà chiffrée, test réel, échec jamais masqué.
- **PWA / iPhone / accessibilité** : manifest + icônes + service worker (shell statique uniquement, jamais `/api`), zones sûres,
  lien d'évitement, focus visibles, `prefers-reduced-motion`. **Export CSV financier** (BOM, `;`, anti-injection de formules).
- **Audit BonApp (MIT)** : repris la *conception* (modèle batch, échelles d'unités) — implémentée from scratch ; reste à porter
  (voir ci-dessous) : ratio de portions, suggestions LLM optionnelles, planificateur équilibré (dépend de la nutrition).
- **Calendrier** : Calendar Card Pro (MIT, `frontend/public/vendor/calendar-card-pro/`, NOTICE + licence) en adaptateur sans fork
  (`frontend/src/calendar/`, shim `hass` alimenté par l'API agenda ; vue classique supprimée). Quatre vues, couleurs par source/calendrier,
  widget d'accueil. Le composant met les événements en cache `localStorage` : ids scopés par utilisateur+espace, cache purgé
  (montage/démontage/fermeture) — vérifié par e2e (changement d'espace/compte).
- **UX/UI (référentiel PO)** : `InfoButton` (`<dialog>` natif, popover bureau / feuille iPhone) à la place des textes explicatifs ; plus de
  sous-titres de page ; navigation iPhone (barre du bas, 3 favoris personnalisables dans Paramètres) ; icônes de navigation ; accueil en
  grille **react-grid-layout 2.3.0** (MIT : déplacer/redimensionner, mode édition, boutons ↑↓/taille/retirer/ajouter, réinitialiser ; anciennes
  préférences dérivées sans migration) ; `SpaceSelect` (badge Personnel/Commun) ; `Skeleton`/`ErrorState`/`EmptyState(action)` ; chiffres
  tabulaires ; texte lisible sur n'importe quel accent (contraste calculé) ; cibles tactiles 44 px ; contrastes AA corrigés (axe).
- **Accessibilité automatisée** : axe-core (dev) sur Accueil/Calendrier/Paramètres en clair/sombre + débordement 320/375/430 px.
  Tolérance limitée à 2 comportements amont de Calendar Card Pro (aria-required-children de ses lignes mois ; jours d'un autre mois
  volontairement estompés). Ce n'est PAS une preuve de conformité WCAG ; pas de WebKit dans l'environnement (recette iPhone réelle à faire).
- **Installation / bêta (2.0.0-beta.1)** : `scripts/install.sh` (secrets générés, projet/ports/fichier d'environnement isolés, `--proxy` pour Nginx Proxy
  Manager ou tout reverse proxy, `--https` Caddy facultatif, `--demo` isolé avec données fictives), **vérification de bout en bout avant d'annoncer le
  succès** (`scripts/smoke.sh`), **agent Docker désactivé par défaut** (périmètre de conteneurs obligatoire, `*` refusé), `update.sh`/`rollback.sh`
  construits sur le moteur de sauvegarde chiffré (CLI `backend/src/cli/backup.ts` : création, vérification à blanc, mise en attente ; sauvegarde de l'état
  courant avant retour arrière ; archive altérée refusée avant tout changement ; santé + smoke avant de déclarer le succès). `docs/INSTALL.md`, `docs/BETA.md`.
  **Qualifié en CI sur un vrai démon Docker** (`.github/workflows/install-qualification.yml`, données fictives) : installation de démonstration, mise à
  jour, retour arrière (dont archive altérée), HTTPS Caddy sur ports personnalisés, installation derrière proxy (écoute loopback), agent Docker limité à des
  conteneurs fictifs (action dans le périmètre OK ; refusée hors périmètre et sur le backend). Images officielles Grocy/Mealie : voir « Qualification ».
- **Finances ↔ biens** : publication idempotente (`imported_id` déterministe) et réconciliation automatique des `finance:pending` (aux 10 min, avec les droits
  *actuels* de l'auteur ; abandon audité sinon) ; **foyer actif** (préférence d'interface, les permissions restent serveur) avec sélecteur dans la barre latérale.
- **Comptes** : changement de son propre mot de passe (courant requis, 12 caractères min., autres sessions fermées, audité, testé) ;
  carte « Premiers pas » de l'accueil calculée sur l'état réel (mot de passe, modules, membre, intégration, sauvegarde, rappels).
- **Galerie** : `docs/demo/` (captures réelles desktop/iPhone × sombre/clair) régénérable : `scripts/demo/seed.mjs` puis
  `scripts/demo/shots.mjs` (données fictives).

## Qualification (réellement exécutée)
- `npm run qualify` : lint, typecheck (backend, frontend, agent, finance-worker), build, vitest (voir dernier run CI) dont :
  backup/restore (chiffrement, altération, mauvais mot de passe, restauration simulée au boot), cycle de vie, finance
  (moteur Actual **réel**), alimentation (contre simulateurs Grocy/Mealie), foyers/authz.
- **Grocy 4.2.0 et Mealie (source v2.x, API)** : qualifiés sur de VRAIES instances locales (script `scripts/qualify/food-real.mjs`,
  29/30 appels OK) ; 2 écarts réels corrigés (ids Grocy en chaîne, DELETE d'une ligne absente = 400, déjà toléré par `food.ts`).
  **Images officielles** (CI, job `food`, run 21, 653a235) : Grocy 4.7.1 (lscr) + Mealie v2.8.0 → contrat 30/30 et parcours MD 19/19
  (stock/consommation idempotents, add-missing une fois, réception une fois, recette, planning, planning→courses une fois).
  Piège Grocy documenté : la base n'est migrée que par la route racine `/` (pas par le login). Non qualifié : Mealie 1.x / Grocy 3.x.
- **Actual Budget** : qualifié en réel (local, sans serveur de sync).
- **Lighthouse** (laboratoire : build de production, émulation mobile throttlée, conteneur de dev — mesure indicative, pas une qualification) :
  Accueil perf 56→80 (LCP 3,5→2,8 s, TBT 270→140 ms, CLS 0,58→0,25) et Finances 60→86 (LCP 3,5 s, CLS 0,49→0,05) après chargement des
  pages à la demande, réservation d'espace et squelettes ; accessibilité 100 (Lighthouse). Objectifs LCP ≤ 2,5 s non atteints sur Finances.
- **Balayage axe + débordement sur instance réelle** (`scripts/qualify/a11y-real.mjs`, 21 routes, onglets Finances/Alimentation, clair/sombre,
  320/390/1280 px) : 220 problèmes initiaux → 0 après corrections (hors `aria-required-children` amont de Calendar Card Pro). Contrôle partiel.
- **Visuel** : 5 références Playwright (`VISUAL=1`, opt-in car dépendantes de la machine), relues avant validation.
- Captures : parcours réels dans Chromium (desktop 1280×800, iPhone 390×844 @2x) contre le vrai backend ; défauts trouvés
  et corrigés grâce à elles (axes des graphiques, indicateur « à budgéter » trompeur, onglets tronqués, lignes de stock mobiles).

## En cours / Prochaines tâches (ordre)
1. **Qualification réelle restante** : Home Assistant (simulateur seulement), CalDAV / Apple iCloud (simulateur seulement), Proxmox/TrueNAS/AdGuard
   et une instance NPM réelle (le raccordement NPM n'est qualifié qu'avec un conteneur client sur le réseau du proxy). Fait en CI : agent Docker (conteneurs
   fictifs), Grocy 4.7.1 / Mealie v2.8.0 officiels (épinglés par digest).
2. Recette PO (PC + iPhone, HTTPS) : parcours critiques, sauvegarde/restauration sur copie, scanner caméra iPhone.
3. Finances : transactions fractionnées, rapprochement, règles par montant ; gestion graphique des
   permissions par ressource Homelab (Proxmox/TrueNAS/HA).
4. Alimentation : ratio de portions, import de recettes, nutrition/Open Food Facts, suggestions LLM optionnelles, planificateur équilibré.
5. CalDAV écriture (après qualification de la lecture sur iCloud réel) ; rappels poussés des événements.
6. UX : revue graphique de tous les modules faite sur la galerie finale (textes explicatifs d'Administration/Foyer/Intégrations/Sauvegarde passés en InfoButton,
   lignes qui se replient sur téléphone, cases uniformes) ; reste : LCP des pages lourdes, WebKit + recette iPhone réelle.
7. Bêta restante : parcours alimentation complets sur images officielles Grocy/Mealie (job CI `food` : fait, vert),
   qualification Home Assistant / CalDAV iCloud réels (sans identifiants personnels : impossible sans instance), recette PC + iPhone (`docs/BETA.md`).

## Blocages
Aucun.

## Risques résiduels
- **CalDAV/iCloud** et **Home Assistant** : testés contre simulateurs uniquement (Apple exige un mot de passe spécifique à l'app ; la
  structure `/api/history/period` de HA reste à vérifier sur une vraie instance). Pièces Maison déduites du nom d'entité (éditables).
- Véhicules/Animaux/Immobilier : « Fait » conserve l'échéance dans l'historique et renouvelle (période optionnelle, idempotent, testé) ; la
  suppression d'un relevé déjà écrit dans Finances exige une confirmation explicite (la transaction reste) et montant/date ne sont plus
  modifiables après écriture ; un plantage entre l'appel Finances et son marqueur laisse `finance:pending`, réconcilié automatiquement
  (idempotent, droits actuels de l'auteur, abandon audité).
- Les automatisations Homelab (service/hôte → action) restent dans leur moteur historique (périmètre technique complet uniquement).
- Grocy/Mealie qualifiés sur images officielles (voir ci-dessus) ; un seul foyer peut lier l'instance Grocy/Mealie (409 sinon) ;
  disponibilité des ingrédients = présence en stock (pas de comparaison de quantités/unités).
- **Maison & énergie non qualifiée sur un Home Assistant réel** (tests = simulateur) : forme exacte de `/api/history/period`
  (minimal_response) et unités à confirmer ; l'historique REST d'un capteur très bavard peut être lourd (cache 60 s) ; jours
  calculés à l'heure du serveur ; pas de notification d'alerte (à brancher via l'automatisation) ; les pièces proposées sont
  déduites du nom (REST ne donne pas les zones HA).
- BonApp : audit des fonctionnalités à reprendre **non fait** (non réutilisé pour l'instant) ; ne pas supprimer BonApp.
- Sauvegarde : mot de passe de la planification conservé chiffré avec le trousseau (compromis documenté) ; archives non
  répliquées hors serveur (télécharger régulièrement) ; la restauration ferme toutes les sessions.
- Données financières archivées (`/data/finance-archive`) : récupération manuelle par un administrateur ; pas encore de
  « ré-attacher à un compte » depuis l'UI ; `finance_goals`/`finance_schedule_meta` ne sont pas purgés à l'archivage.
- Organisation : les tâches/projets d'un espace privé supprimé restent en base, inaccessibles (pas de purge automatique) ;
  les rappels (`remind_days`) sont stockés mais pas encore diffusés en notification.
- Actifs : pas de purge des actifs d'un espace privé supprimé ; un relevé publié dans Finances reste « pending » si le
  processus s'arrête entre l'appel et l'écriture du marqueur (vérifier dans Finances) ; la transaction Finances n'est ni
  modifiée ni supprimée avec le relevé ; `loanGoalId` accepté par l'API mais non exposé dans l'UI ; non branché au calendrier
  Organisation (`assetDues` prêt, l'appelant doit filtrer par `canAccessSpace`) ; captures `docs/demo/` non régénérées.
- Caméra iPhone : exige HTTPS (Safari) ; scanner testé en saisie manuelle et rendu, pas sur appareil réel.
- Images Docker : construites par la CI uniquement ; migrations 004–009 additives, sauvegarder avant déploiement ;
  `AGENT_KEY` requis ; le worker financier embarque better-sqlite3 compilé sous Alpine.
- Comptes hérités `tech_scope='all'` conservés ; l'admin serveur reste tout-puissant (accès fichiers).
- Moteur Actual : « revenus » d'Actual inclut les soldes initiaux (nos indicateurs les excluent) ; budgets par catégorie
  restent ceux d'Actual (report de solde inclus côté moteur, non affiché comme « à budgéter »).

## Derniers commits significatifs
- `b9df4a8`/`b198521` L1-B ; `fix(L1-B)` états/automatisations ; `feat(L1-C)` coffre ; `feat(L1-D)` agent ;
  `feat` foyers + design system ; `feat(finance)` moteur Actual isolé (voir `git log`).

## Beta 2.0.0-beta.1 — état de livraison
Installation `--proxy-network` (NPM en conteneur), digests Grocy/Mealie épinglés, CHANGELOG.md (versions des composants), galerie finale (152 captures) régénérée et
relue. Tag posé seulement après CI verte du commit final ; fusion dans `main` et déploiement : non faits (autorisation requise).

## 2.0.0-beta.2 — anomalie de recette AdGuard Home (corrigée)
Connecteur réécrit en HTTP Basic sans état (la session en cache masquait les identifiants modifiés et n'était pas rejouée sur 401 ; la réponse « OK » en texte brut de la bascule de
protection était lue comme du JSON) ; champs nettoyés, formulaire sans autofill, exemples d'adresses retirés de `.env.example`. Qualifié sur instance AdGuard Home **réelle** (local + job CI `adguard`).
Digest de l'image AdGuard Home figé (CI). Reste : recette sur l'AdGuard du PO (voir « Travaux restants — lot correctif suivant »).

## Travaux restants — lot correctif suivant (inscrits, non engagés)
La recette réelle se poursuit pour consolider les anomalies ; ces travaux ne sont **pas** commencés (décision PO du 2026-11-29) et seront traités ensemble après la recette.
1. **Authentification NPM et WireGuard — audit** : `integrations/npm.ts` garde un jeton jusqu'à expiration sans l'invalider quand l'identifiant, le secret ou l'URL changent (pas de nouvelle connexion sur 401) ;
   `integrations/wireguard.ts` garde une session en cache (reconnexion sur 401 seulement pour les pairs, non invalidée au changement de mot de passe/URL). Même classe de défaut qu'AdGuard Home (corrigé en 2.0.0-beta.2) :
   reproduire le scénario « identifiants modifiés après un premier appel réussi », corriger (cache lié à identifiant+secret+URL, une reprise sur 401), tests de non-régression, aucun secret dans les journaux,
   qualification sur instances réelles si possible. Tâche suggérée créée dans la session.
2. **Fiabilisation du connecteur Zigbee2MQTT** : l'API HTTP optionnelle repose sur une convention documentée, **non qualifiée sur une instance réelle** (voir `docs/ARCHITECTURE.md`, notes Phase 2/3) ; auditer le connecteur
   (contrat d'API, authentification éventuelle, gestion des erreurs/absences, messages explicites, aucun secret en clair), qualifier sur une vraie instance (image officielle en CI si possible), tests de non-régression.
3. **Correction de la procédure d'initialisation Grocy** : la base de l'image officielle n'est migrée que par la route racine `/` (pas par la page de connexion) ; le job CI `food` contient encore le bloc de diagnostic/remède
   issu de la mise au point (recherche du code de migration, suppression du fichier de base vide, boucles de reconnexion). Réduire l'étape à l'appel de `/` + connexion + extraction de la clé validée contre l'API, retirer le code mort,
   et documenter le piège (démarrage à froid, clé API) dans `docs/INSTALL.md`/`docs/BETA.md` pour l'installation réelle de Grocy.

## Programme 2.0.0-beta.3 (cahier des charges PO du 2026-11-29)
Audit, matrice de couverture (≈ 70 exigences), inventaire des anomalies A-01…A-22, architecture cible, lots et migration : **`docs/B3-AUDIT.md`** (référence unique du programme).
- **B3-00** (audit + archive de recette visuelle de référence, `scripts/recette/capture.mjs`) : fait.
- **B3-01** (P0) : fait — Cockpit honnête (`daff9c1`), comptes financiers sans doublon + gestion complète (`a58fb99`), gestion du foyer (`eec0c64`) ; 23 tests ajoutés (moteur Actual réel pour les comptes).
- **B3-01b** (supervision fiable) : livré (`9197510`) — modèle d'état par ressource, arrêt volontaire, fondations de la topologie dynamique, autorisation des métadonnées, diagnostic + export anonymisé, `docs/RECETTE-INFRA.md`. **Point de contrôle PO** : fiabilité de la supervision.
- **Ordre validé par le PO (2026-11-30)** : B3-02 design system → B3-03 moteur de widgets (commun Accueil + Cockpit) → B3-05 Homelab → B3-04 Finances → B3-06 → B3-07 → B3-08 → B3-09. Branche : `develop/master-dashboard`. Pièces jointes : stockage local chiffré, composant transversal (B3-08).
- **Livraison intermédiaire int.1** : `docs/LIVRAISON-INT1.md` (commit `3ae104c`, procédures de mise à jour/retour/recette). A-18 (P0), A-19, A-22 corrigées (implémenté, testé localement, **qualifié en CI** : runs #103 et #44 verts) ; A-20 → B3-02, A-21 → B3-05 ; A-04, A-05, A-17 ouvertes jusqu'à la recette réelle.
- **B3-02 (point de contrôle graphique)** : système de design `frontend/src/ds/`, six prototypes (Calendrier, Finances, Véhicules, Organisation, Cockpit Homelab, Accueil), A-20 prototypé ; analyse et décisions dans `docs/B3-02-DESIGN.md` ; archive ZIP avant/après avec SHA-256 (`scripts/recette/archive-b302.mjs`). **Arrêt avant généralisation** : validation PO/ChatGPT attendue.
- A-02 : cas du solde initial dupliqué corrigé (`35dc8c6`) ; A-04/A-05 : **ouvertes jusqu'à la recette réelle**.
- Les trois travaux du « lot correctif suivant » (NPM/WireGuard, Zigbee2MQTT, init Grocy) restent inscrits ci-dessus ; Zigbee2MQTT est repris dans B3-05 (qualification MQTT).
- Archive de recette visuelle : générée localement (`scripts/recette/run-local.sh`) et publiée en artefact CI (workflow `Recette visuelle`, run 3 validé) ; dispatch manuel disponible seulement après fusion du workflow dans `main`.
- **B3-03a/b/c (moteur de widgets, 2026-12-19)** — **implémenté** : migration `024_dashboards.sql`, `/api/dashboards` (propriétaire seul, version optimiste → 409, limites 20 tableaux/40 widgets, autorisations revérifiées à l'écriture et à la lecture, migration paresseuse idempotente de `home_layout`/`cockpit_layout` sans toucher aux colonnes historiques), moteur frontend (grille desktop / liste mobile indépendantes, hauteur auto, politiques « vide » afficher/réduire/masquer), éditeur (catalogue, réglages en modale, plusieurs tableaux, aperçu téléphone, annuler/rétablir, alternatives clavier). **Testé localement** : `npm run qualify` (lint, typecheck, build, vitest 342 ok / 5 ignorés), Playwright dashboard (fonctionnel, glisser, axe clair/sombre, clavier). **Qualifié en CI** : voir « Git » du dernier rapport. **Non validé sur infrastructure réelle** (ni Home Assistant/Proxmox réels). B3-03d (Cockpit) non démarré. **Arrêt au point de contrôle B3-03c.**
- **SLO-00 validé (2026-12-19)** : décisions D-01…D-18 dans `docs/life-os/10-DECISIONS-PO.md`. Les archives ZIP ne sont plus versionnées dans Git.
- **SLO-01 fondations sécurité agents (2026-12-19)** — **implémenté + testé localement** : migration 025, `engines/agents/gateway.ts`, 11 tests négatifs ; aucune route/UI/IA. **SLO-03** : protocole seul (`docs/life-os/13-…`), aucune installation ni consommation. Détails : `docs/life-os/14-SLO-01-FONDATIONS-SECURITE.md`.
- **Revue PO du 2026-12-19** : SLO-01 durci (approbation obligatoire, usage unique atomique, action exacte, journal append-only ; 28 tests dont concurrence réelle sur 8 connexions SQLite ; migration 026) ; contraste AA des boutons primaires (clair/sombre, 6 accents, repos/survol/focus) ; accolade CSS en trop de B3-02 supprimée (+ test) ; widget « Actions rapides » : état vide explicite ; archive de recette v2 avec comparatifs avant/après ; protocole SLO-03 complété (étape 1 à fournisseurs simulés, 0 €). B3-03d non commencé.
- **B3-03c corrections graphiques + B3-03d Cockpit sur le moteur (2026-12-19)** — **implémenté** : (1) densité : hauteurs `auto` par défaut (la migration n'écrit plus de hauteur que si l'utilisateur en avait choisi une), plus de plancher de format sur les cartes automatiques, menus « Hauteur selon le contenu » et « Ajuster toutes les hauteurs au contenu », aucune coordonnée existante modifiée ; (2) « Premiers pas » compact, repliable, masquable durablement, réaffichable dans Réglages → Tableaux de bord, widget `setup-checklist` (carte de repli au-dessus d'un tableau par défaut qui n'en a pas) ; (3) dispositions par défaut limitées aux widgets utilisables (profils nouveau / Carla / opérateur / administrateur testés), motifs `type_unavailable` / `module_disabled` / `resource_unavailable`, carte bloquée compacte avec « Retirer », `alerts` réservé au périmètre technique complet ; (4) mobile : barre d'édition (« Ajouter » + « Terminer » jamais séparés à 320/375/390/430), champs de création/catalogue sur le design system ; (5) modèles de tableaux Ma journée / Finances / Homelab / Foyer (Sport, Objectifs, Équipage, Maison reportés : aucun widget) ; (6) Cockpit : 7 widgets `cockpit-*`, migration de l'ancienne disposition sans perte ; (7) corrections trouvées en recette : boucle de rendu infinie des cartes masquées quand elles sont vides (une carte remontée hors écran annonçait « non vide » avant d'avoir parlé), cartes sous une carte masquée qui gardaient sa place (`compactRows`, affichage seulement). **Testé localement** : `npm run qualify` (lint, typecheck, build, vitest 403 ok / 5 ignorés = `adguard-real.test.ts`, opt-in contre un vrai AdGuard), Playwright 75 ok / 5 ignorés (`visual.spec.ts`, opt-in `VISUAL=1`), dont permissions par profil, conservation des dispositions, concurrence/idempotence. **Qualifié en CI** : voir « Git » du dernier rapport. **Non validé** : infrastructure réelle (données synthétiques), iOS/Safari réel, clavier virtuel réel. **Complément de recette B3-03d (même jour)** : (a) densité du Cockpit — analyse carte par carte (`scripts/recette/cockpit-density.mjs`) : l'écart venait d'une carte Conteneurs de 712 px seule sur la moitié de sa rangée, d'Alertes (208 px) à côté d'Activité (320 px) et de lignes de conteneurs sur deux lignes ; disposition par défaut revue (État global 7 | Alertes 5, Services | Ressources, Conteneurs | Activité, une rangée n'a deux cartes que si les deux existent), une ligne par conteneur (l'image reste en format détaillé), limites par défaut 5 conteneurs / 6 événements, raisons du statut sur une seule ligne ; aucune taille de texte ni zone tactile réduite ; (b) confidentialité de bout en bout — `tests/permissions-cockpit.test.ts` (10 tests : API, compteurs, WebSocket persistant, changement de droits pendant la session avec et sans révocation, tableaux de bord, modèles, graphiques/historique fermés) et recette servie par le **vrai backend** (`scripts/recette/backend-synthetic.ts` + simulateur Prometheus) au lieu de données injectées dans le navigateur. **Arrêt obligatoire avant B3-05.** Doc : `docs/B3-03-WIDGETS.md`.

## Lot B3-05 Homelab (autorisé par le PO le 2026-12-19) — arrêt au point de contrôle B3-05b
- **B3-03 ajustements** (`24077c3`) — implémenté, testé localement : 5 conteneurs / 6 événements par défaut + « Tout voir », critiques avant avertissements, accords français, Homelab masqué sans droit technique (`TechGuard`), permission « alertes des ressources autorisées » (migration 027, désactivée par défaut, textes neutres, filtrage serveur), test E2E de masquage des compteurs.
- **B3-05 audit** : `docs/B3-05-AUDIT.md`.
- **B3-05a** (`d144c28`) — topologie dynamique (migration 028), découverte avec validation, piles Compose, doublons fusionnables, graphe interactif + hiérarchie téléphone, fiche par ressource. Registre historique = jeu de migration seulement.
- **B3-05b** (`27e9561`) — historiques Prometheus (1 h → 30 j, comparaison, fraîcheur réelle), fiches Docker/Proxmox, journaux masqués, espace récupérable (estimation), 9 widgets de supervision.
- **B3-05c / B3-05d** : conception (`docs/B3-05C-INCIDENTS.md`, `docs/B3-05D-ADMINISTRATION.md`), puis réalisées après autorisation du PO du 2026-12-20 (voir ci-dessous).
- **Recette** : infrastructure synthétique réaliste servie par les vraies routes (`scripts/recette/backend-synthetic-infra.ts`, scénarios fonctionnel / dégradé / panne hyperviseur / NAS en panne / données anciennes / erreurs de connexion, installation vide, profils administrateur / opérateur / lecteur restreint), archive `scripts/recette/build-archive-b305.sh`. Défauts trouvés et corrigés à la revue des captures : bandeau de propositions envahissant, propositions affichées « hors ligne », arrêt volontaire compté comme problème, texte des courbes illisible en tiroir, unités en anglais, bandeau d'alerte non rouge pour une alerte critique, carte rouge pour un arrêt volontaire.
- **Non qualifié** : aucune qualification sur l'infrastructure réelle ; Proxmox / agent Docker / Prometheus simulés. Arrêt au point de contrôle B3-05b respecté (archive v1).

## Lot B3-05 Homelab — suite autorisée le 2026-12-20 (L1 → L6) — arrêt au prochain point de contrôle Homelab complet
- **L1** (`59f1016`) — étude de réutilisation (`docs/B3-05E-REUTILISATION.md`), audit des métriques et des unités (simulateur Prometheus conscient de la requête, unités IEC), cache partagé `engines/sharedCache.ts` pour `/containers/usage` et `/containers/:id/detail` (autorisation avant le cache, filtrage après : aucune fuite entre comptes).
- **L2** — Cockpit : « 4/4 opérationnelles · 1 arrêt volontaire », pas de « 0/12 » quand l'état réel est inconnu, bande compacte des machines arrêtées, distinction panne / mesure indisponible / mesure périmée (`lib/tally.ts`).
- **L3** (`0f01169`) — topologie sur `@xyflow/react` + `@dagrejs/dagre` (logos `simple-icons`, icônes `@mdi/js`), positions mémorisées, recherche avec centrage, filtres état/technologie, propagation d'incident, zoom sémantique, plein écran, repli ; fiche pleine page `/infrastructure/:id` (sections selon la nature).
- **L4** (`3a6b4b2`, migrations 029–031) — incidents groupés avec cause probable (hypothèse tant que non confirmée), Uptime Kuma multi-instances (vue interne / indépendante), désaccord de sondes, disponibilité, acquittement, une seule notification par incident, ressources impactées non mesurables (jamais déclarées en panne), page `/incidents`, 3 widgets.
- **L5** (`14e55e8`, migration 030) — centre d'administration `/administration/centre`, protections obligatoires calculées + protections de l'administrateur, permissions dédiées (`logs.view`, `proxmox.actions`), actions Proxmox désactivées par défaut, historique des changements. Voir `docs/B3-05D-ADMINISTRATION.md`.
- **L6** — recette étendue (`scripts/recette/b305-extended.mjs`, mode `RECETTE_INFRA=large` ~570 ressources, simulateurs Kuma ×2), archive v2, mesures avant/après.
- **Non qualifié** : toujours aucune qualification sur l'infrastructure réelle (Proxmox, agent Docker, Prometheus, Kuma, AdGuard simulés ou non joints). Les actions d'administration n'ont été exercées que sur des ressources synthétiques jetables.

## Stabilisation avant mise à jour de l'infrastructure réelle (mission du 2026-12-20) — livraison `2.0.0-beta.3-int.2`
- **S1 P0 protection de Squale** (`e2a8304`) — implémenté, testé localement (vitest 16 + agent réel contre un vrai démon Docker : 8/8), **qualifié en CI** (étape 6 « Installation qualification » : agent réel + 3 installations Compose réelles, sur `e2a8304`). Verdict d'audit : 4 faiblesses **réelles** (pas seulement le simulateur) ; `docs/PROTECTION-DE-SQUALE.md`.
- **S2 P0 fiabilité** — cause exacte : le banc modifiait l'objet lu au démarrage tandis qu'un `refreshSnapshot()` déclenché par une action le remplaçait par les données des intégrations vivantes (deux objets divergents). Corrigé : un seul monde installé, `ensureScenario` (scénario, comptes, états, fraîcheur < 20 s, arrêts volontaires, incidents, sondes Kuma, mode de protection), concurrence des collecteurs (numéros de séquence, `staleDiscardCount`, `newest()` côté navigateur). Recette : 12/12 · 4/4 · 1 arrêt volontaire, 28 contrôles.
- **S3 finitions** — titres de graphiques, mesures instantanées absentes expliquées, filtres de topologie dédoublés supprimés, messages techniques traduits, « ressources touchées par ricochet », états de chargement/erreur jamais lus comme « aucun incident » (widgets Incidents, sondes, favoris).
- **S4 capacité** — `docs/CAPACITE.md` : classements CPU/mémoire (cAdvisor sinon agent), disques 30 j, saturation avec fourchette/confiance/historique minimum, seuils configurables, tendance anormale ; stockage par conteneur **non mesurable** (prérequis documenté). 6 + 3 tests.
- **S5 livraison** — `docs/LIVRAISON-INT2.md`, `scripts/preflight.sh`, `scripts/bootstrap-update.sh` (depuis la bêta 2, `update.sh` sans `--rev`), `tests/update-from-beta2.test.ts` (6), `scripts/qualify/bootstrap-guards.sh` (19/19 en local), `scripts/qualify/update-from-beta2.sh` (CI étape 7, mise à jour réelle bêta 2 → cible → retour → mise à jour).
- **Constat de qualification** : la mise à jour réelle depuis la bêta 2 en CI (étape 7) a trouvé un défaut de `update.sh` (agent Docker non attendu au contrôle initial → mise à jour impossible avec l'agent, y compris dans la bêta 2) ; corrigé. Un test de glisser-déposer instable (1/12 sous charge) a été stabilisé sans le désactiver. « Aucun conteneur remonté » n'est plus présenté comme rassurant.
- **Non qualifié** : infrastructure réelle de l'utilisateur ; rien n'a été lancé chez lui.

## B3-05e v3 — nuit du 2026-12-21 au 22 (synthétique uniquement)
- **Réalisé** : topologie du quotidien, graphiques Recharts comparables (réseau, disques, stockage), couches de stockage, cohérence entre pages (4 écarts de l'archive v2 : cause et correction dans `docs/B3-05E-LIVRAISON.md` §10), protections (hôte, recréation, perte d'intégration), mesures navigateur et backend, doctrine « réutilisation prioritaire » dans `CLAUDE.md`, procédure de recette réelle `docs/RECETTE-REELLE.md`.
- **Qualification** : voir `docs/SESSION-NUIT-HOMELAB.md` (CI par commit). Rien n'est validé sur l'infrastructure réelle.
- **Reprise** : `docs/SESSION-NUIT-HOMELAB.md` (prochaine action précise) ; décisions à prendre : `docs/DECISIONS-EN-ATTENTE.md`.

## V4.1 (23/12) — Réalisé / Qualification / Git / Blocages / Suite
- **Réalisé** : topologie (3 dispositions, navigation, recherche centrée, pleine largeur), centre de notifications corrigé, migration 037 + planification (arrêts récurrents), correction d’une fuite `replacedBy` pour comptes restreints, revue graphique 7 résolutions, cache des fuseaux, test de mise à jour depuis 3467598 et de retour arrière.
- **Qualification** : voir CI de la dernière révision ; local : e2e 154 passés, vitest ciblés verts. Retour arrière réel (script) non exécuté : démontré par test (archive d’avant mise à jour valide ; code V3 sur base migrée ne perd rien ; seules les données créées après la mise à jour — plannings — sont ignorées).
- **Blocages** : rien de déployé ni validé sur l’infrastructure réelle ; agent Docker / CPU / mémoire non mesurés.
- **Suite** : installer la révision, dérouler `RECETTE-REELLE.md` points 23–28 ; décider des changements réels de configuration avec le PO.
