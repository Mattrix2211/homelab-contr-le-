# Protection de Squale contre sa propre interruption

Stabilisation avant la mise à jour du Homelab. Ce document répond à la revue de l'archive V2 (« squale-backend / frontend / agent présentent Arrêter et Redémarrer »).

## Verdict de l'audit

| Question | Réponse |
|---|---|
| Le défaut venait-il seulement du simulateur ? | **Non.** Le simulateur le révélait (il ne fournissait ni hôte, ni pile, ni étiquette), mais le code avait deux faiblesses réelles. |
| Faiblesse 1 | L'identité du backend reposait sur `os.hostname()` : un `hostname:` personnalisé dans Compose, `network_mode: host` ou un identifiant non préfixé laissait Squale **non reconnu**, donc sans aucune protection (échec silencieux « ouvert »). |
| Faiblesse 2 | La cible d'une action était comparée à l'inventaire par `id === cible`. Une référence sous une autre forme (**identifiant complet de 64 caractères**, préfixe, casse du nom) n'était pas reconnue, mais l'agent Docker, lui, la résolvait : l'API directe contournait la protection. |
| Faiblesse 3 (interface) | Les boutons étaient masqués d'après la liste des protections, absente pour un compte restreint et pendant son chargement. |
| Faiblesse 4 (agent) | L'agent ne protégeait que les noms `*docker-agent*` / `*backend*` et son propre `HOSTNAME` : `md-beta-frontend-1` n'était pas protégé au niveau de l'agent. |

Les noms `md-beta-*`, `npm`, `adguardhome`, `LXC 100` ne sont **codés nulle part** : ils sont reconnus par les mécanismes ci-dessous.

## Reconnaissance : plusieurs indices indépendants

Le backend se reconnaît par la combinaison de (`engines/selfIdentity.ts`) :

1. `SQUALE_SELF_CONTAINER` (réglage explicite : nom ou identifiant) ;
2. l'identifiant lu dans ses propres montages `/containers/<id>/hostname|hosts|resolv.conf` ou son cgroup (jamais « n'importe quel hexadécimal de 64 caractères » : un hôte Docker les liste tous) ;
3. le nom d'hôte ;
4. l'étiquette `com.squale.role=core`, posée par le fichier Compose fourni sur backend, frontend, agent et Caddy ;
5. l'agent Docker, qui marque **son propre conteneur** (`self`) dans l'inventaire ;
6. la **pile Compose** de ce qui précède : tous ses conteneurs sont Squale ; si la pile est absente des métadonnées, les conteneurs qui partagent le réseau **privé** du backend (hors `bridge`, `host`, `none`) ;
7. `SQUALE_SELF_STACK` (réglage explicite de la pile).

S'y ajoutent, inchangés : proxy inverse et DNS nécessaires (registre + topologie), machine qui héberge Docker (`SQUALE_HOST_GUEST` ou nœud marqué hôte Docker), dépendances indispensables, et `SQUALE_PROTECTED_CONTAINERS`.

## Comportement conservateur (quand l'identité n'est pas certaine)

| État | Signification | Effet |
|---|---|---|
| `identified` | conteneur du backend retrouvé | protections normales |
| `stack` | backend non retrouvé directement, mais sa pile l'est (étiquette / agent / pile) | toute la pile protégée |
| `unknown` | exécution en conteneur, aucun indice | **tout arrêt / redémarrage / pause de conteneur refusé**, avec explication et remède |
| `no_inventory` | inventaire Docker vide (démarrage, agent injoignable) | idem, jusqu'à la première collecte |
| `not_containerised` | processus hors conteneur (développement) | rien à protéger côté Docker |

De plus : une cible **absente de l'inventaire** (conteneur recréé, identifiant périmé) est refusée (« actualisez la liste ») au lieu d'être transmise à l'agent ; et dans un conteneur, si la machine hôte de Docker est inconnue, les arrêts/redémarrages de **machines** sont refusés (réglage : nœud « hôte Docker » ou `SQUALE_HOST_GUEST=lxc/100`). Le démarrage n'est **jamais** bloqué.

## Couches (toutes testées)

| Couche | Mécanisme |
|---|---|
| Interface | le serveur calcule `container.guard` dans chaque instantané (jamais le navigateur) : badge « Protégé » ou « Arrêt non proposé » **avec la raison visible**, boutons absents ; vaut aussi pour les comptes restreints et pendant le chargement |
| Backend / API directe | `runAction` (point unique) → 409 `protected_resource`, audité ; références normalisées (nom, casse, id court/complet, préfixe) |
| Frontière d'intégration | `performContainerAction` revérifie la même règle : même un futur appelant qui oublierait `runAction` est refusé |
| Agent Docker | refuse stop/restart/pause sur : lui-même (id, quel que soit son nom), tout conteneur `com.squale.role`, toute la pile Compose de l'agent ; s'il ne sait pas qui il est : `identity_unknown` (conservateur) |
| Automatisations / actions rapides | refus **dès la création** (409) ; une règle antérieure est refusée à l'exécution et auditée |

## Qualification

- `tests/protection-identity.test.ts` (16) : nom d'hôte personnalisé, identification incomplète, pile absente des métadonnées, recréation (nouvel id), démarrage avant la première collecte, alias d'identifiant par l'API, automatisation, actions rapides, frontière d'intégration, vue administrateur, hôte Docker inconnu, lecture de l'identifiant dans `/proc`.
- `tests/agent.test.ts` : auto-protection de l'agent (identité, étiquette, pile, identité inconnue).
- `tests/monitoring-concurrency.test.ts` : une observation ancienne n'écrase jamais une plus récente.
- `scripts/qualify/protection-agent-real.mjs` : **vrai démon Docker**, conteneurs jetables `pqx-*` / `pqfree-*`, agent réel (8 contrôles). Un défaut réel y a été trouvé et corrigé : sur un hôte Docker, l'ancienne lecture de `/proc` reconnaissait *tous* les conteneurs comme Squale.
- `scripts/qualify/protection-docker.sh` : **vraies installations Compose isolées et jetables** (projets `pqp`, `pqh`, `pqn`, ports 18095-97, motifs de noms de l'agent neutralisés) : installation standard, nom d'hôte personnalisé, nom d'hôte personnalisé **sans** étiquettes (ancien Compose). 15 tentatives d'API par conteneur Squale (nom, majuscules, id court, id complet, préfixe × stop/restart/pause), appels signés directs au protocole de l'agent, recréation du frontend, agent arrêté puis relancé, conteneur jetable ordinaire pilotable. Exécuté en CI (étape 6 de « Installation qualification »). **Jamais** exécuté sur le Homelab.

## Réglages (tous optionnels)

```
SQUALE_SELF_CONTAINER=   # nom ou identifiant du conteneur backend, si « identification incomplète » est affichée
SQUALE_SELF_STACK=       # projet Compose de Squale
SQUALE_HOST_GUEST=lxc/100  # machine (LXC/VM) qui héberge Docker
SQUALE_PROTECTED_CONTAINERS=a,b   # conteneurs supplémentaires toujours protégés
```
Administration › Protections affiche comment Squale s'est reconnu, les indices utilisés et le conseil à suivre si la reconnaissance est incomplète.
