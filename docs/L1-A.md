# L1-A — filet de non-régression

L0-B accepté avec ses réserves ; seule L1-A est engagée. Version effectivement déployée inconnue, sans impact sur ces essais isolés. Aucun changement de production.

## Git et référentiel

Références distantes revérifiées : main e748195bc9c2ead2a0041ed8457d94668df99dfd et développement a1a9ae87c689ee7fd372c90b2542006665bca77e inchangées. Checkout Git réel ; branche develop/master-dashboard, commit de réunion des historiques 37b745926af2567ad13baa691124e6979b68e289, sans changement de l’arbre de développement. Six commits supplémentaires et historique main conservés. Aucun rebase/force push/merge dans main.

Intégralité du dossier L0-B dans docs/v2 ; les décisions nouvelles sont contextualisées sans effacer les preuves passées. Roadmap unique L0–L8 ; anciens documents désignés historiques. Inventaire : L1-A-INVENTAIRE.md.

Renommage différé : identité dépôt 1377071385, zéro webhook et zéro workflow préexistant relevés ; images Compose locales sans chemin GitHub. Les consommateurs externes et la version déployée ne sont pas identifiables depuis ce checkout ; ne pas prétendre avoir vérifié leurs URLs. Continuer sur homelab-contr-le- comme autorisé. Le nom produit Master Dashboard est adopté ; nom module conservé.

## Implémentation

Extraction de createApp depuis index.ts sans changer les routes/middlewares. Le bootstrap conserve migrations, seed, WS et boucles ; les tests importent l’application sans les lancer. Trois lockfiles, npm ci, Node 22.23.5, images Docker Node 22 et installations npm ci. Lint ESLint 10 avec règles de correction ciblées, pas audit stylistique exhaustif. Vitest 5 pour HTTP/SQLite, Supertest, Playwright pour parcours frontend ; blocage réseau nock et fetch, connecteur Docker mocké. Aucun montage du socket réel.

## Résultats et limites

Windows Node 22 : typecheck/build backend/frontend réussis ; 21 tests HTTP/SQLite et deux parcours Chromium réussis. Défaut historique reproduit explicitement : suppression utilisateur avec préférences échoue sur FK ; le test de caractérisation n’est pas une validation fonctionnelle de cette suppression. Erreurs historiques supplémentaires du modèle de menace L0-B demeurent ouvertes (droits globaux, WS, secrets, socket, cache, erreurs connecteurs). Pas de correction L1-B anticipée.

Un échec initial du mock navigateur interceptait /src/api au lieu de /api : corrigé dans le harness puis deux parcours réussis. L’installation initiale des outils de lint signalait une version dépréciée ; mise à jour vers ESLint 10 compatible avec typescript-eslint 8.74 sans --force/legacy-peer-deps. Les avertissements des dépendances historiques prebuild-install/uuid sont distincts de cette nouvelle instrumentation.

La sauvegarde testée concerne SQLite fictif, WAL et restauration d’état ; pas un backup chiffré complet des moteurs et clés. Les tests navigateur utilisent des API simulées, pas une preuve d’intégration navigateur/backend. Les contrats API exercent le véritable Express et la vraie base fictive. Les connecteurs restants ne sont pas qualifiés. Les réserves L0-B restent applicables.

CI GitHub Actions **réussie le 27 novembre 2026** sur `770da422eab4404c2fe10d0db550e6eaad4c5e06` : [run 46018794915](https://github.com/Mattrix2211/homelab-contr-le-/actions/runs/46018794915). Trois installations npm ci, lint, typechecks, builds, 21 tests HTTP/SQLite, deux parcours Chromium, build Docker et démarrage avec --network none, /data éphémère et sans socket réussis. Artefact playwright-report disponible dans ce run. Les étapes de qualification n’ignorent aucun code d’échec ; seuls logs/cleanup tolèrent l’absence du conteneur. La réserve Linux de L0-B est levée pour ce périmètre, pas pour les intégrations réelles ni la restauration applicative complète.

Revalidation locale du 27 novembre : 21 tests et deux parcours réussis ; la sandbox Windows empêchait le lancement Chromium, puis l'exécution autorisée hors sandbox a réussi. 70 contrats API inventoriés. Le corps Express extrait a été comparé à la baseline : routes et ordre des middlewares inchangés. Empreintes du référentiel normalisées en LF pour vérification identique Windows/Linux.

## Runtime et retour arrière

Node 22 est un palier, fin de maintenance prévue au 30 avril 2027 (calendrier nodejs/Release). Avant cette date, qualifier Node 24 maintenu plus longtemps : matrice Linux/Windows, prébuild/compilation de better-sqlite3, migration/backup/restore, contrats et E2E. Si la dépendance actuelle ne convient pas, proposer une mise à niveau ciblée du binding et de son lockfile ; aucune migration de moteur de données implicite. Ne pas changer la cible sur la seule réussite du build TypeScript.

Avant toute migration structurelle future : point Git identifié et export SQLite restauré en isolation, puis plan compatible avec l’ancien schéma. L1-A ne change aucun schéma ; rollback par revert des commits L1-A en conservant le merge d’historique, sans reset/force push. Bundle local de baseline préparé hors dépôt comme point de restauration Git ; il ne remplace pas une sauvegarde des données.

## Revue de sortie et L1-B proposé

L1-B proposé après revue : autorisation serveur par espace/ressource et tests A/B sur API, WS, recherche, notifications, caches et règles. Définir migrations additives et restauration avant modification. Aucun début de L1-B. Validation PO requise sur résultats et réserves ; pas besoin de résoudre les POC métier pour avancer sur ce socle.
