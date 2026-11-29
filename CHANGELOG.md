# Notes de version

## 2.0.0-beta.1 — bêta pour recette utilisateur

Squale (ex-« HomeLab Control Center ») : gestion globale du foyer ; le homelab devient un module.

**Nom et identité** : le produit s'appelle **Squale** (icône : requin-marteau). Les installations créées par `scripts/install.sh` gardent le nom de projet Compose inscrit dans leur fichier
d'environnement ; seules les nouvelles installations prennent `squale` par défaut (images `squale-*:local`). Identifiants internes inchangés : format des archives `.mdbak`, clés de stockage.

### Modules
Accueil à widgets (grille personnalisable, ordre mobile distinct) · Finances (Actual Budget, un processus isolé par espace) · Alimentation (Grocy + Mealie,
scanner, réception en deux temps, batch cooking, planning→courses) · Organisation (tâches, projets, calendrier Calendar Card Pro, CalDAV) ·
Maison/énergie (Home Assistant) · Véhicules, Animaux, Immobilier (échéances, historique, renouvellement, lien finances) · Automatisations ·
Homelab · Foyers et espaces (privé/commun, niveaux par module) · Administration (sauvegardes chiffrées, intégrations, secrets).

### Installation et exploitation
- `scripts/install.sh` : installation isolée (projet, réseau, volumes, ports configurables), succès annoncé seulement après smoke tests ; HTTPS Caddy
  facultatif ; derrière un reverse proxy existant dont **Nginx Proxy Manager en conteneur** (`--proxy-network`) ; agent Docker **désactivé par défaut**,
  activable avec un périmètre de conteneurs obligatoire ; mode démo isolé à données fictives.
- `scripts/update.sh` / `scripts/rollback.sh` : sauvegarde chiffrée vérifiée avant toute modification, état courant conservé avant restauration, reprise sûre.
- Mots de passe : changement obligatoire proposé au premier accès ; secrets en coffre chiffré, jamais exposés au frontend.

### Qualification (CI GitHub, Docker réel, données fictives)
`qualify` (lint, typecheck, build, tests unitaires/intégration, e2e Playwright dont accessibilité axe) · `Installation qualification` (installation, mise à jour,
retour arrière, HTTPS, proxy, réseau de proxy, agent sur conteneurs fictifs, **images officielles Grocy et Mealie** et parcours métier complets).
Limites résiduelles : `docs/BETA.md`.

### Composants et versions
| Composant | Version |
|---|---|
| Squale (backend, frontend, agent, finance-worker) | 2.0.0-beta.1 |
| Node.js (images et CI) | 22.23.5 |
| Nginx (frontend) | 1.27-alpine |
| Caddy (profil `https`, facultatif) | 2.8.4-alpine |
| Calendar Card Pro (embarqué, MIT, non modifié) | 6.1.0 (`frontend/public/vendor/calendar-card-pro/NOTICE.md`) |
| Qualifiés en CI (épinglés par digest) | Grocy 4.7.1 (`lscr.io/linuxserver/grocy:4.7.1-ls352`), Mealie v2.8.0 |
| Actual Budget (`@actual-app/api`, dans `finance-worker`) | 26.11.0 |
