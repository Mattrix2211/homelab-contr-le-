# 06 — Qualification et exploitation

## Tests obligatoires
| Test | Attendu |
|---|---|
| Q-01 CORE-01/LAB-02 | Un membre ne peut lire ni modifier finances privées, secrets ou ressources techniques via URL, API ou WebSocket |
| Q-02 CORE-02 | Désactivation puis réactivation restaure les données ; aucune tâche d'automatisation non autorisée ne persiste |
| Q-03 CORE-04 | Mauvais secret, timeout, URL interdite et service hors ligne affichent une erreur utile sans fuite |
| Q-04 FIN-01/03 | Import répété, virement interne, remboursement et correction : pas de double comptage |
| Q-05 FOOD-02/04/05 | Scan et coche concurrents, timeout après écriture, retry, annulation : stock final exact ou état à rapprocher |
| Q-06 ORG-01/02 | Événement récurrent, heure d'été/hiver, journée entière et édition concurrente préservés |
| Q-07 AUTO-01/02 | Simulation sans effet, cooldown, cycle interdit, droits réévalués à l'exécution |
| Q-08 CORE-06 | Safari iPhone, desktop, clavier, lecteur d'écran, thèmes, zoom et caméra |
| Q-09 LAB-01 | Régression sur tous les parcours recensés à L0 ; actions destructives toujours exclues |
| Q-10 CORE-07 | Restauration depuis sauvegarde sur instance vierge ; intégrations et données rapprochées |
| Q-11 Résilience | Arrêt successif des services externes ; autres modules utilisables et données anciennes signalées |
| Q-12 Performance | Mesurer temps de réponse, RAM, CPU, disque et charge sync sur hôte cible ; seuils à fixer après baseline |

## Stratégie
Tests unitaires des règles, intégration avec SQLite et faux connecteurs, tests contractuels sur versions externes de qualification, tests E2E et visuels. CI : lint, typecheck, build, tests, vérification migrations et dépendances ; commandes exactes établies à l'audit. Ne pas exécuter de tests destructifs sur production. Fixtures fictives, pas de secrets ni relevés personnels dans le dépôt.

## Definition of Done
Critères d'acceptation couverts ; revue indépendante ; tests exécutés et résultats réels documentés ; droits et erreurs vérifiés ; documentation utilisateur et exploitation actualisée ; migration/rollback validés ; aucune anomalie bloquante ; validation PO pour les basculements.

## Exploitation
Tableau état des connecteurs, dernière sync, erreurs et file en attente ; logs structurés sans secrets ; rotation et rétention configurables ; export des diagnostics expurgés. Sauvegarde régulière avec durée de rétention et destination choisies ; objectifs RPO/RTO à valider sur hôte cible. Guide incident : isoler module, suspendre règles, sauvegarder, diagnostiquer, rapprocher, restaurer et documenter.


> Édition consolidée du 26 novembre 2026. Spécification cible, non déclaration de fonctionnalités livrées. Statut des décisions : [07-Decisions.md](07-Decisions.md). Preuves et limites : [20-Baseline-Branches.md](20-Baseline-Branches.md).

## Consolidation L0-B

Résultats réellement exécutés exclusivement dans 20-Baseline-Branches.md ; protocoles non exécutés dans 19-POC.md ; tests attendus par tranche dans 17-Backlog-L1.md. Onze contrôles SQLite Windows réussis ne valent pas qualification Linux, sécurité HTTP ou restauration complète.
