# B3-05d — Administration centralisée

Principe : **aucun nouveau mécanisme d’action**. Tout passe par `engines/actions.ts` (rôle, niveau de confirmation, audit, événement). Ce lot ajoute des garde-fous, des permissions dédiées et une page de pilotage.

## Ce qui est livré

| Besoin | Réalisation |
|---|---|
| Voir les métriques | Existant (fiches, Cockpit) |
| Voir les journaux, permission dédiée | `logs.view` (table `user_permissions`). Les comptes qui pouvaient déjà lire les journaux le gardent (migration 030) ; un nouveau lecteur ne l’a pas par défaut. Journaux toujours expurgés (`logRedaction`). |
| Démarrer / redémarrer / arrêter un conteneur | Existant, rôle opérateur, confirmation niveau 2 pour arrêt/redémarrage. **Refus 409 si la ressource est protégée.** |
| Maintenance, arrêt volontaire | Existant sur la fiche ressource (motif obligatoire) ; le centre liste les maintenances en cours et les arrêts volontaires. |
| Mises à jour disponibles | Lecture seule (`/updates`). Squale ne les applique jamais seul. |
| Interfaces natives | Liens `LINK_*_URL` existants. |
| Liste de protections | `protected_resources` (admin) + protections **obligatoires calculées** |
| Proxmox | Actions préparées et protégées : interrupteur global **désactivé par défaut** + permission `proxmox.actions`. Le jeton Proxmox n’est jamais élargi par Squale ; s’il est en lecture seule, Proxmox refuse. |
| Historique des changements | `/administration/changes` : audit filtré (infra, admin, conteneurs, machines, incidents), sans les paramètres libres. |

## Protections obligatoires (non contournables)

Calculées à chaque appel, **sans ligne en base** : aucune API ni UI ne peut les retirer (`DELETE` → 403 `mandatory_protection`).
- le conteneur qui exécute Squale (nom d’hôte du conteneur) et **toute sa pile Compose** (backend, agent Docker, interface, proxy d’accès) ;
- `SQUALE_PROTECTED_CONTAINERS` (liste de noms, pour les cas atypiques) ;
- le proxy inverse et le DNS (registre + ressources critiques dont le nom correspond) ;
- la machine (LXC/VM) qui héberge Docker ;
- les dépendances (`depends_on`) de ces ressources.
Elles bloquent arrêt, redémarrage, pause, extinction, **pour tout le monde y compris administrateur et automatisations** (point d’étranglement unique : `runAction`). Le démarrage reste possible. Chaque refus est audité (`protected_resource:mandatory|custom`).

## Volontairement absent
Suppression de volume ou de conteneur, purge automatique, terminal libre, accès supplémentaire au socket Docker, modification des droits d’un jeton externe.

## Compléments étudiés (§7)

| Sujet | Décision |
|---|---|
| Centre de mises à jour | Intégré en lecture seule (existant) ; application manuelle hors Squale. |
| Certificats, sauvegardes, AdGuard, Uptime Kuma, disque Docker | Déjà couverts par les widgets B3-05b. |
| Disponibilité mensuelle | `/incidents/availability` (jours paramétrables) + onglet Incidents des fiches. |
| Historique des changements de configuration | Intégré (ci-dessus). |
| Prévision de saturation disque | Pas de nouveau service : requête Prometheus `predict_linear` (étude L1). À brancher quand la rétention réelle est connue ; à qualifier sur l’infra de l’utilisateur. |
| Classement des plus gros consommateurs | Déjà possible via les séries CPU/RAM par conteneur ; widget dédié non fait : demande un choix de fenêtre à valider avec des données réelles. |
| Découverte d’appareils réseau | Source existante : clients AdGuard Home. Ne rien inventer : seules les relations confirmées sont affichées. Un scan actif (nmap/ARP) demanderait un conteneur privilégié sur le réseau : **coût et risque à présenter avant** — non engagé. |
