# 02 — Cahier des charges fonctionnel

Priorités : P0 socle obligatoire ; P1 première version utile ; P2 extension ; P3 option. Chaque exigence est testable. Les champs métier restent configurables dans les limites du modèle et des permissions.

| ID | Priorité | Exigence | Critère d'acceptation |
|---|---|---|---|
| CORE-01 | P0 | Comptes individuels, espaces privés et partagés | Deux comptes ne voient que les ressources autorisées, y compris via API directe |
| CORE-02 | P0 | Activer/désactiver les modules et réordonner la navigation | Modification persistante ; désactivation sans perte de données |
| CORE-03 | P0 | Accueil personnalisable par utilisateur | Widgets ajoutés, retirés, réordonnés et restaurés sans code |
| CORE-04 | P0 | Configuration graphique des intégrations | URL, identifiant, secret, test, sélection des données, fréquence et état visibles ; secret masqué |
| CORE-05 | P0 | Recherche globale et notifications | Résultats filtrés selon les droits, accès à la ressource, notifications lues archivables |
| CORE-06 | P0 | Expérience responsive et accessible | Parcours testés sur iPhone et PC, clavier, lecteur d'écran, sans défilement horizontal global |
| CORE-07 | P0 | Export et restauration | Sauvegarde restaurée sur instance de test avec paramètres et données autorisés |
| LAB-01 | P0 | Préserver les fonctions Homelab existantes | Inventaire de régression signé ; aucune disparition silencieuse |
| LAB-02 | P0 | Actions techniques avec droits et confirmations | Un membre ordinaire ne peut ni lire les secrets ni redémarrer un conteneur |
| FIN-01 | P1 | Comptes, import et rapprochement | Import CSV répétable sans doublon ; aperçu avant validation ; annulation ou correction documentée |
| FIN-02 | P1 | Catégories, budgets et enveloppes | Montants réels et disponibles cohérents avec le moteur financier |
| FIN-03 | P1 | Dépenses partagées et personnelles | Répartition configurable ; transfert interne non compté comme dépense deux fois |
| FIN-04 | P1 | Abonnements et contrats | Coût mensuel/annuel, fréquence, prochaine échéance, rappel et statut |
| FIN-05 | P1 | Crédits et prévisions sur 12 mois | Échéances, hypothèses, dépenses prévues distinctes des transactions réelles |
| FOOD-01 | P1 | Inventaire par emplacement et lot | Quantités, unités, stock minimum et péremptions visibles et modifiables selon droits |
| FOOD-02 | P1 | Scan code-barres et réception | Produit connu ou inconnu traité ; même achat rejoué sans double ajout |
| FOOD-03 | P1 | Recettes et planification | Portions ajustables ; comparaison ingrédients/stock avec unités compatibles |
| FOOD-04 | P1 | Liste de courses partagée | Ajout manuel ou depuis menu ; rapprochement et validation de réception |
| FOOD-05 | P1 | Consommation et corrections de stock | Déduction après confirmation de consommation, jamais à la simple planification ; journal des corrections |
| ORG-01 | P1 | Calendrier Apple via connecteur à qualifier | Affichage des calendriers autorisés, fuseaux et récurrences ; écriture seulement après validation de faisabilité |
| ORG-02 | P1 | Tâches et rappels natifs | Responsable, échéance, priorité, récurrence, statut et historique |
| ORG-03 | P1 | Projets du foyer | Objectif, budget prévu/réel, tâches, jalons, membres ; dépenses liées sans duplication |
| HOME-01 | P2 | Home Assistant et énergie | Entités choisies graphiquement ; état et commandes autorisées ; coût estimé à partir de tarif configurable |
| PROP-01 | P2 | Gestion immobilière | Biens, loyers, charges, crédits liés, travaux ; cash-flow distinct de rentabilité et hypothèses affichées |
| CAR-01 | P2 | Véhicules | Kilométrage, carburant, entretien et échéances ; dépense liée au budget si autorisée |
| PET-01 | P2 | Animaux | Profil, poids, soins, rappels et dépenses ; aucune prescription médicale automatique |
| AUTO-01 | P2 | Automatisations sans code | Déclencheur, conditions compatibles, actions autorisées, simulation, activation et journal |
| AUTO-02 | P2 | Automatisations fiables | Cooldown, idempotence, limites de fréquence, désactivation ; pas de boucle infinie |

## Règles communes
- Montants en centimes ou décimal exact, devise explicite ; pas de calcul financier en flottants binaires.
- Date civile et fuseau Europe/Paris par défaut configurable ; stock en unités explicites avec conversions validées.
- Toute action irréversible ou à impact important exige confirmation ; les opérations destructives d'infrastructure restent dans les interfaces natives.
- Les pièces jointes ponctuelles sont optionnelles, limitées en taille/type et soumises aux permissions.
- Statuts : chargement, vide, non configuré, données anciennes, erreur, indisponible, succès.
- Les fonctionnalités non couvertes par une API doivent être signalées, non simulées par une interface trompeuse.


> Édition consolidée du 26 novembre 2026. Spécification cible, non déclaration de fonctionnalités livrées. Statut des décisions : [07-Decisions.md](07-Decisions.md). Preuves et limites : [20-Baseline-Branches.md](20-Baseline-Branches.md).

## Exigences transversales normatives

Ces identifiants complètent les identifiants initiaux, qui restent inchangés. Les autres documents référencent ces règles sans les redéfinir.

| ID | Priorité | Exigence | Acceptation |
|---|---|---|---|
| NFR-01 | P0 | Une identité, navigation, thèmes et composants Master Dashboard ; aucune iframe métier | Les parcours récupérés utilisent le shell MK, thèmes clair/sombre/système, sans second système graphique |
| NFR-02 | P0 | Réglages courants graphiques après bootstrap | URL, secrets masqués, droits, fréquence, test, suspension et reconnexion réalisables sans YAML/JSON/.env |
| NFR-03 | P0 | Permissions techniques indépendantes des permissions métier | Un administrateur technique sans partage explicite ne lit pas de finances privées via API, WS, recherche, notifications, exports, caches ou règles |
| NFR-04 | P0 | Agent technique séparé et limité | Backend métier sans socket Docker ; actions/cibles allowlistées, identité authentifiée, refus des commandes arbitraires |
| NFR-05 | P0 | Secrets chiffrés et restaurables | Clé hors base, rotation versionnée, secrets non retournés au navigateur, restauration testée avec clés de test |
| NFR-06 | P0 | États fiables et charge bornée | Distinguer erreur connecteur, donnée ancienne, non configuré et panne confirmée ; timeout, concurrence et taille bornés |
| NFR-07 | P0 | Évolution réversible | Baseline fixée, migration testée, sauvegarde restaurée, parité Homelab et validation PO avant bascule |
| NFR-08 | P1 | Autorités alimentaires uniques | Grocy gère les stocks ; Mealie recettes/menus ; un seul moteur de liste après POC ; jamais deux écritures autonomes du même mouvement |
| NFR-09 | P0 | Nommage et historique | Produit Master Dashboard ; module Homelab Control Center préservé ; renommage distant et branche cible uniquement après validation PO |
