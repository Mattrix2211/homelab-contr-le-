# Squale 2.0.0-beta.3 — LOT B3-00 : audit, couverture du cahier des charges, plan des lots

Audit factuel de l'état réel du dépôt face au cahier des charges « Programme d'évolution v2.0.0-beta.3 » (PO, 2026-11-29).
Rédigé sur le code (`backend/`, `frontend/`, `agent/`, `finance-worker/`, `tests/`, `scripts/`), pas sur la documentation. Statuts : **PRÉSENT** (utilisable, qualifié),
**PARTIEL** (existe mais en deçà de l'exigence), **ABSENT**, **CORRIGÉ** (traité dans B3-01, commits cités). Aucun pourcentage d'avancement n'est avancé.

## 1. Point de départ

| Élément | Valeur |
|---|---|
| Branche | `develop/master-dashboard` (stratégie Git existante et seule branche de poussée autorisée ; le PO demande une branche « dédiée à la prochaine évolution » : **pas de nouvelle branche sans autorisation explicite**, les lots B3 sont des commits identifiables sur cette branche) |
| HEAD à l'audit | `20b2a94` (beta.2 + correctif AdGuard) ; B3-01 : `daff9c1`, `a58fb99`, `eec0c64` |
| Taille | ≈ 19 500 lignes TS/TSX (backend, frontend, agent, worker), 20 migrations SQL, 35 fichiers de tests (250 tests) + 25 e2e |
| CI | 2 workflows verts : qualification (lint, typecheck, build, vitest, e2e, image backend isolée) et installation (install/MAJ/rollback/HTTPS/proxy/agent, Grocy+Mealie officiels, AdGuard officiel) |
| Référentiel | `docs/v2/` (L0–L8 historiques, `05-Roadmap.md`) : les lots B3 s'y rattachent (§ 8) sans effacer leur suivi |

## 2. Cartographie de l'existant

| Domaine | Ce qui existe réellement | Moteur / source de vérité |
|---|---|---|
| Socle | Auth par session (cookie JWT + CSRF), rôles technique viewer/operator/admin, `tech_scope` + `resource_grants`, foyers/espaces privé/commun (`canAccessSpace`), coffre AES-GCM, audit, sauvegardes chiffrées 2 phases, CLI sauvegarde, assistant « Premiers pas », mot de passe, PWA | SQLite (`db/`) |
| Accueil | Grille react-grid-layout (déplacer/redimensionner, ordre mobile distinct, persistance), **8 widgets fixes** (tâches, calendrier, finances, échéances, alertes, homelab, foyer, raccourcis), 1 tableau par utilisateur | `user_preferences` (JSON) |
| Finances | 7 onglets (vue d'ensemble, comptes, budget, récurrents, crédits & épargne, règles, import) ; import CSV (aperçu, détection de doublons par `imported_id`, lots), virements, export CSV, objectifs d'épargne, crédits (synthèse), liaison depuis Véhicules/Animaux/Immobilier | Actual Budget (worker isolé par espace) |
| Alimentation | Stock (ajout/consommation idempotents, journal), courses (ajout manquants, réception en 2 temps), scanner + Open Food Facts (lecture), création de produit, recettes en **lecture**, suggestions, planning, planning→courses, batch cooking | Grocy + Mealie |
| Maison & énergie | Sélection d'entités HA, regroupement par pièce, commandes autorisées, consigne thermostat, énergie (puissance, conso, coût estimé), alertes de seuil | Home Assistant |
| Immobilier / Véhicules / Animaux | Fiches + relevés typés, échéances avec historique/renouvellement, graphiques, lien Finances idempotent (`imported_id`) et réconciliation `finance:pending` | SQLite |
| Organisation | Tâches (récurrence, rappels), projets, jalons | SQLite |
| Calendrier | Calendar Card Pro (4 vues), comptes CalDAV **en lecture**, widgets, agenda interne | CalDAV / SQLite |
| Abonnements & contrats | **Non implémenté** (`implemented:false`) ; la notion existe seulement via « Récurrents » de Finances | — |
| Homelab | Cockpit, Infrastructure, Services, Stockage, Réseau, HA, Supervision, Événements ; 13 intégrations avec formulaires et test ; **topologie codée en dur** (`config/registry.ts` : 3 hôtes, 15 services) ; monitoring 10 s en mémoire, alertes dédupliquées, rollup « System Map » ; agent Docker isolé (HMAC, périmètre obligatoire) ; automatisations service→action ; détection d'anomalies Prometheus | Docker/agent, Proxmox, Prometheus, TrueNAS, AdGuard, NPM, WireGuard, Frigate, Zigbee2MQTT (HTTP), Uptime Kuma |
| Notifications | Centre de notifications, canaux Discord/HA, rappels d'échéance, automatisations transversales (Alimentation/Organisation/Finances) | SQLite |
| Design system | Tokens (clair/sombre/accent/densité), BottomNav, InfoButton, Skeleton/ErrorState/EmptyState, SpaceSelect, `Modal` (ajouté en B3-01) | CSS global |
| Qualité | axe/débordement, 5 références visuelles, galerie 152 captures, qualification réelle Grocy/Mealie/AdGuard (images officielles) | CI |

## 3. Matrice de couverture des exigences

| § | Exigence | Statut | Constat factuel | Lot |
|---|---|---|---|---|
| 3.1 | Squale seule interface (moteurs invisibles) | PARTIEL | Finances : comptes gérables sans Actual (B3-01). Alimentation : emplacements/unités/groupes et recettes obligent à passer par Grocy/Mealie | B3-04, B3-06 |
| 3.2 | Interconnexion, source de vérité, pas de doublon | PARTIEL | Liaison Finances idempotente pour 3 modules ; pas de registre d'échéances commun ni de table de liens | B3-08 |
| 3.3 | Configuration sans code | PARTIEL | Intégrations, modules, thèmes, grille en UI ; topologie Homelab codée en dur ; seuils énergie partiels | B3-03, B3-05 |
| 3.4 | Espaces et permissions | PRÉSENT | `canAccessSpace`, tests de cloisonnement, spaces filtrés ; à étendre aux nouveaux widgets/agrégats | tous |
| 4.1 | Calendrier = référence graphique | PARTIEL | Style non extrait en principes de design system | B3-02 |
| 4.2 | Alléger les pages (modales, plus de formulaires permanents) | PARTIEL | `Modal` créé ; Comptes (B3-01) et Foyer migrés ; reste Véhicules, Animaux, Organisation, Immobilier, Alimentation, Administration… | B3-02 |
| 4.3 | Moins de listes déroulantes (segmentés) | PARTIEL | `.seg` existe, peu utilisé | B3-02 |
| 4.4 | Design system transversal | PARTIEL | Cartes/états/aide présents ; manquent indicateurs, mini-graphiques, menus contextuels, filtres, tableaux, widgets configurables | B3-02/03 |
| 4.5 | Mobile travaillé | PARTIEL | BottomNav, feuilles, grille mobile ; saisie/scanner OK ; pas de revue sur appareil | B3-02, B3-09 |
| 5.1 | Moteur de tableaux de bord | PARTIEL | Drag/resize/persistance OK ; **pas** de catalogue, d'instances multiples, de config par widget, d'aperçu, de duplication, d'affichage conditionnel, de plusieurs tableaux | B3-03 |
| 5.2 | Catalogue (≥ 6 widgets/module, 9 formats) | ABSENT | 8 widgets fixes, 1 format | B3-03 (+ chaque module) |
| 5.3 | Widgets interactifs | PARTIEL | liens/actions limités (alertes) ; tâche à terminer, transaction, plein, poids, commande HA à créer | B3-03 |
| 5.4 | Affichage conditionnel | ABSENT | — | B3-03 |
| 5.5 | Personnalisation par profil | PARTIEL | menu latéral, densité, favoris mobiles, accueil ; pas de page de démarrage ni de tableaux multiples | B3-03 |
| 6.1 | Doublons comptes / gestion complète | **CORRIGÉ** | worker sérialisé, garde serveur par nom, `Idempotency-Key`, boutons désactivés ; renommer/clôturer/rouvrir/supprimer gardés ; rapport de doublons ; 10 tests (réel) | B3-01 (`a58fb99`) |
| 6.2 | Vue d'ensemble | PARTIEL | revenus/dépenses/cash-flow/soldes initiaux et virements exclus OK ; patrimoine net, endettement, comparaisons, prévisions absents | B3-04 |
| 6.3 | Comptes en cartes, types, icônes | PARTIEL | liste simple ; types = budget/épargne | B3-04 |
| 6.4 | Transactions complètes | PARTIEL | création/suppression/virement/catégorie ; pas d'édition complète, ventilation, tags, sélection multiple, rapprochement, association multi-modules | B3-04 |
| 6.5 | Budget (enveloppes, report, modèles) | PARTIEL | tableau mensuel éditable | B3-04 |
| 6.6 | Crédits complets | PARTIEL | synthèse (`loan.ts`) ; pas d'amortissement détaillé, remboursement anticipé, reprise en cours | B3-04 |
| 6.7 | Épargne et patrimoine | PARTIEL | objectifs d'épargne ; patrimoine/dettes/valorisation absents | B3-04 |
| 6.8 | Prévisions | PARTIEL | échéances à venir ; courbe/scénarios absents | B3-04 |
| 6.9 | Import CSV/OFX/QIF | PARTIEL | CSV avec aperçu et dédoublonnage ; OFX/QIF, modèles par banque, annulation de lot absents | B3-04 |
| 6.10 | Règles de catégorisation | PARTIEL | règle simple sur libellé | B3-04 |
| 6.11 | Synchro bancaire | ABSENT | étude à mener (non bloquante) | étude |
| 6.12 | Couple : personnel/commun/consolidé | PARTIEL | espaces + sélecteur ; vue consolidée, contributions, répartition absentes | B3-04 |
| 7.1 | Config Grocy native | PARTIEL | création de produit ; emplacements, unités, conversions, groupes, seuils, assistant : absents | B3-06 |
| 7.2 | Scanner + OFF | PARTIEL | scan, lecture OFF, création, ajout/consommation ; attribution OFF, photo, ajout aux courses à vérifier | B3-06 |
| 7.3 | Stocks complets | PARTIEL | stock, mouvements ; inventaires, lots ouverts, corrections, rebut | B3-06 |
| 7.4 | Recettes depuis Squale | ABSENT | lecture seule des recettes Mealie | B3-06 |
| 7.5 | Planning moderne + quantités | PARTIEL | planning OK ; courses sur présence/quantités à fiabiliser, vue façon Calendrier | B3-06 |
| 7.6 | Compatibilité Jow | ABSENT | étude (API privée interdite) | étude |
| 7.7 | Réception des courses (CSV/PDF) | PARTIEL | réception manuelle en 2 temps ; import CSV/ticket absent | B3-06 |
| 7.8 | Repas préparé / batch cooking | PARTIEL | batch cooking présent ; garde double déduction à étendre | B3-06 |
| 7.9 | IA locale | ABSENT | étude optionnelle | étude |
| 8.1–8.2 | Entités et cartes par pièce | PARTIEL | liste par pièce ; renommage local, icônes, mini-graphiques, cartes modernes absents | B3-07 |
| 8.3 | Fiabilité (changé / mis à jour / périmé) | **À VÉRIFIER** | anomalie « données anciennes de 2 jours » à reproduire ; le modèle distingue peu changé/remonté | B3-07 |
| 8.4 | Pilotage (périmètre d'entités) | PRÉSENT | commandes autorisées par type, périmètre explicite | B3-07 |
| 8.5–8.6 | Énergie, tarification extensible | PARTIEL | puissance/conso/coût ; tarifs HP/HC datés, sous-compteurs, index/remises à zéro absents | B3-07 |
| 8.7 | Alertes configurables | PARTIEL | seuils température/humidité ; reste à intégrer Accueil/notifications | B3-07 |
| 9 | Immobilier selon l'usage | PARTIEL | orienté location (rendement, trésorerie) ; usages, transition, simulation absents | B3-07 |
| 10 | Véhicules | PARTIEL | plein/conso/entretien/échéances ; fiche (photo, infos), carnet complet, documents, modales absents | B3-07 |
| 11 | Animaux | PARTIEL | poids/vaccins/vermifuges ; photo, âge « 5 mois et 26 jours » (actuellement décimal), santé étendue, lien Alimentation absents | B3-07 |
| 12 | Organisation | PARTIEL | tâches, projets, jalons ; sous-tâches, tags, vues rapides, kanban, budget projet, échéances transversales absents | B3-07/08 |
| 13 | Calendrier | PARTIEL | CalDAV lecture, vues, widgets ; écriture, conflits, échéances transversales, widgets dédiés | B3-07/08 |
| 14 | Abonnements & contrats | ABSENT | module non implémenté | B3-07 |
| 15.1 | Anomalies Homelab | À CLORE APRÈS RECETTE RÉELLE (procédure : `docs/RECETTE-INFRA.md`) | voir A-03 à A-05 ; cause « Tout va bien » **trouvée et corrigée** ; absence de machines/conteneurs pour Carla = périmètre restreint sans accès accordé (comportement d'autorisation attendu, **mal présenté**) ; à reproduire avec comptes admin/opérateur sur l'infra réelle | B3-01/05 |
| 15.2 | Fiabilité de la supervision (P0) | **CORRIGÉ** (hors fraîcheur par ressource) | modèle d'état serveur par ressource (opérationnel, dégradé, en panne, arrêt volontaire, indisponible, inconnu, non configuré, périmé) avec codes de raison posés à la source, arrêt volontaire/maintenance sans alerte, Cockpit fondé sur ces états, diagnostic de la chaîne (`9197510`) ; **réserve** : l'état « périmé » par ressource n'est produit que si la source fournit l'âge de la donnée (Prometheus : horodatage d'échantillon non encore lu, B3-05) | B3-01b |
| 15.3 | Cockpit riche et personnalisable | ABSENT | Cockpit à sections fixes | B3-05 (moteur B3-03) |
| 15.4 | Topologie configurable | **PARTIEL (fondations livrées)** | tables `infra_nodes`/`infra_edges`, identifiants stables, amorçage unique depuis l'ancien registre (ids historiques conservés), découverte Docker/Proxmox → **propositions** à valider, création manuelle, renommage/icône/rôle/mise en page, relations, masquage/archivage, arrêt volontaire, jamais de suppression sur indisponibilité, filtrage par autorisation des noms/adresses/relations ; **reste** : interface de gestion et canevas (B3-05) | B3-01b/05 |
| 15.5 | Fiches machines | PARTIEL | tiroir hôte (CPU/RAM/uptime) | B3-05 |
| 15.6 | Proxmox | PARTIEL | nœuds/invités lecture (PVEAuditor conservé) | B3-05 |
| 15.7–15.8 | Gestionnaire Docker + actions | PARTIEL | liste, état, logs, start/stop/restart via agent isolé ; stack, image, ports, volumes, réseaux, inspection masquée absents | B3-05 |
| 15.9 | Supervision avancée | PARTIEL | Prometheus (CPU/RAM/anomalies) ; disque, réseau, températures, conteneurs à étendre | B3-05 |
| 15.10 | Intégrations | PARTIEL | AdGuard **qualifié** (beta.2) ; NPM, Frigate, Uptime Kuma, TrueNAS, HA : tests de connexion seulement ; **Zigbee2MQTT à requalifier (MQTT)** ; Freebox absent | B3-05 |
| 15.11 | Alertes/incidents | PARTIEL | dédup + rollup ; acquittement, maintenance, historique structuré, seuils configurables | B3-05 |
| 15.12–15.13 | Exposition publique, sauvegardes/mises à jour | PARTIEL | mises à jour d'images ; sauvegardes Squale seulement | B3-05 |
| 15.14 | Automatisations techniques | PARTIEL | service→action, cooldown | B3-05/08 |
| 16 | Foyer | **CORRIGÉ** (hors fusion/assistant) | refus des homonymes, renommer, copropriétaire, transfert, suppression d'un foyer **vide**, dernier propriétaire protégé ; 7 tests (`eec0c64`) ; fusion = étude ; assistant initial à améliorer | B3-01 / B3-07 |
| 17 | Notifications et automatisations | PARTIEL | centre, canaux ; Web Push, horaires silencieux, préférences par module absents | B3-08 |
| 18 | Documents / pièces jointes | ABSENT | à arbitrer (mécanisme transversal minimal) | B3-08 |
| 19 | Sécurité, préservation | PRÉSENT (à maintenir) | migrations additives, sauvegarde avant MAJ, secrets masqués ; chaque lot garde ces tests | tous |
| 23 | Archive ZIP de recette visuelle | **PRÉSENT** (v1) | `scripts/recette/capture.mjs` reproductible, manifeste, index, rapport, SHA-256 | B3-00 |

## 4. Inventaire des anomalies

| Id | Anomalie | Cause établie | Statut |
|---|---|---|---|
| A-01 | Double clic → 2 comptes identiques, soldes faussés | création sans garde ni idempotence ; opérations du worker non sérialisées (6 requêtes parallèles = 6 comptes, **reproduit**) | **CORRIGÉ** (`a58fb99`) |
| A-02 | Compte créé par erreur non supprimable | aucune opération de renommage/clôture/suppression n'existait | **CORRIGÉ** (`a58fb99`) ; **cas du solde initial dupliqué** (2 011,86 €) : revue des écritures avant toute suppression, conséquence sur les totaux, confirmation explicite ; **aucun virement artificiel** et **aucune écriture réelle supprimée automatiquement** ; scénario testé avec le moteur Actual réel (`35dc8c6`). Revue (résumé, comptes par type, dépendances bloquantes, détails repliables) à améliorer : A-20 |
| A-03 | Cockpit « Tout va bien » avec 0/0 | `0 === 0` → « sain » ; **reproduit par test** | **CORRIGÉ** (`daff9c1`) |
| A-04 | Aucune machine dans le Cockpit (compte Carla) | `filterSnapshot` : viewer `restricted` sans grants ne voit rien (autorisation correcte) ; l'UI ne le disait pas | message « accès non accordé » (`daff9c1`) ; **ouverte jusqu'à la recette réelle** admin/opérateur (`docs/RECETTE-INFRA.md`) |
| A-05 | Page Services sans conteneur | idem (+ Docker non configuré possible) | messages distincts (`daff9c1`) ; **ouverte jusqu'à la recette réelle** |
| A-06 | Deux foyers de même nom, SQL manuel | création sans unicité, pas de renommage/suppression/promotion | **CORRIGÉ** (`eec0c64`) |
| A-07 | Capteurs HA « anciens de 2 jours » | non analysé : distinction dernier changement / dernière remontée à vérifier dans `engines/home.ts` | OUVERT (B3-07) |
| A-08 | Topologie Homelab figée (3 hôtes/15 services) | `config/registry.ts` | **fondations livrées** (`9197510`) ; interface de gestion : B3-05 |
| A-09 | Zigbee2MQTT : endpoint HTTP non compatible | connecteur HTTP sur convention non qualifiée | OUVERT (B3-05) |
| A-10 | AdGuard 401 | session en cache + 401 non rejoué | CORRIGÉ (beta.2) |
| A-11 | NPM / WireGuard : même classe de défaut (cache d'authentification) | audit non fait | OUVERT (lot correctif) |
| A-12 | Init Grocy (bloc de diagnostic CI, piège de démarrage à froid) | route `/` seule migre la base | OUVERT (lot correctif) |
| A-13 | Grocy/Mealie nécessaires à la configuration (emplacements, unités, recettes) | périmètre non implémenté | OUVERT (B3-06) |
| A-14 | Âge d'un animal en années décimales | formatage | OUVERT (B3-07) |
| A-15 | Formulaires permanents / listes déroulantes | choix de conception d'origine | EN COURS (B3-02) : six prototypes livrés au point de contrôle graphique (`docs/B3-02-DESIGN.md`), généralisation après validation du PO |
| A-16 | Module Contrats non activable | volontaire en beta.2 | OUVERT (B3-07) |
| A-17 | Pas d'âge de donnée par ressource (`dataAge` jamais renseigné) : « périmé » seulement au niveau de la collecte | collecteurs sans horodatage d'échantillon | OUVERT (B3-05) |
| A-18 | **P0** — la page Infrastructure affichait une topologie écrite en dur dans le frontend (noms de machines, adresse, relations), y compris pour un profil sans aucun accès | rendu codé en dur dans `Infrastructure.tsx` ; identifiants de machines en dur dans HomeAssistant, Stockage, Supervision ; services critiques par défaut en dur | **CORRIGÉ** (implémenté, testé localement ; CI de la révision de livraison) : la page n'affiche que `/api/infra` (filtré par utilisateur) ; plus aucun nom/IP/relation dans le frontend (scan de source automatisé) ; e2e viewer sans accès + viewer à accès limité ; **contre-épreuve** : la même spec échoue sur l'ancienne page (`a2305ce`). Éditeur complet de topologie : B3-05 |
| A-19 | Cockpit : CPU/RAM « 0 % » sans mesure, compteurs « 0/0 » | moyenne `?? 0` | **CORRIGÉ** (implémenté, testé localement) : moyenne sur les seules mesures, « — » sinon (`tests/format-measures.test.ts`) ; à étendre module par module lors de B3-02/B3-05 |
| A-20 | Revue de suppression d'un compte financier trop dense | formulaire unique | **PROTOTYPÉ** (B3-02, à valider au point de contrôle ; implémenté, testé localement, scénario avant/confirmation/après dans l'archive) : résumé, comptes par type, dépendances bloquantes, détails repliables, zone d'action accessible, confirmation explicite ; scénario « compte dupliqué » ajouté à la recette visuelle (avant / confirmation / après) |
| A-21 | Topologie sur mobile | pas de zoom/déplacement/recentrage/liste compacte | OUVERT (B3-05) ; grille et liste responsives livrées, sans défilement horizontal (e2e 390 px) |
| A-22 | Diagnostic Docker : un seul test global « conteneurs » | agent / authentification / moteur / remontée / exploitabilité confondus | **CORRIGÉ** (implémenté, testé localement) : cinq contrôles distincts, étapes dépendantes « ignorées » en cas d'échec amont, verdict global issu de tous les contrôles du même passage (`tests/diagnostics-docker.test.ts`, agent factice local — **pas** une qualification contre un agent réel) |
| A-23 | `update.sh` de la bêta 2 ignore `--rev` (et tirerait la tête de branche) : mise à jour épinglée impossible directement | l'option n'existe que dans les scripts livrés avec int.1 | **CORRIGÉ côté procédure** : amorçage documenté (`docs/LIVRAISON-INT1.md` § 4), révision courante préservée jusqu'à la sauvegarde ; vérifié localement, **à qualifier à la première exécution réelle** |

## 5. Écarts structurants (analyse)

1. **Moteur d'accueil** : 8 widgets en dur → il faut un *registre de widgets typés* (id, schéma de configuration, formats, droits requis, source de données) et un stockage normalisé des tableaux. C'est le prérequis du Cockpit configurable (B3-05).
2. **Source de vérité des échéances** : chaque module calcule ses échéances (véhicules, animaux, biens, tâches, récurrents). Il manque un registre commun (origine, objet, date, état) pour Organisation/Calendrier/Accueil sans doublon.
3. **Supervision** : les ressources n'ont que 5 états (`online|degraded|warning|offline|unknown`) ; les états « arrêté volontairement », « non configuré », « non autorisé », « données anciennes » n'existent pas par ressource. La topologie est statique.
4. **Autonomie vis-à-vis de Grocy/Mealie** : seul un sous-ensemble de leur API est exposé (lecture, stock, courses).
5. **Finances** : Actual reste le moteur ; le manque est surtout d'interface et de dérivés (patrimoine, prévisions, amortissement) qui peuvent vivre dans Squale sans réimplémenter le moteur.

## 6. Dépendances

```
B3-01 (P0, fait) ─┬─> B3-01b supervision fiable (modèle d'état par ressource)
B3-02 design system ─┬─> B3-03 moteur de widgets ─┬─> B3-05 Homelab (Cockpit = moteur)
                     │                            └─> widgets de chaque module (B3-04/06/07)
                     └─> B3-04 / B3-06 / B3-07 (modales, segmentés, états)
B3-08 interconnexion (registre d'échéances, liens, notifications, documents) dépend des modules B3-04/06/07
B3-09 qualification globale : dernier, mais chaque lot embarque ses propres tests
```
Études non bloquantes : synchro bancaire, Jow, IA, Freebox, fusion de foyers.

## 7. Architecture cible (propositions soumises, aucune refonte immédiate)

- **Widgets** : `widgets/registry.ts` (définition typée : `id`, `module`, `formats`, `configSchema` (zod), `requires` (module + niveau), `fetch`), table `dashboards(id, user_id, name, is_default, layout_desktop, layout_mobile)` et `dashboard_widgets(id, dashboard_id, type, config JSON, condition JSON, …)` ; migration additive depuis `user_preferences.home_layout` (clé conservée jusqu'à beta.4). Le filtrage par espace/permission se fait **côté serveur** (un widget non autorisé n'est jamais livré).
- **Design system** : extraction des principes du Calendrier (densité, rayons, séparateurs, typographie, accent) dans `tokens.css` + composants `Modal`, `Segmented`, `StatCard`, `Sparkline`, `Menu`, `FilterBar`, `DataTable`, `EmptyState/ErrorState/Skeleton`.
- **Supervision** : table `infra_nodes` / `infra_edges` configurables (types du §15.4), alimentées par découverte (Docker/agent, Proxmox) avec rapprochement par identifiant stable ; statut par ressource élargi (`maintenance`, `unconfigured`, `unauthorized`, `stale`) calculé côté serveur ; historique de métriques **laissé à Prometheus**.
- **Échéances** : table `obligations(id, space_id, source_module, source_ref, title, due_at, state, …)` alimentée par chaque module (clé `source_module+source_ref` unique) ; Organisation/Calendrier/Accueil la lisent.
- **Liens inter-modules** : table `links(from_module, from_ref, to_module, to_ref, kind)` pour associer transaction ↔ véhicule/animal/bien/projet/contrat sans double comptabilisation (la transaction reste dans Actual).
- **Pièces jointes** : table `attachments` + stockage fichier chiffré/contrôlé par espace, limites de taille/type, inclus dans la sauvegarde (arbitrage PO avant).
- **Adaptateurs** : un module par moteur tiers (Grocy, Mealie, Actual, HA) avec contrat testé contre l'image officielle en CI.

## 8. Planification, priorités et correspondance avec L0–L8

| Lot | Contenu | Priorité | Correspondance historique |
|---|---|---|---|
| **B3-00** | audit, matrice, archive de référence | P0 — **fait** | L0 |
| **B3-01** | doublons comptes, gestion des comptes, Cockpit honnête, foyer | P0 — **fait** (voir § 9) | L1 |
| **B3-01b** (ajouté) | supervision fiable : statut par ressource, validation de remontée, reproduction admin/opérateur/viewer, topologie minimale configurable | P0 (§ 15.2 est P0) | L1/L2 |
| B3-02 | design system (principes du Calendrier), modales, segmentés, états, navigation, mobile | P1 | L1 |
| B3-03 | moteur de widgets (registre, catalogue, multi-tableaux, conditionnel, profils) | P1 | L6 (accueil) |
| B3-05 | Homelab complet | P1 (priorité PO majeure) | L2/L7 |
| B3-04 | Finances | P1 (priorité PO majeure) | L3 |
| B3-06 | Alimentation autonome | P1 | L4 |
| B3-07 | Maison, Immobilier, Véhicules, Animaux, Organisation, Calendrier, Contrats | P1/P2 | L5/L6 |
| B3-08 | Interconnexion (échéances, liens, notifications, documents, automatisations) | P1/P2 | L7 |
| B3-09 | Qualification globale, guide de migration beta2→beta3 | P0 de sortie | L8 |

Justification des ajustements : (1) **B3-01b** isole la part « modèle d'état par ressource » du § 15.2, qui dépend d'un choix d'architecture ; (2) **B3-03 avant B3-05** car le Cockpit réutilise le moteur ; (3) **B3-05 avant B3-04** si le PO le confirme : l'exigence 15.2 est P0, alors que Finances n'a pas d'anomalie bloquante restante après B3-01. Les études (synchro bancaire, Jow, IA, Freebox, fusion de foyers) restent hors chemin critique.

## 9. Réalisé dans B3-01 (preuves)

| Anomalie | Correctif | Preuve |
|---|---|---|
| A-03/A-04/A-05 | `lib/health.ts` : « TOUT VA BIEN » seulement si ≥ 1 ressource, toutes en ligne, données fraîches, aucune alerte ; états vide/non autorisé/anciennes/incomplet ; messages visibles | `tests/health.test.ts` (7) ; la collecte en erreur (502) est aussi un état d'erreur, plus un « aucune machine » (`b1ec5cb`) |
| A-01/A-02 | worker sérialisé + garde de doublon serveur + `Idempotency-Key` (`020_finance_ops.sql`) + renommer/clôturer (transfert obligatoire du solde)/rouvrir/supprimer (confirmation du nom, uniquement sans opération, refus si lié à objectif/crédit/relevé) + rapport de doublons ; UI : modales « Nouveau compte » / « Gérer les comptes », boutons désactivés | `tests/finance-accounts.test.ts` (10, moteur Actual réel) ; **contre-épreuve** : sans la garde, 6 comptes créés |
| A-06 | foyers : unicité de nom par personne, renommer, copropriétaire, transfert, suppression d'un foyer vide (sinon 409 avec l'inventaire), dernier propriétaire protégé | `tests/households-manage.test.ts` (7) |

Défauts trouvés *par la relecture de l'archive* et corrigés : la `Modal` partagée se refermait seule en mode dev (StrictMode ; test e2e `modal.spec.ts`, échoue sur l'ancien code) ; le Cockpit/Services présentaient une erreur d'API comme un état vide.

**Procédure de correction des doublons existants (sans toucher aux données internes d'Actual)** : Finances › Comptes › *Gérer* : le bandeau « Doublons détectés » liste les comptes homonymes avec solde, nombre d'opérations et liens. Un doublon **sans opération** se supprime (saisie du nom) ; un doublon **avec opérations** se renomme puis se clôture (transfert du solde vers le compte de référence). Aucune suppression silencieuse, tout est audité (`finance.account.*`).

## 10. Stratégie de migration

- Migrations **additives** uniquement (`021+`), jamais d'édition d'une migration appliquée ; `020_finance_ops.sql` déjà en place.
- Les tableaux de bord existants (`user_preferences.home_layout`) sont **copiés** dans `dashboards` au premier démarrage beta.3 ; l'ancienne clé reste lisible (retour arrière) jusqu'à beta.4.
- Avant toute migration sensible : `scripts/update.sh` impose la sauvegarde chiffrée vérifiée ; chaque lot documente son plan de reprise ; `rollback.sh` restaure l'état précédent.
- Aucune réinitialisation : foyers, permissions, comptes CalDAV, données Grocy/Mealie/Actual, coffre et sauvegardes sont conservés (tests de migration depuis une base beta.2 dans B3-09).

## 11. Stratégie de qualification

- Chaque lot : tests unitaires/API/permissions/concurrence/idempotence + e2e + a11y/débordement ; moteurs tiers testés contre l'**image officielle** en CI (Grocy, Mealie, AdGuard déjà ; Actual réel en local) ; distinction explicite *mock / service réel / connexion / remontée de données / actions autorisées*.
- Archive de recette visuelle à chaque livraison significative (`node scripts/recette/capture.mjs`) ; envisagée en artefact CI.
- Relecture indépendante pour les lots sensibles (permissions, finances, agent Docker).
- Tests de migration beta.2→beta.3 et de restauration dans B3-09.

## 12. Décisions du PO (arbitrées — plus « soumises »)

1. Ordre B3-02 design system → B3-03 moteur de widgets → B3-05 Homelab → B3-04 Finances → B3-06 → B3-07 → B3-08 → B3-09 (**arbitré**).
2. Les lots restent des commits sur `develop/master-dashboard` ; aucune fusion dans `main`, aucun déploiement sans accord explicite (**arbitré**).
3. Pièces jointes : stockage local chiffré (trousseau et chiffrement existants, isolation par espace, limites de taille/format, inclus dans les sauvegardes, gestion des orphelins, composant transversal réutilisable) (**arbitré**).
4. Topologie : découverte automatique + édition manuelle avec validation, ids stables, aucune suppression sur indisponibilité temporaire ; les permissions s'appliquent aux noms, IP, relations et métadonnées (**arbitré**).
5. Recette réelle Homelab : le PO exécute `docs/RECETTE-INFRA.md` sur son infrastructure ; aucun mot de passe n'est demandé.

**Niveaux de preuve — à ne jamais confondre** : *implémenté* → *testé localement* → *qualifié en CI* → *validé sur l'infrastructure réelle* → *accepté par le PO*. A-04, A-05 et A-17 restent **ouverts** jusqu'à la recette réelle.

## 13. B3-01b — réalisé et plan de reprise

| Maillon de la chaîne | Livré | Preuve |
|---|---|---|
| Intégration → collecte | codes de raison posés à la source (`not_configured`, `unreachable`, `no_data`, `unconfirmed`) ; panne confirmée après 3 sondages (existant) | `tests/monitoring.test.ts`, `tests/resource-state.test.ts` (5) |
| Normalisation → états | `deriveState` pur : « opérationnel » uniquement si en ligne **et** données fraîches ; tout autre cas explicite | idem |
| Faux positifs | arrêt volontaire / maintenance ⇒ « arrêt volontaire », **aucune alerte** (et alerte existante résolue) ; services d'un hôte arrêté idem ; HA/TrueNAS héritent de l'hôte | `tests/infra.test.ts` (12) |
| Autorisation | filtrage **des métadonnées** : un hôte vu « par contexte » perd adresse IP, rôle, métadonnées et mise en page ; arêtes entre nœuds visibles seulement ; propositions/masqués/équipements réservés aux profils complets | `tests/infra.test.ts` |
| États → API → UI | `state`, `stateReason`, `lastSeenAt`, `expected` sur hôtes/services ; badges par état ; Cockpit fondé sur les états (arrêts volontaires signalés sans dégrader) | `tests/health.test.ts` (10) |
| Diagnostic | contrôles intégrations/collecte/Proxmox/Prometheus/autorisations (simulation)/topologie ; export anonymisé ; admin seulement | `tests/diagnostics.test.ts` (6) |
| Recette réelle | `docs/RECETTE-INFRA.md` | — |

**Plan de reprise** : migration `021_infra.sql` additive (rollback = `scripts/rollback.sh` vers la sauvegarde pré-mise à jour) ; l'amorçage depuis `config/registry.ts` est idempotent et conserve les ids historiques (les droits `resource_grants` restent valides) ;
si la topologie est jugée incorrecte, un nœud se masque/archive sans perte ; la découverte ne supprime jamais rien. Prometheus reste la source des historiques ; permissions `PVEAuditor` et agent Docker inchangés.

## 14. Archive de recette visuelle — exigence permanente (état)
- Génération reproductible : `scripts/recette/run-local.sh <label>` (simulateurs, backend, front, seed **synthétique**, capture) ; 235 captures : pages et onglets, profils administrateur/opérateur/viewer restreint/compte vide, modales, états vides/erreur/chargement, desktop 1440×900 et mobile 390×844, clair et sombre, `INDEX.md`, `MANIFEST.json` (version, commit, branche, date, route, module, profil, thème, résolution, état), `RAPPORT-RECETTE.md`, SHA-256.
- **Publication en artefact CI** : workflow `Recette visuelle` (`recette-visuelle.yml`), validé à distance (run 3, artefact `squale-recette-visuelle`, 26 Mo, 30 jours). Déclenchement : tag `v*`, push dont le message contient `[recette]`, ou *Run workflow* — **cette dernière option n'apparaît qu'une fois le workflow présent sur la branche par défaut (`main`, non fusionnée)** ; l'intégration GitHub de cette session ne peut pas lancer de workflow (403).
- La construction CI reproduit la construction locale (mêmes 235 captures) : reproductibilité constatée.
- Comparatifs avant/après : dossier `comparatifs/` vide tant qu'aucune archive de même matrice n'existe ; la première comparaison sera produite à la prochaine livraison.
- Limite : l'environnement de recette n'a ni Proxmox, ni Prometheus, ni agent Docker : les pages Homelab y montrent les états « non configuré / inconnu » et le diagnostic y signale à juste titre « Docker activé mais aucun conteneur remonté ».
