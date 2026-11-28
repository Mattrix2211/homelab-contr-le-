# Installation (Docker Compose)

Prérequis : Docker Engine + Compose v2, `curl`, 1 Go de RAM. Node 22 uniquement pour charger les données de démonstration.

```bash
git clone <dépôt> master-dashboard && cd master-dashboard && git checkout develop/master-dashboard
scripts/install.sh                       # HTTP sur http://localhost:8080
```

`install.sh` génère les secrets (fichier d'environnement en mode 600), construit et lance la pile, puis **vérifie réellement l'installation**
(`scripts/smoke.sh` : services sains, application servie, API via le proxy, accès anonyme refusé, connexion administrateur, cookie `Secure` en HTTPS).
« Installé » n'est affiché que si ces contrôles passent. Premier réglage : **Paramètres › Mot de passe**, puis la carte « Premiers pas ».

| Besoin | Commande |
|---|---|
| Installation bêta isolée (conteneurs, réseau et volumes propres) | `scripts/install.sh --project md-beta --port 18080 --env-file .env.beta` |
| Démonstration (données fictives, projet et fichier d'environnement séparés) | `scripts/install.sh --demo` |
| Derrière **votre** reverse proxy (Nginx Proxy Manager…) | `scripts/install.sh --proxy https://dash.exemple.org` |
| HTTPS intégré (Caddy, facultatif) | `scripts/install.sh --https dash.home.lan` (`--acme vous@exemple.org` pour Let's Encrypt, `--http-port/--https-port` pour changer les ports) |
| Contrôle Docker (désactivé par défaut) | `scripts/install.sh --docker-agent --agent-scope "app-*,media-*"` |

## Nginx Proxy Manager (ou tout reverse proxy existant)
`--proxy <URL publique>` : l'application écoute sur `127.0.0.1:<port>` (changer avec `--bind`), les cookies sont `Secure` si l'URL est en HTTPS,
l'origine CORS est l'URL publique. Dans NPM : *Proxy Host* → domaine public, `http`, hôte `127.0.0.1` (ou l'IP du serveur si `--bind 0.0.0.0`),
port choisi, **Websockets Support** activé, onglet SSL : certificat + *Force SSL*. Aucune autre configuration.

## Agent Docker (limité et explicite)
Absent d'une installation par défaut. Avec `--docker-agent`, un **périmètre de noms de conteneurs est obligatoire** (`*` seul est refusé) ; seul ce
conteneur-là monte le socket Docker, via un protocole fermé (liste, journaux, start/stop/restart/pause/unpause), et ne peut pas agir sur lui-même
ni sur le backend. Qualifié en CI sur des conteneurs fictifs : action sur un conteneur du périmètre OK, refusée hors périmètre et sur le backend.

## HTTPS pour l'iPhone (PWA, scanner)
Caddy `--https` utilise une autorité **interne** : installer son certificat racine sur chaque appareil
(`docker compose -p <projet> cp caddy:/data/caddy/pki/authorities/local/root.crt .`, puis Réglages iPhone › Profil téléchargé, puis Général › Informations ›
Réglages de confiance des certificats). Avec un domaine public, utiliser `--acme`.

## Sauvegarde, mise à jour, retour arrière
Les archives sont celles du moteur de sauvegarde de l'application : **chiffrées** (scrypt + AES-GCM), contenant la base, les données Actual et le
trousseau. La phrase de passe est générée dans `secrets/backup-passphrase.<projet>` (mode 600, hors git, hors `backups/`) : **à copier hors de la machine**.
```bash
scripts/update.sh [--no-pull] [--auto-rollback]   # contrôle de santé → sauvegarde chiffrée copiée et re-vérifiée → git pull (erreurs visibles) → build → santé + smoke
scripts/rollback.sh backups/md-….mdbak           # vérifie l'archive, sauvegarde l'état courant (backups/pre-rollback-*), restaure, vérifie
```
Rien n'est modifié avant que l'archive passe toutes les vérifications (déchiffrement, empreintes, intégrité SQLite, compatibilité de schéma). Une archive
altérée ou issue d'une version plus récente est refusée sans toucher aux données. Le retour de révision git exige un arbre propre. `update.sh` ne
déclare le succès qu'après santé + smoke ; avec `--auto-rollback`, un échec déclenche le retour arrière.

## Qualification (CI `Installation qualification`)
Exécutée sur un runner GitHub avec un vrai démon Docker, données fictives uniquement : installation de démonstration isolée ; mise à jour puis retour
arrière (dont refus d'une archive altérée, archives privées et chiffrées) ; HTTPS Caddy sur ports personnalisés ; installation derrière proxy
(écoute loopback) ; agent Docker sur conteneurs fictifs ; **images officielles Grocy et Mealie** avec parcours complets (voir `docs/BETA.md`).

## Limites
- Derrière un proxy, le limiteur de connexions voit l'adresse du proxy.
- La procédure n'est pas qualifiée sur Podman ni sur macOS/Windows (Docker Desktop).
