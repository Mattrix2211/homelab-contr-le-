# Master Dashboard — suivi d'avancement

Unique fichier de suivi (état réel, pas d'estimation en %). Dernière mise à jour : 2026-11-27.
Distinction utilisée : **implémenté** (code), **testé** (tests automatisés exécutés), **qualifié réel** (validé sur
l'intégration réelle). Rien ci-dessous n'est encore qualifié sur l'infrastructure réelle du foyer.

## Terminé (implémenté + testé en CI/local)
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
  jalons, budget et avancement, widget d'accueil ; espaces privé/commun ; testé (8 cas). **Calendrier Apple (CalDAV) : non
  fait** — prochaine tranche (lecture d'abord).
- **Véhicules / Animaux / Immobilier** : un seul moteur « actifs » (`engines/assets.ts`, migration 012, `/api/assets`), accès par
  `canAccessSpace` avec le module du type d'actif ; métriques (consommation, coût/km, TCO, poids/tendance, rendement brut,
  trésorerie nette), échéances (`assetDues` pour le calendrier Organisation), écriture optionnelle et idempotente dans
  Finances ; UI mobile/clair/sombre ; testé (`tests/assets.test.ts`, 15 cas) ; seed et captures de démo (non régénérées).
- **Maison & énergie** (module `home`, au-dessus de l'intégration Home Assistant existante) : sélection graphique des entités
  (pièce, nom, « pilotable »), tableau de bord par pièce (indisponible / ancien / introuvable affichés honnêtement), commandes
  limitées à une liste fermée (lumières, prises, volets, scènes, consigne 5–30 °C) et aux entités autorisées, toutes auditées ;
  énergie (compteur kWh avec remises à zéro ou puissance W intégrée, tarif simple/heures creuses, aujourd'hui/mois/30 j + coût,
  graphique) ; règles d'alerte de seuil (`evaluateHomeAlerts`, `homeSignals` pour l'automatisation, sans notification) ;
  un seul foyer peut lier Home Assistant (409 `home_engine_in_use`). Testé contre le simulateur `scripts/demo/fake-ha.mjs`.
- **Galerie** : `docs/demo/` (captures réelles desktop/iPhone × sombre/clair) régénérable : `scripts/demo/seed.mjs` puis
  `scripts/demo/shots.mjs` (données fictives).

## Qualification (réellement exécutée)
- `npm run qualify` : lint, typecheck (backend, frontend, agent, finance-worker), build, vitest (voir dernier run CI) dont :
  backup/restore (chiffrement, altération, mauvais mot de passe, restauration simulée au boot), cycle de vie, finance
  (moteur Actual **réel**), alimentation (contre simulateurs Grocy/Mealie), foyers/authz.
- **Actual Budget** : qualifié en réel (local, sans serveur de sync). **Grocy / Mealie : NON qualifiés en réel** — contrats
  implémentés d'après les API documentées et testés contre `scripts/demo/fake-food.mjs` (simulateur). À valider sur de vraies
  instances (versions visées : Grocy 4.x, Mealie 2.x ; route de planning v2 avec repli v1).
- Captures : parcours réels dans Chromium (desktop 1280×800, iPhone 390×844 @2x) contre le vrai backend ; défauts trouvés
  et corrigés grâce à elles (axes des graphiques, indicateur « à budgéter » trompeur, onglets tronqués, lignes de stock mobiles).

## En cours / Prochaines tâches (ordre)
1. Organisation : calendrier Apple (CalDAV — lecture d'abord), rappels poussés (notifications), vue calendrier.
2. Maison et énergie (Home Assistant : sélection graphique d'entités, consommation, coûts), puis Immobilier, Véhicules, Animaux.
3. Automatisations transversales (stock bas → courses, péremption, échéances, dépassement de budget) sur le moteur existant.
4. Qualification globale ; recette sur instances Grocy/Mealie réelles ; audit BonApp (fonctionnalités à reprendre, batch cooking).
5. Finances : règles par montant, catégorisation en lot, export, transactions fractionnées, rapprochement.
6. Alimentation : unités/conversions de quantités, lots multiples, import de recettes, nutrition, Open Food Facts (nom produit).

## Blocages
Aucun.

## Risques résiduels
- **Grocy/Mealie non qualifiés en réel** (voir ci-dessus) ; un seul foyer peut lier l'instance Grocy/Mealie (409 sinon) ;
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
