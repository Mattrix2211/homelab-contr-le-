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
