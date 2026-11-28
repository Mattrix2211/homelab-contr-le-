# Installation (Docker Compose)

Prérequis : Docker Engine + Compose v2, 1 Go de RAM, accès au socket Docker (uniquement pour le conteneur `docker-agent`).

```bash
git clone <dépôt> master-dashboard && cd master-dashboard
git checkout develop/master-dashboard
scripts/install.sh                      # HTTP sur http://localhost:8080
# ou, pour le PWA et le scanner iPhone (HTTPS obligatoire hors localhost) :
scripts/install.sh --https dash.home.lan
```

`install.sh` génère `JWT_SECRET`, `AGENT_KEY` et un mot de passe administrateur (écrits dans `.env`, droits 600, affichés une fois), lance
`docker compose up -d --build` et attend que le backend soit sain. Premier réglage : **Paramètres › Mot de passe**, puis la carte
« Premiers pas » de l'accueil.

## HTTPS (Caddy, profil `https`)
- `--https <hôte>` : certificat d'une autorité **interne** Caddy. Chaque appareil doit faire confiance à son certificat racine :
  `docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt .` puis l'installer (iPhone : envoyer le fichier, l'installer dans
  Réglages › Profil téléchargé, puis Général › Informations › Réglages de confiance des certificats).
- Domaine public : `--https dash.exemple.org --acme vous@exemple.org` (Let's Encrypt ; ports 80/443 joignables).
- En HTTPS le port 8080 n'est plus exposé qu'en local (`WEB_BIND=127.0.0.1`) et les cookies sont `Secure`.

## Mise à jour / retour arrière
```bash
scripts/update.sh                       # arrête le backend, archive les données dans backups/, reconstruit, relance
scripts/rollback.sh backups/data-AAAAMMJJ-HHMMSS.tgz   # restaure les données et la révision git correspondante
```
Les images de base sont figées (`node:22.23.5-alpine`, `nginx:1.27-alpine`, `caddy:2.8.4-alpine`). Sauvegarde applicative chiffrée
(base + Actual Budget + trousseau) : Administration › Sauvegardes (planification et copie WebDAV possibles).

## Données de démonstration
Instance de test uniquement : `BASE_URL=http://localhost:4000 node scripts/demo/seed.mjs` (données fictives ; ne pas lancer en production).

## Limites connues de cette procédure
- Les scripts et la configuration Compose ont été vérifiés (syntaxe, génération de `.env` avec un faux `docker`, `docker compose config`) ;
  **le démarrage complet sur un vrai démon Docker et la configuration Caddy n'ont pas été exécutés dans l'environnement de développement**
  (pas de démon). La CI construit les images ; la recette `docs/BETA.md` couvre le premier démarrage réel.
- Derrière Caddy, le limiteur de connexions voit l'adresse du proxy (pas celle du client).
