# Session de nuit Homelab V4 — journal de reprise

Branche `develop/master-dashboard`. Base : `7494959` (dernier code déployé : `3467598`).
Aucune action sur l'infrastructure réelle. Chaque ligne distingue : **Implémenté / Testé localement / Qualifié en CI / Vérifié visuellement / Déployé / Validé en réel**. Rien n'est « Déployé » ni « Validé en réel » tant que l'utilisateur n'a pas mis à jour son serveur.

## Reprise
1. Relire ce fichier, `docs/DECISIONS-EN-ATTENTE.md`, `git log --oneline -10`.
2. Reprendre à « Prochaine action ».

## Tâches
| # | Sujet | État |
|---|---|---|
| 1 | Complément prioritaire : panneau latéral du Cockpit (empilement, `transform` de la grille) | Implémenté, testé localement (150 tests Playwright : 130 verts, 20 ignorés déjà avant) |
| 2 | Durées de fonctionnement : `State.StartedAt` et non `Created` | à faire |
| 3 | Recréation de conteneurs / `-old` / faux « hors ligne » transitoires | à faire |
| 4 | Cockpit : six services inconnus, dénominateurs, service supprimé | à faire |
| 5 | Alertes disque : montages techniques (`/etc/hosts`, `/tmp`) | à faire |
| 6 | Arrêts volontaires déclarables dans l'interface | à faire |
| 7 | Inventaire / propositions groupées | à faire |
| 8 | Topologie (priorité) | à faire |
| 9 | Kuma multi-instances, disponibilité sur période réellement observée | à faire |
| 10 | Supervision : machine par défaut mesurée | à faire |
| 11 | Revue UX grands écrans | à faire |
| 12 | Qualification, recette visuelle, livraison V4 | à faire |

## Audit de l'installation réelle (Chrome)
Non commencé à ce stade : état initial à consigner avant toute correction (lecture seule).

## Décisions
- Calque modal unique `components/ModalLayer.tsx` plutôt qu'une bibliothèque (Radix/React Aria) : `InfoButton` utilise déjà `<dialog>` natif ; le besoin se limite à portail + focus + inert + défilement, ~90 lignes, sans dépendance.

## Anomalies / causes
- **Panneau Cockpit** (D/B, P1) : `react-grid-layout` positionne chaque carte avec `transform` ; un `position: fixed` dans un ancêtre transformé se règle sur cet ancêtre. Le panneau (`ResourceDrawer`) était rendu dans la carte. Même défaut potentiel pour `ConfirmModal`, palette, modales Automations / Recettes (tous migrés). Les `<dialog>` natifs (`InfoButton`, gestionnaire de tableaux) n'étaient pas concernés (couche supérieure du navigateur).
- Régression évitée en cours de route : une confirmation ouverte depuis un `<dialog>` natif passait derrière lui ; le calque se monte donc dans le `<dialog>` modal ouvert, sinon dans `<body>`.

## Résultats de tests
- `tests/e2e/overlays-v4.spec.ts` : 9 tests (bureau/tablette/téléphone × sombre/clair, défilement, empilement réel par `elementFromPoint`, page inerte, focus, Échap, clic extérieur, restauration du défilement, palette). Ils échouent sur l'ancien code (vérifié) et passent sur le nouveau.
- Suite Playwright complète : 130 passés, 20 ignorés, 0 échec.

## Commits / CI
(à compléter)

## Prochaine action
Commit + push du correctif panneau ; puis tâche 2 (durées de fonctionnement).
