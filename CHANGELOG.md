# Notes de version

## 2.0.0-beta.3-int.2 — livraison INTERMÉDIAIRE STABILISÉE (avant mise à jour de l'infrastructure réelle) — n'est pas la bêta 3
Identification : `2.0.0-beta.3-int.2` ; révision exacte à installer : rapport de livraison / `reference.txt` de l'archive V3 ; procédures : `docs/LIVRAISON-INT2.md`. Mise à jour depuis la bêta 2 (`20b2a94`) en deux commandes (`scripts/bootstrap-update.sh`).
**Migrations** : 020 à 031, additives (aucune migration appliquée n'est modifiée). **Variables nouvelles, toutes facultatives** : `SQUALE_PROTECTED_CONTAINERS`, `SQUALE_SELF_CONTAINER`, `SQUALE_SELF_STACK`, `SQUALE_HOST_GUEST`, `UPTIME_KUMA_2_*`.
Corrigé : Squale pouvait proposer l'arrêt de ses propres conteneurs quand son identification échouait (nom d'hôte personnalisé, pile absente des métadonnées, id changé après recréation, démarrage avant la première collecte, agent indisponible) — reconnaissance de soi par signaux indépendants, refus prudent quand elle est incertaine, garde côté agent Docker.
Corrigé : un rafraîchissement déclenché par une action remplaçait les données servies (19/20 services, 5/5 machines au lieu de 12/12, 4/4) ; une observation ancienne ne peut plus écraser une plus récente (backend et navigateur).
Corrigé (trouvé par la mise à jour réelle depuis la bêta 2) : `update.sh` — celui de la bêta 2 comme les suivants — s'arrêtait dès l'étape 1 dès que l'agent Docker était activé (le contrôle initial n'attendait pas l'agent) ; il l'attend maintenant. Si vous avez essayé de mettre à jour la bêta 2 avec l'agent et que cela a échoué à « the current installation is not healthy », c'était cette cause : le script d'amorçage la contourne.
Corrigé : « Aucun conteneur remonté » (Cockpit) et « Aucun conteneur en anomalie » ne s'affichent plus comme une confirmation rassurante quand Docker est indisponible ou que rien n'est autorisé pour le compte ; une erreur de lecture des anomalies n'est plus lue comme « aucune anomalie ».
Ajouté : capacité (classements de conteneurs, disques, saturation estimée avec fourchette et confiance, seuils configurables), pré-contrôles de mise à jour (disque, mémoire, Docker/Compose, réseau proxy externe).

