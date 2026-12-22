# Session de nuit — finalisation du module Homelab (mission autonome)

> Fichier de reprise : à relire après toute compression de contexte ou limite d'usage. Tenu à jour après chaque lot.

## Objectif
Terminer et qualifier (données synthétiques uniquement) le module Homelab de Squale pour passer à la recette réelle. Dépôt `Mattrix2211/homelab-contr-le-`, branche `develop/master-dashboard`.
Interdits : main, force push, déploiement, connexion à l'infrastructure réelle, dépense, autres modules, toucher à HWiNFO / surveillance du PC, tests de charge matériels.

## Doctrine ajoutée cette nuit
Réutilisation prioritaire concrète (CLAUDE.md « Réutilisation prioritaire »). Premier effet : `MetricChart` maison → Recharts (déjà dépendance de Finance/Assets/Énergie).

## Tâches
| # | Tâche | État |
|---|---|---|
| 1 | Tests Playwright : Prometheus ambigu/manuel, Kuma ×2, opérateur, couches de topologie, périmètre du quotidien, comparaison de graphiques, téléphone | **fait** (local) |
| 2 | Protections : renommage, recréation, changement d'hôte, redécouverte, perte d'intégration | **fait** (`tests/protection-b305e`) |
| 3 | Mesures navigateur + backend (CPU, RSS), intégrations indisponibles | **fait** (local) — rapport à rédiger dans la livraison |
| 4 | Cohérence : niveau Capacité = alerte, « sans cible » ≠ « à confirmer », invité Proxmox déjà connu, date du NAS | **corrigé** + contrôles de recette |
| 5 | Stockage : physique / volume logique / système de fichiers, sans double comptage | **fait** (`storageLayers.ts`) |
| 6 | Topologie du quotidien (propositions / anciennes masquées, cartes agrandies, piles repliées, filtres) | **fait** |
| 7 | Graphiques réseau, disque, stockage, comparaison, téléphone | **fait** (Recharts) |
| 8 | Aide ⓘ pour les procédures .env | **fait** (EmptyState `help`) |
| 9 | Audit des développements maison / réutilisation | **fait** |
| 10 | Documentation : mise à jour, sauvegarde, retour arrière, recette réelle, guides | **fait** |
| 11 | Revue graphique complète des captures v3 + comparatifs avant/après | **fait** |
| 12 | Archive V3 + livraison `C:\Users\matth\Squale-Livraison-Nuit\` + `00_LIRE_EN_PREMIER.md` | **fait** |
| 13 | CI verte sur le dernier commit (3 workflows) | à vérifier à chaque push |

## Décisions techniques
- dagre conservé (ELK.js non adopté : 1 690 ressources en 291 ms, 19 ms avec replis).
- `SeriesChart` (fiche ressource) conservé : compact, lecture clavier, couvert par des tests ; seule la vue Supervision passe à Recharts.
- Aucun service ni iframe ajouté.

## Commits
`daeab8d` v3 lot 1 · `add696a` Recharts, stockage, protections, mesures, doctrine · `50bd016` correctif Supervision (Kuma) + capacité · `21eac75` finitions courbes · `3467598` cache de capacité (**dernier commit de code**).

## CI
- `3467598` : Squale qualification ✅ · Installation qualification ✅ · Recette visuelle ✅ (263 captures, 44 contrôles, 0 échec, 0 débordement).
- Incidents rencontrés et corrigés : `add696a` (Supervision plantait : forme de réponse Kuma mal supposée ; Capacité dépendait de l'ordre des pages) ; `21eac75` (cache de capacité servant un résultat vide 5 min — contrôles de recette instables ; une installation en échec sur le téléchargement de better-sqlite3, relancée).

## État
Mission terminée dans son périmètre. Livrables : `C:\\Users\\matth\\Squale-Livraison-Nuit\\`. Prochaine action : recette réelle selon `docs/RECETTE-REELLE.md` (décision du PO).
