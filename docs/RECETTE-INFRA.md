# Recette sur l'infrastructure réelle — procédure de diagnostic (B3-01b)

Objectif : vérifier **en lecture seule** que la chaîne *intégration → collecte → normalisation → autorisation → états → API → interface* reflète votre
infrastructure réelle, avec des comptes administrateur, opérateur et lecteur. **Aucun mot de passe, jeton ni secret n'est demandé** : tout s'exécute dans Squale avec
votre propre session. À réaliser sur une livraison intermédiaire stabilisée (mise à jour via `scripts/update.sh`, sauvegarde chiffrée automatique) ; aucun déploiement n'est fait sans votre accord.

## 1. Diagnostic (administrateur, 2 minutes)
*Administration › Diagnostic › Lancer le diagnostic.* Lecture seule ; un lancement toutes les 5 s au plus ; chaque intégration activée est interrogée une fois. Un **résultat global** résume tous les contrôles du même passage ; une étape dont l'amont a échoué est « Ignorée » (non jugée), jamais « OK ». Les contrôles **simulés** (autorisations) appliquent les règles à des droits synthétiques : ils prouvent la règle, pas votre infrastructure ; tous les autres sont **réels** (requête réelle à l'instant T).

| Groupe | Contrôle | Résultat attendu sur votre infrastructure | Si « À vérifier » / « Échec » |
|---|---|---|---|
| Intégrations | une ligne par intégration (désactivée = « Ignoré ») | OK pour celles que vous utilisez | message de l'intégration ; identifiants/URL dans *Intégrations* |
| Collecte | Fraîcheur de la dernière collecte | OK (< 30 s) | > 120 s : boucle de collecte arrêtée → journaux du backend |
| Collecte | Ressources remontées | machines/services/conteneurs > 0 et au moins un « operational » | 0 : aucune ressource accordée/configurée |
| Collecte | Docker : agent joignable | OK | « Agent injoignable » : agent arrêté, adresse, réseau Docker |
| Collecte | Docker : authentification | OK | clé refusée (clé différente des deux côtés) ou horloges désynchronisées |
| Collecte | Docker : moteur répond via l'agent | OK | le moteur Docker ne répond pas derrière l'agent |
| Collecte | Docker : conteneurs remontés par l'agent | N > 0 | 0 : périmètre `AGENT_ALLOWED_CONTAINERS` vide |
| Collecte | Docker : conteneurs exploitables dans Squale | OK | l'agent en remonte mais la collecte non : attendre un cycle (10 s) |
| Collecte | Remontée Proxmox (VM / LXC) | N invités | 0 invité : droits du jeton `PVEAuditor` sur `/vms` ou `/nodes` |
| Collecte | Métriques Prometheus par machine | une cible active par machine | « sans cible » : job/instance Prometheus ; « arrêtée » : `node_exporter` |
| Collecte | Machines avec des données exploitables | n/n | machines « non configurées » : intégration manquante |
| Autorisations | profil sans accès / profil avec un service | « ne voit rien » / « ce service seul, hôte sans adresse » | **Échec = fuite de métadonnées : à me transmettre sans délai** |
| Topologie | cohérence, propositions, machines supervisées | OK ; propositions = équipements découverts à valider | parent/relation invalide |

## 2. Comptes (administrateur, opérateur, lecteur restreint)
Pour chaque compte, ouvrir *Cockpit*, *Infrastructure*, *Services* et noter :
1. **Administrateur / opérateur (accès technique complet)** : le Cockpit doit montrer **toutes** vos machines et services. Si ce n'est pas le cas, noter lesquels manquent et l'état affiché
   (« Non configuré », « Indisponible », « Inconnu »…) : la raison est affichée sous la carte.
2. **Lecteur restreint sans accès accordé** (cas de Carla) : le Cockpit doit afficher **« ACCÈS NON ACCORDÉ »** (jamais « Tout va bien ») et les pages Services/Infrastructure
   « Aucune ressource accordée à votre profil » — **aucun nom de machine, adresse ni relation** n'apparaît (A-18). Accorder un service à ce compte : seul ce service apparaît, avec sa machine **sans adresse IP ni rôle**.

## 2 bis. Action facultative et **non** en lecture seule — arrêt volontaire / maintenance
Cette action **modifie** la configuration (une ligne de journal d'audit est écrite ; elle est réservée à l'administrateur et réversible). Ne la faire que si vous le souhaitez :
marquer un TrueNAS volontairement arrêté via `PATCH /api/infra/nodes/<id>` avec `{ "expected": "stopped" }` (ou une maintenance : `maintenanceUntil` futur + `maintenanceReason`) ; état « Arrêt volontaire » / « Maintenance », **aucune alerte** ;
pour annuler : `{ "expected": "running", "maintenanceUntil": null }`. Interface de gestion : B3-05. Aucune étape de lecture seule ci-dessus ne dépend de cette action.

## 3. Cohérence du Cockpit et de la topologie
- Comparer les compteurs « machines/services en ligne » à la réalité ; chaque ressource non verte doit avoir une raison lisible.
- *Topologie* (lecture, en attendant l'interface B3-05) : ouvrir `/api/infra` connecté en administrateur : nœuds `accepted` (supervisés), `proposed` (découverts, à valider),
  `hidden`/`archived`, et pour chaque nœud `live.state`. Les conteneurs déjà liés à un service connu ne sont **pas** reproposés ; un conteneur qui disparaît n'est **jamais** supprimé.

## 4. Ce qu'il faut me transmettre
1. Le **résumé du diagnostic** : l'export `Administration › Diagnostic › Exporter (anonymisé)` (JSON : compteurs, états, durées ; **ni nom, ni adresse, ni e-mail, ni URL, ni secret**).
2. L'archive de captures : *GitHub › Actions › Recette visuelle › Run workflow* (artefact `squale-recette-visuelle`, données **synthétiques** uniquement) — ou vos propres captures de la recette.
3. Pour chaque écart : page, compte utilisé, état affiché, état réel attendu.

## 5. Critères de clôture des anomalies A-04 et A-05
Closes **uniquement** après cette recette réelle : (a) le Cockpit de l'administrateur et de l'opérateur montre les machines et conteneurs réels ; (b) le compte restreint voit exactement ce qui lui est accordé ;
(c) chaque ressource non verte a une raison affichée ; (d) le diagnostic ne présente aucun « Échec » inexpliqué.

## 6. Garanties
Lecture seule (hors l'action facultative 2 bis, auditée) · aucun secret demandé ni exporté · identité = votre session · Prometheus reste la source des historiques (aucune base de séries temporelles ajoutée) · permissions `PVEAuditor` et isolation de l'agent Docker inchangées.