## 2.0.0-beta.3-int.1 — livraison INTERMÉDIAIRE (B3-00, B3-01, B3-01b) — n'est pas la bêta 3
Identification : version `2.0.0-beta.3-int.1` (affichée en bas de la barre latérale et dans `/api/health`) ; révision précise à installer : voir `docs/LIVRAISON-INT1.md`.
**Migrations (additives)** : `020_finance_ops.sql` (clés d'idempotence), `021_infra.sql` (topologie), `022_infra_maintenance.sql` (motif de maintenance). Aucune migration destructive.
**Mise à jour** : `scripts/update.sh --rev <commit>` cible une révision précise (avance rapide exacte, jamais plus loin).
Ajouts de cette livraison par rapport à la bêta 2 : voir ci-dessous (comptes financiers, foyer, supervision, topologie, diagnostic, archive de recette). Réserves traitées avant livraison : fraîcheur « non confirmée » (A-17 reste ouverte), maintenance distincte de l'arrêt volontaire
(motif, fin, historique des alertes non levées), confidentialité testée sur API/WebSocket/recherche/topologie/alertes/notifications (fuites trouvées et corrigées : type, motifs et mesures d'un hôte vu par contexte), diagnostic « réel » / « simulé », export anonymisé durci contre les messages d'erreur tiers.

**Correctifs de revue indépendante (révision `3ae104c`)** : A-18 (P0) la page Infrastructure n'affiche que la topologie autorisée renvoyée par le backend — plus aucun nom, adresse ou relation en dur dans le frontend (scan de source + e2e viewer sans accès / à accès limité, contre-épreuve sur l'ancienne page) ;
A-19 mesures absentes affichées « — » (plus « 0 % ») ; A-22 diagnostic Docker en cinq contrôles distincts avec verdict global. Détail et procédure : `docs/LIVRAISON-INT1.md`.

## 2.0.0-beta.3 — en cours (programme B3, voir `docs/B3-AUDIT.md`)
Livré à ce jour (non publié) : Cockpit honnête (jamais « tout va bien » sans données) ; comptes financiers sans doublon (idempotence, renommer/clôturer/supprimer avec revue, correction d'un solde initial dupliqué sans virement) ;
gestion du foyer (homonymes refusés, copropriétaire, transfert, suppression d'un foyer vide) ; **modèle d'état par ressource** (arrêt volontaire sans alerte, non configuré/indisponible/inconnu/périmé distingués) ; **fondations de la topologie dynamique** ;
autorisation des noms/adresses/relations ; diagnostic non destructif avec export anonymisé (`docs/RECETTE-INFRA.md`) ; archive de recette visuelle reproductible, publiée en artefact CI (workflow « Recette visuelle »). Migrations : `020_finance_ops.sql`, `021_infra.sql` (additives).

## 2.0.0-beta.2 — correctif AdGuard Home (anomalie de recette réelle)

**Symptôme** : `adguard http 401 (2 ms)` malgré des identifiants valides (HTTP Basic accepté par `curl`).

**Causes (reproduites sur une vraie instance AdGuard Home)** :
1. Le connecteur ouvrait une session par cookie (`/control/login`) et la gardait en mémoire sans jamais l'invalider : un changement d'identifiants (ou une session
   invalidée par AdGuard Home) restait sans effet jusqu'au redémarrage, et un **mauvais** mot de passe était même annoncé « joignable ». Les sessions refusées par AdGuard
   sont des **401**, que le code ne rejouait pas (seul le 403 l'était).
2. L'activation/désactivation de la protection échouait côté Squale (« Unexpected token 'O' ») alors qu'elle réussissait sur AdGuard Home : la réponse est un « OK » en texte brut.
3. Un nom d'utilisateur collé avec un espace final, ou un utilisateur vide avec un mot de passe enregistré, produisait un appel non authentifié silencieux.

**Correctif** : authentification **HTTP Basic à chaque requête** (méthode documentée par AdGuard Home), sans état ni cookie ; préfixe d'URL (reverse proxy) conservé ; champs texte/URL
nettoyés à l'enregistrement ; message explicite pour un 401 (« identifiants refusés »), un 429 et l'utilisateur manquant ; aucune redirection suivie avec identifiants ;
formulaire sans remplissage automatique du navigateur ; `.env.example` ne préremplit plus de fausses adresses (192.168.1.x). Aucun identifiant ni jeton Basic dans les journaux (vérifié).

**Qualification** : tests de non-régression (changement d'identifiants, mot de passe changé côté AdGuard, UTF-8, préfixe, journaux) ; **instance AdGuard Home réelle** (binaire officiel en local,
image officielle `adguard/adguardhome` épinglée par digest dans le job CI `adguard`) : connecteur, parcours complet via Squale (mauvais/changé/corrigé, statistiques, bascule de protection, absence de secret dans les journaux).

**Mise à jour d'une installation existante (non destructive)** : aucune migration, aucune donnée touchée ; vos réglages AdGuard enregistrés sont conservés et fonctionnent tels quels.
```bash
scripts/update.sh        # santé → sauvegarde chiffrée vérifiée → git pull → build → santé + smoke ; --auto-rollback pour revenir seul en cas d'échec
```
Puis Administration › Intégrations › AdGuard Home › **Enregistrer et tester**. Retour arrière : `scripts/rollback.sh backups/<archive>.mdbak`.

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
| Squale (backend, frontend, agent, finance-worker) | 2.0.0-beta.2 |
| Node.js (images et CI) | 22.23.5 |
| Nginx (frontend) | 1.27-alpine |
| Caddy (profil `https`, facultatif) | 2.8.4-alpine |
| Calendar Card Pro (embarqué, MIT, non modifié) | 6.1.0 (`frontend/public/vendor/calendar-card-pro/NOTICE.md`) |
| Qualifiés en CI (épinglés par digest) | Grocy 4.7.1 (`lscr.io/linuxserver/grocy:4.7.1-ls352`), Mealie v2.8.0 |
| Actual Budget (`@actual-app/api`, dans `finance-worker`) | 26.11.0 |
