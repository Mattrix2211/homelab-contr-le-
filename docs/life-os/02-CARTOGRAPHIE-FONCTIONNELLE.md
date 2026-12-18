# 02 — Cartographie fonctionnelle cible

Base : modules de `develop/master-dashboard` (`config/modules.ts`, `pages/`). Couverture = **[F] code présent** ; l'écart est une **[R]**.

| Domaine | Couverture actuelle [F] | Écart principal | Source de vérité des données [R] |
|---|---|---|---|
| Finances perso/communes | Module `finance` (Actual Budget via `finance-worker`, comptes, budgets, récurrents, objectifs, règles) | Patrimoine global, crédits (partiel via `property`), transactions fractionnées/rapprochement (PROGRESS) | Actual Budget (moteur) + `property`/`assets` |
| Budgets, patrimoine, crédits, abonnements | Budgets : Actual ; crédit : `property` ; abonnements : **`implemented:false`** | Module Abonnements & contrats | Squale (table contrats) + Actual pour les écritures |
| Organisation, calendrier, tâches, routines | `organization` (tâches, récurrences, projets, jalons), `calendar` (CalDAV lecture) | CalDAV écriture, rappels poussés, routines | **Service transversal** calendrier/tâches |
| Alimentation, recettes, menus, courses | `food` (Grocy stocks/courses, Mealie recettes/planning) | Ratio portions, nutrition, planificateur équilibré | Grocy + Mealie (jamais copiés) |
| Sport, entraînements, compétitions | **Aucune** (GarminIA, application distincte) | Module Sport complet | Squale `sport_*` alimenté par Garmin (04) |
| Sommeil, récupération, habitudes | **Aucune** | Module Santé/Récupération + habitudes | Squale `wellness_*` (Garmin) ; habitudes = service transversal |
| Carrière, formation, préparation OSM | **Aucune** | Module Carrière (objectifs, révisions, échéances) | Squale + service documents |
| Projets informatiques personnels | `organization` (projets/jalons) | Lien dépôts/CI, suivi des lots | `organization` (étendu) |
| Maison, énergie, domotique | `home` (HA : pièces, températures, énergie ; **non qualifié en réel**) | Qualification HA réelle ; alertes de seuil | Home Assistant |
| Homelab et administration | Module Homelab complet (supervision, actions, sauvegardes) | Permissions graphiques par ressource, B3-05 | Squale monitoring |
| Immobilier, véhicules, animaux | `property`, `vehicles`, `pets` (échéances, coûts, historiques) | Rappels poussés | Squale |
| Vacances, voyages, loisirs | **Aucune** | Module Voyages (itinéraires, budgets, réservations) | Squale + calendrier + finance (budget voyage) |
| Organisation familiale | Foyers, membres, espaces, niveaux par module | Rôles (parent/enfant), tâches partagées | `households` |
| Documentation et connaissances | **Aucune** | Service documents + recherche | **Service transversal** documents |
| Objectifs de vie court/moyen/long | `finance_goals` seulement | Service objectifs transversal (liens vers tâches, finances, sport) | **Service transversal** objectifs |

## Services transversaux (une seule implémentation, tous les modules et agents les consomment)
| Service | État | Principe anti-duplication |
|---|---|---|
| Calendrier | existant (CalDAV lecture) | Les modules **publient des échéances** (`assetDues` est déjà prévu) ; pas de calendrier par module |
| Tâches | existant (`organization`) | Un agent crée une tâche via ce service, jamais une table privée |
| Notifications | existant (`userNotify`) | Un seul canal, filtré par utilisateur ; les agents notifient *via* lui |
| Objectifs | **à créer** (migration additive) | Un objectif = `{espace, domaine, mesure, échéance}` + liens ; les modules fournissent les mesures |
| Documents | **à créer** | Stockage local + index FTS5 ; propriété par espace ; **c'est la « mémoire longue » des agents** |

Règles : (1) un concept = un propriétaire ; (2) les moteurs externes restent maîtres (Actual, Grocy, Mealie, HA) ; (3) toute table métier porte `space_id` et passe par `canAccessSpace` ; (4) les agents n'ont aucune table métier propre : ils appellent les services.

**[M]** Priorité réelle des domaines selon le PO, et modèle de données Sport cible (voir D-05).
