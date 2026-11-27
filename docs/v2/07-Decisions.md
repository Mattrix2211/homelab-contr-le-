# Master Dashboard — registre des décisions

Source normative unique des arbitrages PO. État au 26 novembre 2026.

| ADR | Statut | Décision et limite |
|---|---|---|
| ADR-01 | Validé sous qualification | React, Express, SQLite ; monolithe modulaire. Pas de refonte globale ni de microservices généralisés |
| ADR-02 | Candidat prioritaire | Actual Budget ; validation définitive après POC isolation/SDK/import ; banque française non présumée |
| ADR-03 | Validé | Cible alimentaire B : absorption progressive de BonApp, Grocy et Mealie conservés ; A coexistence transitoire ; C reportée, aucun nouveau moteur de stocks |
| ADR-04 | Partiellement validé | Liste de courses canonique unique ; moteur Mealie ou Grocy à arbitrer après POC |
| ADR-05 | Validé sous qualification | Apple CalDAV lecture d'abord ; écriture après preuve récurrences/partage/conflits |
| ADR-06 | Validé | Agent Docker isolé ; catalogue de connexion avant toute installation graphique de services |
| ADR-07 | Validé | MK Design System partagé ; reprendre logique et tests, adapter les vues ; aucun thème/navigation/configuration externe autonome |
| ADR-08 | Validé | Secrets chiffrés, rotation de clés, sauvegarde et restauration ; détail opérationnel à qualifier |
| ADR-09 | Validé, exécution différée | Nom officiel Master Dashboard ; dépôt prévu `Mattrix2211/master-dashboard`, sans perte d'historique ; branche future `develop/master-dashboard`. Aucun renommage/création exécuté |
| ADR-10 | Validé | Espaces personnel, foyer, technique ; autorisations techniques indépendantes du métier ; limites administrateur physique explicitées dans 13-Menaces |

## Arbitrages encore nécessaires

| ID | Arbitrage / information attendue | Bloque |
|---|---|---|
| PO-01 | Approbation du présent rapport et du périmètre L1 | Engagement L1 et toute modification structurelle |
| PO-02 | Confirmation du commit déployé et de la baseline de consolidation proposée | Bascule et validation de non-régression |
| PO-03 | Validation du moment de renommage GitHub et création de branche, avec inventaire consommateurs | Exécution du renommage ; nom cible déjà décidé |
| PO-04 | Moteur canonique de liste de courses après POC | Écritures courses définitives |
| PO-05 | Validation définitive Actual, séparation des budgets et mode d'import initial | L3 ; pas le socle |
| PO-06 | Calendriers privés/partagés et autorisation d'écriture après POC | Connecteur Apple en écriture |
| PO-07 | Attribution initiale des rôles, membres et règles de partage | Provisionnement réel ; modèle de séparation déjà acté |
| PO-08 | Hôte cible, versions externes et ressources disponibles | Qualification Linux et dimensionnement |
| PO-09 | Destination/rétention de sauvegarde, gardiens des clés, RPO/RTO | Exploitation et restauration qualifiée |
| PO-10 | Périmètre exact de parité BonApp (incluant batch, habituels, nutrition/IA si utilisés) | Retrait de BonApp seulement ; migration incrémentale possible |
| PO-11 | URL/commit du code personnalisé et droits de réutilisation | Audit de ce code ; autres travaux non bloqués |
| PO-12 | Approbation des bascules et du retrait éventuel de BonApp après preuves | Production et suppression de services |

Ne pas rouvrir les décisions déjà validées : cible B, moteurs Grocy/Mealie, stack, identité visuelle, no-code et nouveau nom sont acquis. Les seuils techniques seront proposés après mesures ; ils ne sont pas inventés dans ce dossier.
