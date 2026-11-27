# 01 — PRD : Product Requirements Document

## Vision
Master Dashboard est le cockpit auto-hébergé du foyer. Il permet de surveiller, comprendre, organiser et agir depuis une interface unique, sans connaissances techniques pour l'usage quotidien. Il reprend HomeLab Control Center sans perdre ses capacités existantes. Les outils spécialisés restent invisibles lors des parcours courants et accessibles directement aux administrateurs pour les opérations avancées.

## Utilisateurs
- Membre du foyer : finances autorisées, alimentation, agenda, projets, tâches, maison, animaux et véhicules.
- Administrateur du foyer : configuration des modules, espaces partagés, intégrations et sauvegardes.
- Opérateur technique : supervision et actions Homelab explicitement autorisées. Ce rôle ne donne pas automatiquement accès aux finances privées.

## Périmètre
| Domaine | Fonctions | Priorité |
|---|---|---|
| Socle | comptes, espaces, permissions, paramètres, accueil, recherche, notifications, PWA | P0 |
| Homelab | préserver l'existant : Docker, Proxmox, TrueNAS, réseau, monitoring, alertes | P0 |
| Finances | comptes, transactions, enveloppes, budgets communs/personnels, prévisions, crédits, abonnements | P1 |
| Alimentation | stocks, codes-barres, péremptions, recettes, menus, courses | P1 |
| Organisation | calendrier Apple, tâches, rappels, récurrences, projets | P1 |
| Maison | Home Assistant, énergie, consommation, commandes autorisées | P2 |
| Patrimoine | biens immobiliers, loyers, charges, travaux, fiscalité estimative | P2 |
| Véhicules | entretien, carburant, kilométrage, assurance et échéances | P2 |
| Animaux | profils, poids, soins, rappels, dépenses, stock alimentaire | P2 |
| Automatisations | règles intermodules, historique, simulation | P2 |
| Sport et santé | étude ultérieure, option désactivée par défaut, accès privé | P3 |
| Assistant IA | option ultérieure, aucun accès implicite aux données | P3 |

Hors périmètre initial : Paperless-ngx, HomeBox, Vikunja, LubeLogger, Node-RED, Immich (reporté jusqu'à disponibilité du NAS), nouveaux services sans bénéfice démontré. Pas de coffre documentaire généraliste ; pièces jointes ciblées facultatives.

## Principes produit
- Design unique : aucun parcours métier ordinaire dans une iframe ou une interface tierce.
- No-code : configuration graphique après bootstrap technique minimal ; aucune modification manuelle de YAML ou .env pour l'usage courant.
- Réutilisation : préférer API/SDK existants, ne pas maintenir des forks complets.
- Modularité : désactiver un module sans effacer ses données ni bloquer le reste.
- Local-first : stockage et traitement locaux lorsque possible ; dépendances cloud clairement signalées.
- Utilité quotidienne : accueil orienté actions et échéances, pas uniquement statistiques.

## Objectifs mesurables proposés
- 100 % des parcours critiques spécifiés réalisables via interface graphique après installation.
- Aucun accès croisé non autorisé dans les tests de permissions.
- Aucun double mouvement de stock ou double import bancaire lors d'un rejeu testé.
- Accès à une action quotidienne en trois interactions au maximum depuis l'accueil (hors authentification/confirmation de sécurité).
- Toute intégration indisponible affiche un état explicite et la date de dernière synchronisation ; les autres modules restent utilisables.
- Préserver les parcours Homelab existants recensés à l'audit.

## Parcours de référence
1. Consulter le budget restant, enregistrer une dépense commune, associer une catégorie et vérifier la prévision.
2. Scanner un achat, rapprocher une ligne de courses, enregistrer une seule réception, consulter les aliments à utiliser en priorité.
3. Planifier un repas, consulter les ingrédients manquants, les ajouter aux courses sans dupliquer.
4. Créer un projet déménagement avec budget, échéances, tâches et responsables ; retrouver les événements dans l'agenda.
5. Recevoir un rappel d'entretien automobile ou de soin animal, marquer réalisé, calculer la prochaine échéance.
6. Diagnostiquer un service Homelab indisponible sans exposer les commandes techniques au membre du foyer.


> Édition consolidée du 26 novembre 2026. Spécification cible, non déclaration de fonctionnalités livrées. Statut des décisions : [07-Decisions.md](07-Decisions.md). Preuves et limites : [20-Baseline-Branches.md](20-Baseline-Branches.md).
