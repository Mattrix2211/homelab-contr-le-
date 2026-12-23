# Recette réelle du module Homelab — mise à jour, sauvegarde, retour arrière, vérifications

> Statut : **procédure préparée, jamais exécutée sur l'infrastructure réelle.** Tout ce qui précède a été qualifié sur données synthétiques et API simulées.
> Rien n'est déployé tant que vous ne le décidez pas. Révision cible : le dernier commit de `develop/master-dashboard` dont les trois workflows sont verts (indiqué dans `00_LIRE_EN_PREMIER.md`).

## 0. Avant de commencer
- Choisir un créneau où l'arrêt de Squale de quelques minutes est acceptable (les autres services ne sont pas touchés).
- Copier **hors du LXC** la phrase de passe `secrets/backup-passphrase.<projet>` (sans elle, les sauvegardes sont illisibles).
- Aucune variable `.env` à ajouter : toute la configuration se fait dans *Administration › Intégrations*.
- La migration **036** (fusions de ressources) s'applique seule au démarrage ; les migrations 001–035 sont inchangées.

## 1. Mise à jour (LXC Docker 100, en SSH)
```bash
cd <répertoire de Squale>
scripts/preflight.sh --env-file .env                      # lecture seule : Docker, disque, mémoire, secrets
scripts/update.sh --env-file .env --rev <REVISION> --auto-rollback
```
`update.sh` : contrôle de santé → **sauvegarde chiffrée copiée et re-vérifiée** → passage à la révision exacte → build → santé + smoke. Un échec déclenche le retour arrière automatique.
Depuis la bêta 2 (ancien `update.sh` sans `--rev`) : `git fetch origin && git show <REVISION>:scripts/bootstrap-update.sh | bash -s -- --env-file .env --rev <REVISION>`.

## 2. Sauvegarde manuelle (avant toute manipulation)
`scripts/update.sh` en fait une ; sinon *Administration › Sauvegardes › Créer*. Noter le nom `md-….mdbak`.

## 3. Retour arrière
```bash
scripts/rollback.sh backups/md-<horodatage>.mdbak
```
Vérifie l'archive (déchiffrement, empreintes, intégrité SQLite, version de schéma), sauvegarde l'état courant dans `backups/pre-rollback-*`, restaure, revérifie. Une archive altérée ou plus récente est refusée sans toucher aux données.
Après un retour arrière, la migration 036 est annulée avec la base : les fusions faites depuis sont perdues (elles étaient annulables une à une avant).

