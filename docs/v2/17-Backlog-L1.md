# Master Dashboard — backlog et proposition L1

Aucun sous-lot engagé. Ordre de priorité : sécurité et non-régression avant intégrations métier. Les lots sont qualifiables séparément, mais leurs dépendances explicites interdisent de les traiter comme tous indépendants.

## L1-A — Baseline et filet de non-régression

- Exigences : LAB-01, NFR-07.
- Périmètre : Fixer les références et fixtures ; automatiser typecheck/build et contrats Homelab ; documenter matrice de routes.
- Dépendances : Validation PO-01/02 ; Linux isolé.
- Risques : Confondre snapshot et version déployée.
- Acceptation : Build reproductible ; chaque parcours existant inventorié, fixtures sans secret.
- Tests attendus : Contrats routes/erreurs ; login/logout ; cockpit et actions simulées.
- Retour arrière : Aucun schéma changé ; revenir au commit de lot.
- Livrables : Manifeste, CI proposée puis validée, tests et inventaire signé.
- Charge indicative : 3–5 jours-personne.

## L1-B — Autorisation par espace et ressource

- Exigences : CORE-01/05, LAB-02, NFR-03.
- Périmètre : Modèle sujet/espace/ressource/action ; API, WS, caches, recherche et règles.
- Dépendances : L1-A ; attribution initiale PO-07.
- Risques : Fuite indirecte et accès cassés.
- Acceptation : Tous les canaux refusent le croisement A/B ; admin technique sans accès métier implicite.
- Tests attendus : Matrice 10, révocation WS, IDs devinés, cache après logout.
- Retour arrière : Migration additive ; sauvegarde préalable ; désactiver nouveau partage, restaurer si incompatible.
- Livrables : ADR détaillée, migration, middleware, contrats et tests.
- Charge indicative : 7–12 jours-personne.

## L1-C — Protection des secrets et sorties réseau

- Exigences : CORE-04, NFR-05/06.
- Périmètre : Coffre chiffré, clés versionnées, masquage ; validation URL, TLS, DNS/redirects et timeouts.
- Dépendances : L1-A/B ; gestion clés proposée.
- Risques : Perte clé ; SSRF ; faux succès notification.
- Acceptation : Aucun secret dans API/logs ; rotation et échec TLS testés ; test connecteur reflète résultat réel.
- Tests attendus : Clés fictives, rotation, restauration ancienne clé ; redirect interdit et DNS contrôlé.
- Retour arrière : Conserver anciennes clés ; rollback avec sauvegarde compatible ; jamais retour en clair.
- Livrables : Service secrets, politique réseau, contrats erreurs et runbook.
- Charge indicative : 5–8 jours-personne.

## L1-D — Isolation du contrôle technique

- Exigences : LAB-02, NFR-04.
- Périmètre : Agent limité ; backend sans socket ; cibles/actions allowlistées, authentification, délais et audit.
- Dépendances : L1-A/B/C ; hôte test Linux.
- Risques : Agent conserve pouvoir Docker élevé ; rejeu de commandes.
- Acceptation : Backend ne contrôle pas Docker directement ; commandes arbitraires refusées.
- Tests attendus : Client non autorisé, cible interdite, timeout, double demande ; non-régression lecture/action mock.
- Retour arrière : Désactiver actions ; revenir à image précédente en environnement isolé ; pas réexposer socket en production.
- Livrables : Agent, protocole typé, déploiement test et menace actualisée.
- Charge indicative : 6–10 jours-personne.

## L1-E — Migration et reprise vérifiables

- Exigences : CORE-07, NFR-05/07.
- Périmètre : Sauvegarde DB + configuration + clés de test ; migrations et procédure de restauration.
- Dépendances : L1-B/C ; PO-09 avant exploitation.
- Risques : Archive incohérente ou journal externe rejoué.
- Acceptation : Restauration vierge démontrée ; anciens points lisibles ; droits conservés.
- Tests attendus : Fresh install, upgrade, corruption, disque plein, perte processus, intégrité/FK, restauration chiffrée.
- Retour arrière : Arrêter écritures, restaurer point coordonné ; jamais downgrade aveugle.
- Livrables : Harness, preuves Linux, runbook et mesures RPO/RTO.
- Charge indicative : 4–7 jours-personne.

