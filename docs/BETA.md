# Recette bêta (PC + iPhone) et limites

Une case = un parcours à jouer **sur une installation réelle** (HTTPS pour l'iPhone). Cocher uniquement ce qui a été constaté.

## PC (Chrome / Firefox, 1280 px)
- [ ] Installation isolée derrière **votre** Nginx Proxy Manager (`docs/INSTALL.md`, avec `--proxy-network` si NPM est en conteneur) : Proxy Host, Websockets, SSL ; `scripts/smoke.sh` sur l'URL publique ; connexion ; changement du mot de passe (« Premiers pas » se met à jour).
- [ ] Mise à jour puis retour arrière sur copie (`scripts/update.sh`, `scripts/rollback.sh`) : sauvegarde chiffrée, phrase de passe notée hors machine.
- [ ] Accueil : personnaliser (déplacer, redimensionner, retirer/ajouter, réinitialiser), recharger : la disposition est conservée.
- [ ] Foyer : modules, membre invité, espace personnel invisible pour les autres.
- [ ] Finances : import CSV, budget, vue d'ensemble. Alimentation : stock, courses, réception, planning (Grocy/Mealie réels).
- [ ] Calendrier : quatre vues, couleurs, comptes CalDAV réels (iCloud : mot de passe spécifique).
- [ ] Administration : intégrations (test de connexion ; AdGuard Home : mauvais mot de passe refusé avec un message explicite, mot de passe corrigé accepté sans redémarrage, bascule de protection), sauvegarde planifiée + restauration sur copie.
- [ ] Clair / sombre / système ; accent personnalisé (texte des boutons lisible).

## iPhone (Safari, HTTPS de confiance)
- [ ] Barre du bas : 3 favoris personnalisables, « Plus » ouvre le menu ; aucun défilement horizontal.
- [ ] Ajout à l'écran d'accueil (PWA) ; reconnexion ; thème système.
- [ ] Scanner de codes-barres (caméra) ; saisie en une main des courses.
- [ ] Aide « i » : feuille basse, fermeture ; formulaires avec clavier virtuel.
- [ ] Calendrier : vues semaine/agenda, jours d'autres mois lisibles ; accueil en colonne.

## Limites connues de la bêta
- Qualifié sur **simulateurs** seulement : CalDAV/iCloud, Home Assistant (pas d'instance réelle sans identifiants personnels). Qualifié sur **images officielles** en CI (Docker réel, données fictives) : Grocy 4.7.1 (linuxserver) et Mealie v2.8.0 — contrat API (30 appels) et 19 étapes de
  parcours complets via Squale (produit, stock idempotent, courses sans doublon, réception appliquée une fois, recette, planning, planning→courses).
  Aussi qualifié : Actual Budget (moteur réel), agent Docker sur conteneurs fictifs. **AdGuard Home** : qualifié sur une instance **réelle** (binaire officiel en local, image officielle `adguard/adguardhome` en CI : connecteur + parcours via Squale, voir `CHANGELOG.md` 2.0.0-beta.2), HTTP Basic uniquement ; image épinglée par digest dans la CI (`adguard/adguardhome@sha256:f00a586f…`). Non qualifié : Proxmox/TrueNAS/NPM réels, Grocy 3.x / Mealie 1.x.
- Pas d'essai WebKit/Safari automatisé (recette iPhone manuelle ci-dessus). Axe-core = contrôle partiel, pas une conformité WCAG.
- Calendar Card Pro : composant amont non modifié ; un défaut ARIA amont connu (lignes du mois) subsiste.
- Biens/véhicules/animaux : « Fait » garde l'échéance dans l'historique et renouvelle (période optionnelle, sans doublon) ; l'écriture vers
  Finances est idempotente et les écritures restées `finance:pending` après un plantage sont réconciliées automatiquement (avec les droits
  *actuels* de l'auteur, abandon audité sinon). Une écriture déjà publiée n'est plus modifiable en montant/date, et sa suppression exige une
  confirmation (la transaction Finances reste).
- Lighthouse (laboratoire, émulation mobile) : voir `docs/PROGRESS.md` ; ce n'est pas une mesure en conditions réelles.
- **Nginx Proxy Manager** : le raccordement (proxy sur l'hôte, ou réseau Docker partagé avec `--proxy-network`) est qualifié en CI avec un conteneur client sur le réseau du proxy ;
  **aucune instance NPM réelle** (interface, certificats, Websockets) n'a été exercée : c'est le premier point de la recette.
- Images tierces : Grocy et Mealie sont épinglés par digest dans la CI ; les images de base (Node 22.23.5, Nginx 1.27, Caddy 2.8.4) le sont par version seulement.
  Qualification Grocy/Mealie : une version de chaque, premier démarrage sur base vide ; pas de migration depuis une instance existante.
- Installation qualifiée sur Docker Engine + Compose v2 (Linux, runner GitHub) uniquement : ni Podman, ni Docker Desktop macOS/Windows, ni ARM.
- Revue graphique : tous les modules ont été inspectés sur la galerie (`docs/demo/`, ordinateur/iPhone, clair/sombre, données fictives) ; pas de revue sur appareil réel ni sur Safari.
  Quelques aides contextuelles restent en texte visible lorsqu'elles décrivent une contrainte ou un état vide (voulu).
- Mode démo : projet, fichier d'environnement, port et volumes séparés (`scripts/install.sh --demo`), données fictives uniquement ; ne pas l'utiliser pour de vraies données.
- Les identifiants de démonstration ou générés sont à changer au premier accès ; la phrase de passe des sauvegardes (`secrets/backup-passphrase.<projet>`) n'est pas récupérable si elle est perdue.
- Les connecteurs **Nginx Proxy Manager** (jeton en cache jusqu'à expiration) et **WireGuard** (session en cache) n'ont pas été audités avec le même scénario « identifiants modifiés » qu'AdGuard Home : à traiter si la recette révèle le même symptôme.
