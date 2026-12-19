# B3-05d — Administration depuis Squale (conception + matrice de permissions)

Statut : **conception pour validation du PO — rien n'est développé**. Aucun nouvel accès (ni socket Docker direct, ni élargissement des droits Proxmox) n'est introduit.

## 1. Principes (hérités de l'existant)
- Tout passe par `engines/actions.ts::runAction` : contrôle du rôle (`minRole`), niveau de confirmation (1 immédiat, 2 confirmation, 3 destructif = **jamais câblé**, lien « Ouvrir l'interface native » seulement), **toujours** une ligne `audit_log` et une ligne `events`.
- Docker : uniquement via l'agent signé (HMAC, nonce, ensemble fermé d'opérations, `allowedNames`, `protectedNames`). Pas de `exec`, pas de shell, pas de création, pas de suppression.
- Proxmox : jeton lecture seule par défaut. Les actions invité (start/shutdown/reboot) existent déjà ; tout élargissement passe par un **jeton distinct**, ajouté volontairement par l'administrateur, jamais activé automatiquement.

## 2. Matrice des permissions

Légende rôle : **L** lecteur, **O** opérateur, **A** administrateur. Périmètre : « accordé » = ressource explicitement accordée au compte (niveau *contrôle*), « complet » = périmètre technique complet. Confirmation : 1 immédiat · 2 confirmer · 3 non câblé.

| Action | Existe aujourd'hui | Rôle min. | Périmètre | Niveau | Protections |
|---|---|---|---|---|---|
| Voir état, fiche, historique | oui | L | accordé (historique : complet) | — | filtré serveur |
| Lire les journaux d'un conteneur | oui (+ masquage des secrets, plafonds) | L | accordé | — | secrets masqués, 500 lignes / 200 Ko max |
| Démarrer un conteneur | oui | O | accordé (contrôle) | 1 | `allowedNames` agent |
| Redémarrer un conteneur | oui | O | accordé (contrôle) | 2 | `protectedNames` (Squale, agent, proxy, DNS) |
| Arrêter un conteneur | oui | O | accordé (contrôle) | 2 | idem + refus si critique **et** dépendances actives (aperçu des dépendants) |
| Pause / reprise | oui | O | accordé (contrôle) | 1 | `allowedNames` |
| Démarrer / arrêter / redémarrer une pile Compose | **non** | O | complet | 2 | agit conteneur par conteneur via les mêmes garde-fous ; ordre respectant `depends_on` ; piles protégées exclues |
| Démarrer / arrêter un invité Proxmox (LXC/VM) | oui | O | complet | 2 (arrêt) | refus sur l'invité qui héberge Squale ou le réseau/DNS/proxy ; jeton dédié |
| Marquer arrêt volontaire / maintenance | oui | A | complet | 1 | motif + fin obligatoires pour la maintenance |
| Ajouter / renommer / masquer / fusionner (topologie) | oui | A | complet | 1 | audit |
| Ouvrir l'interface native (Proxmox, Portainer, Grafana, NPM, AdGuard…) | oui (liens) | L | selon lien | — | liens non secrets uniquement |
| Voir les mises à jour disponibles | oui | O | complet | — | lecture |
| Appliquer une mise à jour d'image | **non** | A | complet | 3 | lien natif uniquement |
| Nettoyer images / cache / volumes | **non** | A | complet | 3 | **jamais automatique** ; estimation seule |
| Supprimer conteneur / volume / réseau / snapshot / sauvegarde | **non** | — | — | 3 | non câblé |
| Exécuter une commande arbitraire | **non** | — | — | — | **interdit** |
| Actions Proxmox d'administration (snapshot, sauvegarde, migration) | **non** | A | complet | 2/3 | après autorisation spécifique : jeton dédié + case « Autoriser l'administration Proxmox » (désactivée par défaut) |
| Actions rapides épinglées | oui | O | complet | selon action | niveau de l'action |

## 3. Protections transverses
1. **Services critiques** (`critical`) : arrêt/redémarrage = niveau 2 renforcé (saisie du nom de la ressource).
2. **Auto-protection** : Squale, son agent Docker, la ressource qui l'héberge et la chaîne réseau/DNS/proxy déclarées « chaîne d'accès » dans la topologie ne sont **jamais** arrêtables depuis Squale (refus serveur, message explicite) ; un redémarrage de la chaîne d'accès exige la confirmation renforcée *et* un lien vers l'interface native en secours.
3. **Aperçu d'impact** avant une action niveau 2 : liste des ressources dépendantes (via `depends_on` / `hosted_on`) et de celles qui se retrouveraient « arrêt inattendu ».
4. **Idempotence et double clic** : nonce côté agent (déjà), verrou par ressource côté serveur pendant l'action.
5. **Erreurs** : message explicite (jamais « échec » nu), état réel relu après l'action (`refreshSnapshot`), journal d'audit en cas d'échec aussi.
6. **Aucun élargissement silencieux** : un compte restreint garde ses droits ; une action exige le niveau *contrôle* accordé ressource par ressource **et** un rôle ≥ opérateur.

## 4. Points à valider par le PO
Liste des ressources « chaîne d'accès » ; piles Compose (opération groupée) : oui/non en première version ; autorisation Proxmox d'administration : jeton dédié oui/non ; aperçu d'impact obligatoire ; durée de conservation de l'audit (proposition : illimitée en SQLite, export mensuel).
