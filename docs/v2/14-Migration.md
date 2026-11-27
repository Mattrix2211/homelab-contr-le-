# Master Dashboard — plan de consolidation et migration

Référence procédurale NFR-07/09 ; rien ci-dessous n'a été exécuté sur GitHub ou production.

1. Confirmer le commit déployé et les versions externes. Capturer inventaire fonctionnel et sauvegardes vérifiées ; ne pas inférer le déploiement depuis main.
2. Après validation PO, renommer le dépôt existant vers `master-dashboard` dans GitHub, sans recréer/importer/copier l'historique. Vérifier collision du nom et accès. Avant/après : mêmes identifiants de dépôt, commits, tags, branches et PR. Mettre à jour remotes, liens, CI, badges, webhooks, intégrations et documentation ; ne pas présumer que toutes les redirections suffisent.
3. Créer `develop/master-dashboard` depuis main approuvée. Fusionner ensuite la branche historique de développement dans cette branche de consolidation, sans réécriture/force-push. Les arbres de main et de la base commune sont identiques ; conserver les six apports décrits dans 20-Baseline-Branches. Résoudre les conflits éventuels après relecture, puis qualifier. Aucun merge main dans L0-B.
4. L1 ajoute politiques, agent et shell derrière mécanismes d'activation, sans supprimer les pages Homelab. Sauvegarde avant chaque migration, compatibilité de lecture et export vérifiés.
5. L2 ajoute connecteurs et configuration graphique. Les intégrations demeurent facultatives. L3/L4 n'écrivent qu'après POC et décision de source de vérité.
6. BonApp reste opérationnel. Reprendre une tranche à la fois et comparer entrées/sorties sur mêmes fixtures : recettes, portions, menus, listes, habituels, batch. Identifier les fonctionnalités personnalisées utilisées ; documenter leur absence de référence si nécessaire.
7. Avant bascule alimentaire, geler les écrivains concurrents de la tranche concernée, exporter, réconcilier IDs/quantités/menus/extras, vérifier la parité convenue. Aucune déduction du stock à la planification.
8. Préproduction avec données fictives, restauration et rollback ; approbation PO explicite avant bascule réelle et retrait éventuel de BonApp.

Rollback : retour de routage/feature flag si schéma compatible ; sinon arrêt des écritures puis restauration coordonnée depuis point de reprise confirmé. Un retour d'image seul ne suffit pas après migration de schéma. Conserver les journaux des opérations externes afin d'éviter leur répétition après restauration. Renommage GitHub réversible uniquement après vérifier disponibilité de l'ancien nom et impacts sur consommateurs ; ne jamais recréer le dépôt pour revenir en arrière.