## 4. Vérifications dans l'ordre (≈ 30 min, lecture seule sauf mention)
Chaque ligne : cocher **Conforme / Écart** et noter la capture éventuelle.
1. **Administration › Diagnostic › Lancer** : aucun « Échec » ; noter les « À vérifier ».
2. **Cockpit** : 3 machines en ligne (Proxmox, Docker LXC 100, Home Assistant), NAS « arrêt volontaire » (jamais « en panne »), aucune grille vide à droite.
3. **Infrastructure** : vue du quotidien sans GarminIA, Whisper, Piper, Homarr, Glances ni Homelab Control Center. Boutons « Propositions (N) » et « Anciennes ressources (N) » : les afficher, vérifier que rien n'est supprimé, les masquer.
4. **Noms particuliers** : `frigate-old-old`, `npm`, `adguardhome` reconnus ; protections de Squale, NPM et AdGuard présentes (non retirables).
5. **LXC « docker »** : aucune proposition en doublon du LXC 100.
6. **Supervision › Sondes** : 8 cibles Prometheus dont le M710q « arrêtée volontairement » ; Home Assistant collecté. Pour un hôte « sans cible » ou « à confirmer », l'état affiché doit être le même sur Supervision, Capacité et Administration.
7. **Deux Uptime Kuma** : 192.168.1.24:3002 (interne) et 192.168.1.152:3001 (indépendante) listées séparément ; en cas de désaccord, il est affiché, pas fusionné.
8. **Capacité** : chaque disque indique sa couche (disque physique, volume logique, système de fichiers) sans double comptage ; une alerte de saturation s'accompagne d'un niveau ≠ « Normal » dans Capacité ; formulations en fourchette (« 20 à 26 jours »).
9. **NAS** : « dernière remontée » (contact) et « dernière mesure de disque » sont distinguées et datées ; ce sont deux sources différentes.
10. **Graphiques** (Supervision) : CPU, mémoire, réseau, disques, stockage ; comparer 2 machines ; sur téléphone, onglets Historique / Capacité / Sondes lisibles.
11. **Comptes** : opérateur (actions autorisées seulement), lecteur restreint (Carla : aucune ressource non accordée, y compris dans recherche, événements, widgets).
12. **Protections** (à ne tester qu'avec votre accord, sur un service non critique) : renommer un conteneur protégé ne retire pas sa protection.
13. **Performance** : chargement du Cockpit et de l'Infrastructure ressenti ; mémoire du conteneur backend (`docker stats`) stable sur 30 min.

## 5. Critères de décision
- **Go** : points 1–11 conformes.
- **Retour arrière** : échec du diagnostic, ressource inaccessible à un compte qui doit la voir, ou fuite vers un compte qui ne doit pas la voir (à signaler aussitôt).

---

## V4 — mise à jour adaptée à l'installation de référence (ajout du 22/12/2026)
> Statut : **préparée, jamais exécutée.** Aucune migration nouvelle dans la V4 (la dernière reste `036_node_merges.sql`) : la base n'est pas modifiée, le retour arrière ne perd donc aucune donnée.
> Révision cible : indiquée dans `00_LIRE_EN_PREMIER.md` (commit dont les trois workflows sont verts). Ne jamais mettre à jour sur « la dernière version de la branche ».

Installation de référence : répertoire `/opt/master-dashboard`, fichier `.env.beta`, projet Docker `md-beta`, LXC Docker 100 (192.168.1.24).

```bash
cd /opt/master-dashboard
git fetch origin
git status --short                                          # attendu : rien (aucune modification locale)
git rev-parse HEAD                                          # noter la révision actuelle (retour arrière manuel)
scripts/preflight.sh --env-file .env.beta                   # lecture seule : Docker, disque, mémoire, secrets
scripts/update.sh --env-file .env.beta --rev <REVISION> --auto-rollback
```
`update.sh` : santé initiale → **sauvegarde chiffrée copiée et re-vérifiée** → passage à la révision exacte → build → santé + smoke → retour arrière automatique en cas d'échec.
Copier **avant** la phrase de passe de sauvegarde (`secrets/backup-passphrase.md-beta`) hors du LXC.

### Vérifications spécifiques V4 (en plus des points 1–13 ci-dessus)
14. **Durées de fonctionnement** : Prometheus ≈ 1 j (dernier démarrage) et non 255 j ; Frigate et NPM idem. Panneau d'un conteneur (*Services*) : « Dernier démarrage », « Créé », « Redémarrages ». Attention : un conteneur créé il y a longtemps mais redémarré hier doit afficher « hier ».
15. **Panneau latéral du Cockpit** : cliquer sur la carte M83 *après avoir fait défiler la page* — le panneau est ancré au bord droit, en-tête et ✕ visibles, fond assombri sur toute la fenêtre, rien ne passe devant ; Échap ferme, la page retrouve sa position.
16. **Cockpit** : « Services » ne compte plus Matterbridge, Mosquitto, Zigbee2MQTT, TrueNAS (aucune source associée) comme « inconnus » : ils apparaissent « non suivis ». Glances et Homarr restent « conteneur introuvable » tant qu'ils ne sont pas archivés (action de votre part : *Infrastructure*).
17. **Alertes disque du Raspberry Pi** : plus de « /etc/hosts » : le message nomme la partition ; la page *Supervision › Capacité* indique pour chaque système de fichiers total / utilisé / libre et « source : node_exporter ». Si deux systèmes de fichiers ont la même taille et le même espace libre, ils sont fusionnés ; sinon ils restent deux disques (une vraie saturation n'est jamais masquée).
18. **Frigate** : n'apparaît plus « absent temporairement » (son conteneur `frigate-old-old` correspond au service « frigate »).
19. **Inventaire** : *Infrastructure › propositions* : chaque ligne explique pourquoi, à quoi elle ressemble, l'action recommandée. Le LXC « Docker » est rattaché au M83. **Ne rien valider avant d'avoir lu** ; « Valider les propositions certaines » affiche un récapitulatif avant d'agir.
20. **Disponibilité** (*Incidents*, fiche d'une ressource) : Glances, Homarr affichent « mesurée sur N j » au lieu de 99,99 % sur 30 j.
21. **Supervision** : s'ouvre sur une machine qui remonte une mesure (pas le M710q).
22. **Recréation d'un conteneur** (à ne faire qu'avec votre accord, sur un service non critique) : après un `docker rename x x-old` + nouvel `x`, `x-old` apparaît « Ancienne instance, remplacée par x » et ne fait pas passer les compteurs à 15/16.

### Raccorder le second Uptime Kuma (192.168.1.152:3001) après la mise à jour
*Administration › Intégrations › Uptime Kuma (2ᵉ instance)* : nom « Uptime Kuma HAOS », URL `http://192.168.1.152:3001`, point de vue **indépendant**, identifiants en écriture seule ; bouton *Tester* (lecture seule). Squale ne doit jamais fusionner les sondes des deux instances ; un désaccord est affiché. La sonde « HAOS » de la 1ʳᵉ instance reste une simple sonde de disponibilité.

### Déclarer le M710q volontairement éteint (à faire par vous, pas fait par Squale)
*Infrastructure › M710q › Arrêt volontaire* (interrupteur) — il disparaît des pannes, de la disponibilité (durée retirée du dénominateur) et des alertes ; une reprise inattendue est signalée. Pour une maintenance temporaire : *Planifier une maintenance* (motif obligatoire).

## V4.1 — points supplémentaires (après installation de la révision V4.1)
23. **Topologie** : boutons *Arbre / Vertical / Par machine* (choix mémorisé) ; sur écran large, « Par machine » met les machines côte à côte. Recherche : saisir un nom centre la carte. Sur téléphone : onglet *Naviguer* (fil d’Ariane, héberge / dépend de / utilisé par / lié à, logos).
24. **Centre de notifications** (cloche) : Échap le ferme et rend le focus ; un clic ailleurs (y compris sur le menu latéral) le ferme ; tient dans l’écran du téléphone.
25. **Planification** (fiche d’une ressource acceptée, administrateur) : ajouter un arrêt récurrent (ex. 22:00 → 07:00, jours choisis, fuseau), un arrêt exceptionnel, des heures de fonctionnement ; suspendre 24 h, désactiver, supprimer ; historique. Vérifier que l’arrêt prévu n’alerte pas et sort du dénominateur de disponibilité. **À essayer d’abord sur une ressource non critique.**
26. **Compte restreint (Carla)** : un conteneur « remplacé par » ne révèle plus le nom du successeur s’il n’est pas autorisé pour ce compte.
27. **Pages Cockpit / Supervision** : occupent toute la largeur sur grand écran ; listes de conteneurs lisibles sur tablette.
28. **Stockage du Raspberry Pi** : voir `STOCKAGE-RASPBERRY-PI.md` — vérifier sur la machine (`findmnt`, `df`) si `/etc/hosts` et `/tmp` sont réellement deux espaces ; la saturation de `mmcblk0p7` (87,4 %) est, elle, mesurée.

## V4.2 — points supplémentaires
29. **Infrastructure** : avec beaucoup de propositions, la carte est visible dès l'ouverture ; « Examiner » déplie la liste.
30. **Alertes disque du Raspberry Pi** : une seule alerte ; la fiche de capacité nomme la partition réelle (pas un libellé zram).
31. **Fiche Frigate › Historique** : courbes présentes (suivent `frigate-old-old`).
32. **Réseau** : plus de « Aucun hôte proxy » au chargement. **Stockage** : disques des machines mesurées. **Cockpit** : panneau machine › « Ouvrir dans l'infrastructure ».
