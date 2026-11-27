# Master Dashboard — rapport final L0-B

**26 novembre 2026 — clôture documentaire et qualification partielle, soumises au PO.** Le socle React/Express/SQLite reste viable sans migration technologique justifiée. Onze contrôles SQLite ont réussi sous Node 22 sur Windows. Le passage en usage familial reste conditionné à l'isolation technique, aux permissions par ressource, aux secrets protégés et à une restauration complète qualifiée sous Linux.

## 1. Résultats réellement obtenus

Références Homelab, documentation existante et neuf documents du dossier lus. Comparaison main/développement réalisée sur commits fixés. Copie isolée préparée ; installation sans scripts, typecheck et builds backend/frontend réussis sous Node 24. Binding better-sqlite3 11.10.0 qualifié sous Node 22.23.5 Windows, SQLite 3.49.2 : migrations 001–003, rejeu, utilisateur/préférences fictifs, contrainte FK, rollback, backup en WAL, persistance nouveau processus et restauration avec intégrité/FK/contenu. Voir [preuves et commandes](20-Baseline-Branches.md).

## 2. Tests non exécutés et causes

Docker non disponible dans les chemins testés ; WSL refusé au processus. Linux cible, démarrage HTTP intégré, sécurité dynamique, E2E, BonApp, charge, mobile/accessibilité, POC et reprise complète chiffrée non exécutés. L'échec natif Node 24 reste enregistré ; le succès Node 22 ne l'efface pas. Une sauvegarde DB fictive restaurée ne vaut pas validation de l'exploitation. Toutes les limites sont détaillées dans 20.

## 3. Consolidation des branches

main e748195 et développement a1a9ae8 : six commits d'amélioration à préserver ; arbres main/ancêtre identiques malgré divergence d'historique. Consolidation analysée et préparée, **aucune fusion effectuée**. La version déployée reste à identifier. Renommage prévu du dépôt existant en master-dashboard et future branche develop/master-dashboard après validation PO, sans recréation ni perte d'historique. Voir [plan](14-Migration.md) et [baseline](20-Baseline-Branches.md).

## 4. Architecture cible retenue

Master Dashboard conserve React, Express et SQLite, modules facultatifs et interface commune ; Homelab Control Center demeure son module technique. Agent Docker séparé justifié par l'isolation ; pas de prolifération de services. Alimentation B validée : Grocy stocks, Mealie recettes/menus, absorption progressive de BonApp. A autorisée transitoirement ; C reportée. Autorité liste de courses encore ouverte. Identité visuelle unique, configuration graphique après bootstrap et aucune iframe métier restent des conditions d'acceptation. Décisions dans [07](07-Decisions.md).

## 5. Réutilisation open source

Priorité aux algorithmes, use cases et tests BonApp MIT, puis adaptation des vues au shell MK. Aucun import global de sa stack React 19/Router 7/Tailwind/Radix. Conservation des composants Homelab utiles. Les fonctions et critères de parité sont détaillés dans [18](18-Reutilisation.md), licences dans [16](16-Licences.md). Le code personnalisé stocks/Grocy-Mealie n'est pas identifié ; aucune parité ni licence ne lui est attribuée. Aucun retrait de BonApp avant preuve de parité et accord PO.

## 6. Documentation consolidée et écarts

Le [README](README.md) indexe les neuf documents d'origine consolidés et tous les compléments demandés. La matrice couvre les 28 exigences CORE/LAB/FIN/FOOD/ORG/HOME/PROP/CAR/PET/AUTO et neuf exigences transversales. La majorité des fonctions métier est absente du dépôt Homelab audité ; les fonctions techniques sont réutilisables mais leur qualification et leur cloisonnement sont partiels. Les services externes familiaux non inspectés restent non vérifiables.

## 7. Risques prioritaires et backlog

Avant usage familial : supprimer l'accès socket Docker du backend métier ; autoriser chaque ressource côté serveur, y compris WS/recherche/caches/règles ; chiffrer/masquer les secrets ; durcir TLS, cookies et sorties réseau ; distinguer erreur de connecteur et panne confirmée ; borner polling/actions et prouver restauration. Le modèle de menace explicite que le contrôle physique/root de l'hôte dépasse la protection d'un simple RBAC applicatif. Voir [13](13-Menaces.md) et [10](10-Permissions.md).

L1-A baseline, L1-B droits, L1-C secrets/réseau, L1-D agent, L1-E reprise, L1-F shell, L1-G fiabilité. Puis L2 configuration graphique, L3 finances, L4 alimentation, L5 organisation, L6 modules étendus, L7 règles métier. **L1 estimé à 34–57 jours-personne**, hors réserve de 20–30 %, sous les hypothèses de [17](17-Backlog-L1.md). Pas de calendrier ferme ni de dimensionnement matériel sans mesures.

## 8. Protocoles POC

[19](19-POC.md) décrit Actual (imports/rapprochement/isolation, sans promesse bancaire), Apple CalDAV (lecture, dates/récurrences/partage, écriture distincte) et réception alimentaire (unités/lots/rejeu/concurrence/panne après écriture distante). Charge combinée indicative 11–21 j-p ; environnements fictifs isolés. Aucun POC déclaré réussi par anticipation. En cas d'écriture distante incertaine sans preuve d'idempotence, rapprochement manuel plutôt que rejeu automatique.

## 9. Proposition détaillée L1

Les sept sous-lots de [17](17-Backlog-L1.md) précisent objectifs, exigences, périmètres, dépendances, risques, critères, tests, rollback et livrables. Chaque tranche doit fournir ses propres preuves et un commit explicite après autorisation. Les POC peuvent être étudiés parallèlement en isolation, sans ouvrir une bascule de production. La clôture L1 exige non-régression Homelab signée et preuve Linux ; le présent rapport n'engage pas L1.

## 10. Arbitrages PO restants

La liste de référence exhaustive est [07, PO-01 à PO-12](07-Decisions.md) : validation rapport/périmètre L1 ; baseline déployée ; calendrier du renommage ; moteur liste ; validation Actual ; périmètre Apple/écriture ; attribution des droits ; environnement cible ; politique de sauvegarde/clés/RPO/RTO ; parité BonApp ; références du code personnalisé ; autorisations de bascule/retrait. Distinguer informations manquantes et nouveaux choix : le nom Master Dashboard, la cible alimentaire B et la stack sont déjà décidés.

**Arrêt au livrable L0-B.** Aucun lancement L1, merge main, renommage distant, suppression de service ou changement de production effectué. Le rapport peut être validé avec réserves explicites de qualification cible ; il ne constitue pas une autorisation de mise en production.