## L1-F — Shell et configuration unifiés

- Exigences : CORE-02/03/06, NFR-01/02.
- Périmètre : Tokens, navigation, états, formulaires et primitives accessibles ; module Homelab identifié.
- Dépendances : L1-A/B ; composants existants.
- Risques : Régression mobile ; deux thèmes concurrents.
- Acceptation : Shell unique ; réglages de présentation persistants ; aucun second routeur/thème.
- Tests attendus : Clavier, focus/contraste, mobile, préférences par compte, reset par défaut.
- Retour arrière : Feature flags présentation ; conserver préférences précédentes compatibles.
- Livrables : Catalogue UI, contrat de formulaire connecteur, captures/tests.
- Charge indicative : 5–8 jours-personne.

## L1-G — Fiabilité et clôture du socle

- Exigences : LAB-01, AUTO-01/02, NFR-06/07.
- Périmètre : Fraîcheur, panne vs erreur, polling borné ; aligner catalogue actions/dispatch ; corriger suppressions FK.
- Dépendances : L1-B/D/E/F.
- Risques : Déclenchement automatique erroné ; charge non bornée.
- Acceptation : Erreur connecteur ne déclenche pas panne confirmée ; opérations bornées ; parité signée.
- Tests attendus : Charge fictive, panne réseau, stale, cooldown/rejeu, suppression utilisateur avec préférences, suites complètes.
- Retour arrière : Suspendre automatisations ; revenir dernière image/schema compatibles ou restaurer.
- Livrables : Preuves CI/Linux, bilan parité, risques résiduels et rapport de lot.
- Charge indicative : 4–7 jours-personne.

## Ordre après L1

| Priorité | Lot | Résultat attendu | Charge indicative j-p | Porte de sortie |
|---|---|---|---|---|
| P0 | L2 catalogue/connecteurs graphiques | Activation facultative, test réel, secrets masqués, état/fraîcheur, fréquences et reconnexion | 8–15 | NFR-02 et intégrations Homelab configurables sans code |
| P1 parallèle isolé | POC Actual | Faisabilité modèle/SDK/isolation/import | 3–6 | Rapport reproductible, aucune banque promise |
| P1 parallèle isolé | POC Apple | Lecture, récurrences, partage ; écriture séparée | 3–6 | Capacités réellement prouvées |
| P1 parallèle isolé | POC alimentation | Autorité liste et réception sans doublon | 5–9 | PO-04 arbitré sur preuves |
| P1 | L3 finances | FIN-01 à 05 par tranches import, budget, partage, contrats, projection | 20–40 | POC + PO-05 ; rapprochement et non-double comptage |
| P1 | L4 alimentation | FOOD-01 à 05 par tranches de 18 | 25–45 | Parité convenue et réception qualifiée |
| P1 | L5 organisation | ORG-01 à 03 | 12–22 | Calendriers et projets sans duplication financière |
| P2 | L6 maison/patrimoine/véhicules/animaux | HOME/PROP/CAR/PET, un module facultatif à la fois | 20–40 | Modèles validés et droits par ressource |
| P2 | L7 automatisations métier | AUTO-01/02, simulation et journaux | 8–15 | Identité, idempotence et boucles testées |

L1 total : **34–57 j-p**. Hypothèses : un développeur expérimenté, disponibilité PO, accès Linux isolé, réutilisation réelle du code, pas de refonte framework, pas de connecteur bancaire sur mesure, pas de récupération de données réelles. Ajouter une réserve de 20–30 % pour incertitudes d'environnement/API ; ce n'est pas un engagement de délai. POC : 11–21 j-p supplémentaires si tous réalisés. Les estimations BonApp de 18 détaillent L4 et ne s'ajoutent pas à L4 : éviter le double comptage de charge. Licences et tests repris peuvent réduire la charge, les forks inconnus l'augmenter. Aucun calendrier ferme avant qualification cible.
