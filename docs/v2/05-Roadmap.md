# 05 — Roadmap, backlog et migration

Les estimations de charge sont dans 17-Backlog-L1.md ; elles ne constituent pas un calendrier engagé. Les lots sont verticaux, livrables et réversibles. Ne pas développer tous les modules en parallèle.

| Lot | Livrables | Porte de sortie |
|---|---|---|
| L0 Audit | inventaire dépôt, branches, tests, dépendances, sécurité, BonApp/Grocy/Mealie | rapport factuel et décisions PO |
| L1 Socle | baseline, permissions, secrets, agent, reprise, shell et fiabilité | CORE-01/02/03/06 + régression Homelab |
| L2 Connecteurs | registre, formulaires, health et sync ; réutiliser secrets/reprise qualifiés en L1 | CORE-04/05/07 + tests d'échec |
| L3 Finances | POC Actual, transactions, budget, abonnements, prévisions | FIN-01 à 05, import et accès privés |
| L4 Alimentation | POC BonApp, stocks, scanner, menus, courses | FOOD-01 à 05, preuve anti-doublon |
| L5 Organisation | tâches, projets, calendrier Apple | ORG-01 à 03, récurrences et droits |
| L6 Maison/patrimoine | énergie, immobilier, véhicules, animaux | HOME-01, PROP-01, CAR-01, PET-01 |
| L7 Automatisation | règles transversales et exploitation | AUTO-01/02, simulation, journal, sécurité |
| L8 Options | sport/santé, IA, photos si besoin réel | arbitrage distinct et étude des données sensibles |

## Backlog et migration

Le backlog ordonné, les sous-lots et leurs critères sont définis uniquement dans [17-Backlog-L1.md](17-Backlog-L1.md). Les actions AUD historiques sont closes dans la limite des preuves de [20](20-Baseline-Branches.md). La migration et son rollback sont définis dans [14](14-Migration.md).

## Definition of Ready
Exigence identifiée, parcours, critères testables, source de vérité, dépendances, permissions, maquette si nécessaire, risque et plan de tests connus.


> Édition consolidée du 26 novembre 2026. Spécification cible, non déclaration de fonctionnalités livrées. Statut des décisions : [07-Decisions.md](07-Decisions.md). Preuves et limites : [20-Baseline-Branches.md](20-Baseline-Branches.md).

## Consolidation L0-B

L0-B livré pour validation ; L1 non engagé. Ordre et charges de référence : 17-Backlog-L1.md. Le renommage GitHub et la création develop/master-dashboard sont différés jusqu’à validation ; identité Master Dashboard déjà adoptée dans le référentiel.
