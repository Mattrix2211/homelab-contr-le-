> Mise à jour PO : la validation L0-B et le lancement L1-A ont été accordés. La consigne ci-dessous est la photographie de clôture L0-B ; pour la reprise courante, lire ../L1-A.md. L1-B nécessite une nouvelle revue.

# Master Dashboard — consigne de reprise après L0-B

Lire README, 07-Decisions, RAPPORT-L0-B, 20-Baseline-Branches et 17-Backlog-L1, puis les exigences et annexes référencées.

L0-B est livré pour validation. Ne pas engager L1 sans approbation PO explicite. Ne pas renommer le dépôt, créer `develop/master-dashboard`, fusionner, déployer ou supprimer un service avant autorisation correspondante. Le module Homelab Control Center conserve son identité fonctionnelle.

Après validation, exécuter un sous-lot L1 à la fois : objectif, exigences, fichiers, risques, tests exécutés, non-régression, documentation, commit et rollback. Conserver les constats historiques et distinguer proposé/implémenté/testé/qualifié. Le code dans work est une copie d'essai, pas un checkout de production.

Réutiliser la logique BonApp et ses tests sous les conditions de sa licence. Adapter les composants au shell MK ; aucun deuxième thème/navigation/configuration. Conserver Grocy et Mealie ; ne pas créer de moteur de stocks. Toute opération extérieure à la qualification isolée exige le périmètre PO adéquat.
