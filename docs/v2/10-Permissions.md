# Master Dashboard — matrice de permissions cible

Référence de politique détaillée pour CORE-01, LAB-02, NFR-03/04. Proposition d'attribution, modèle de séparation validé. Refus par défaut. Un utilisateur peut cumuler plusieurs rôles explicitement ; aucun héritage technique vers métier.

| Ressource/action | Propriétaire personnel | Membre foyer | Gestionnaire foyer | Opérateur technique | Admin technique |
|---|---|---|---|---|---|
| Finances personnelles | Lire/écrire les siennes | Non, sauf partage | Non, sauf partage | Non | Non |
| Ressources partagées | Selon membership | Lire ; écrire si accordé | Gérer dans le foyer | Non implicite | Non implicite |
| Partage d'un espace privé | Propriétaire | Non | Non | Non | Non |
| Invitation/permissions foyer | Non implicite | Non | Oui, dans son foyer | Non | Non |
| Hôtes, métriques, logs | Non implicite | Non | Non implicite | Lire les cibles autorisées | Gérer technique |
| Action infrastructure | Non implicite | Non | Non implicite | Allowlist + confirmation | Allowlist + confirmation |
| Intégration métier | Si droit de gestion espace | Non par défaut | Selon permission connecteur | Non implicite | État technique expurgé seulement |
| Secret en clair via API/UI | Jamais | Jamais | Jamais | Jamais | Jamais |
| Sauvegarde globale chiffrée | Non | Non | Non implicite | Non par défaut | Opération technique autorisée, pas lecture métier applicative |
| Export métier | Ressources personnelles autorisées | Ressources partagées autorisées | Selon portée | Non implicite | Non implicite |

Chaque décision serveur reçoit sujet, espace, ressource, action et capacités du connecteur. Filtrer AVANT pagination/agrégation, y compris compteurs et résultats de recherche. Les liens externes ne confèrent pas de droits.

WS : identité attachée à la connexion ; filtrage par message/abonnement ; révocation et changement de droits ferment ou recalculent les abonnements. Cache serveur : clé espace/portée ; cache client purgé au changement de compte. Notifications : destinataire autorisé lors de création ET lecture ; métadonnées expurgées. Export : même filtre que la lecture. Automatisation : identité explicite, droits réévalués à chaque exécution, suspension si révoqués.

Tests minimaux : deux membres A/B, deux espaces privés, foyer partagé et opérateur sans rôle métier ; accès par identifiant deviné, API directe, WS ouvert avant révocation, recherche, notification, export, cache après logout et règle créée avant retrait des droits. Attendu : refus ou absence sans révéler l'existence des ressources privées.
