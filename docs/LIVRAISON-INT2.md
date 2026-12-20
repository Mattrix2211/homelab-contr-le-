# Livraison stabilisée int.2 (`2.0.0-beta.3-int.2`) — avant la mise à jour de l'infrastructure réelle

Version intermédiaire **identifiée** : `2.0.0-beta.3-int.2` (bas de la barre latérale et `/api/health`). La **révision exacte à installer** (40 caractères)
est donnée dans le rapport de livraison, dans `LISEZ-MOI.txt` et dans `reference.txt` de l'archive de recette V3 : c'est elle, et aucune autre, qui a été qualifiée.
Dernier état connu de votre installation : **bêta 2, commit `20b2a94`**. Aucune fusion dans `main`.

## Ce que contient cette livraison
- **Protection de Squale** à tous les niveaux (interface, API, agent Docker, automatisations, actions rapides) avec reconnaissance de soi indépendante des noms : `docs/PROTECTION-DE-SQUALE.md`.
- **Fiabilité de la supervision et de la recette** : un seul monde synthétique servi, une observation ancienne n'écrase jamais une plus récente.
- **Finitions** : titres explicites des graphiques, explication des mesures instantanées absentes, états de chargement jamais lus comme « aucun incident », libellés traduits.
- **Capacité** (collecteurs existants uniquement) : classements CPU/mémoire des conteneurs, occupation des disques, saturation estimée avec fourchette et confiance, seuils configurables : `docs/CAPACITE.md`.
- **Chemin de mise à jour depuis la bêta 2** : pré-contrôles, amorçage en une commande, retour arrière.
- Migrations **020 → 031** (additives ; la 026 supprime des tables créées après la bêta 2, donc sans données utilisateur) : aucune migration déjà appliquée n'est modifiée (001–019 vérifiées identiques).

## Mettre à jour depuis la bêta 2 (deux commandes)
La bêta 2 possède un `update.sh` qui ne connaît pas `--rev` : on exécute donc le script d'amorçage **depuis la révision cible**, sans toucher à votre dossier avant.
```bash
cd /chemin/vers/squale                      # votre dossier actuel (bêta 2), sur le LXC Docker
git fetch origin
git show <REVISION>:scripts/bootstrap-update.sh | bash -s -- --env-file .env.beta --rev <REVISION>
```
Facultatif, **avant** (ne change rien) : ajoutez `--check-only` pour ne lancer que les pré-contrôles.
Ordre exécuté, chaque étape s'arrête avant de rien changer si elle échoue :
1. la révision existe, avance **rapidement** depuis ce que vous exécutez, aucun fichier suivi n'est modifié ;
2. **pré-contrôles lus depuis la cible** (lecture seule) : Docker ≥ 20.10 (24+ conseillé), Compose ≥ 2.17, **espace disque** (3 Go minimum pour la reconstruction, 6 Go confortable), **place pour les sauvegardes**, **mémoire** disponible (1 Go minimum, 2 Go confortable), `.env.beta` présent et ses secrets non vides, **réseau externe du proxy** (`PROXY_NETWORK`, par ex. `npm_proxy`) existant, configuration Compose valide ;
3. déplacement exact sur la révision, puis `update.sh` de la cible : état de santé de la version en cours → **sauvegarde chiffrée vérifiée** (annotée avec la révision **bêta 2**) → reconstruction **une image à la fois** si moins de 4 Go sont disponibles → santé + smoke ;
4. si quelque chose échoue **avant** la sauvegarde, votre dossier est remis où il était ; après la sauvegarde, le message indique la commande de retour arrière.

Ce qui n'est **jamais** modifié : `.env.beta` (secrets, ports, `PROXY_NETWORK`, intégrations), la phrase de passe `secrets/backup-passphrase.*`, les volumes de données, les comptes et mots de passe. Les variables nouvelles (`SQUALE_PROTECTED_CONTAINERS`, `SQUALE_SELF_*`, `UPTIME_KUMA_2_*`) sont **facultatives** et vides par défaut : rien à reconfigurer.
Les mises à jour suivantes : `scripts/update.sh --env-file .env.beta --rev <REVISION>`.

## Retour arrière
```bash
scripts/rollback.sh --env-file .env.beta backups/md-….mdbak     # l'archive créée par la mise à jour (voir la dernière ligne « backups/… (verified; revision … ) »)
```
L'archive est vérifiée d'abord (phrase de passe, empreintes, intégrité, compatibilité) ; l'état courant est sauvegardé dans `backups/pre-rollback-*` ; la base **et le code** reviennent à la bêta 2 (`git checkout --detach 20b2a94`, lu dans `…mdbak.rev`). Rien n'est supprimé. Une archive d'une version plus récente que l'application est refusée sans toucher aux données.
Conserver la phrase de passe **hors de la machine** : sans elle, aucune archive ne s'ouvre.

## Qualification (ce qui est prouvé, et où)
| Point | Preuve |
|---|---|
| Migrations 020→031 sur une base au format bêta 2 : comptes, rôles, foyer (2 propriétaires + 1 membre), espaces, droits, calendriers, finances, Actual Budget, secrets octet pour octet, préférences et anciennes mises en page, intégrité SQLite, `foreign_key_check` | `tests/update-from-beta2.test.ts` (6 tests, tourne en local et en CI) |
| Sauvegarde chiffrée, vérification, restauration à blanc, refus d'une mauvaise phrase de passe, archive bêta 2 acceptée par la version cible | même fichier |
| Amorçage depuis un `update.sh` sans `--rev`, refus (révision inconnue, arbre modifié, non-avance rapide, env absent, disque/mémoire/réseau/secret), arbre remis en place avant sauvegarde | `scripts/qualify/bootstrap-guards.sh` (19 contrôles, démon Docker réel) |
| **Mise à jour réelle** : une installation bêta 2 construite depuis ses propres sources (réseau proxy externe, agent Docker) → cible → retour arrière → nouvelle mise à jour ; données, `.env`, phrase de passe et réseau conservés ; conteneurs de Squale protégés. Cette épreuve a **révélé un défaut réel** (le contrôle initial de `update.sh` refusait toute installation avec l'agent Docker), corrigé et verrouillé par un test | CI « Installation qualification », étape 7 (`scripts/qualify/update-from-beta2.sh`) |
| Protection de Squale sur de vraies installations Compose (standard, nom d'hôte personnalisé, sans étiquettes) | CI, étape 6 |
**Non qualifié sur votre infrastructure réelle** : par construction, rien n'a été lancé chez vous (Proxmox, TrueNAS, Home Assistant, Prometheus réels, NPM réel). La liste de contrôle ci-dessous sert à le faire.

## Liste de contrôle de la recette réelle (après la mise à jour, dans cet ordre)
1. **Accès** : se connecter avec les trois comptes (deux propriétaires, un membre) ; le membre ne voit pas l'administration.
2. **Foyer** : un seul foyer, deux propriétaires, un membre ; espaces privés/communs inchangés ; une tâche et un événement de calendrier existants sont toujours là.
3. **Finances** : comptes et soldes inchangés, Actual Budget joint (Administration › Intégrations › Tester).
4. **Mise en page** : l'ancien Accueil et l'ancien Cockpit s'affichent (sections inconnues ignorées, aucune perdue).
5. **Derrière NPM** : l'adresse publique répond, le WebSocket se connecte (le Cockpit se met à jour sans recharger), le cookie est `Secure`.
6. **Homelab › Administration › Protections** : la carte « Reconnaissance de Squale » dit *identifié*. Si elle dit « identification incomplète », renseigner `SQUALE_SELF_CONTAINER` / `SQUALE_SELF_STACK` / `SQUALE_HOST_GUEST` dans `.env.beta` (procédure sur l'écran). Vérifier qu'**aucun** bouton Arrêter/Redémarrer n'est proposé sur les conteneurs de Squale, de NPM, d'AdGuard et sur le LXC qui héberge Docker.
7. **Cockpit** : compteurs cohérents avec la réalité, arrêts volontaires séparés, mesures « — » plutôt que « 0 % » quand une source manque.
8. **Supervision › Capacité** : les classements apparaissent (cAdvisor si présent dans Prometheus, sinon l'agent) ; « historique insuffisant » est normal tant que Prometheus ne remonte pas à 7 jours.
9. **Incidents** et Uptime Kuma (2 instances) : un désaccord entre les deux est affiché comme tel ; aucune panne inventée.
10. **Sauvegarde** : Administration › Sauvegardes › créer, vérifier ; copier la phrase de passe hors machine.
11. **Retour arrière à blanc** (facultatif, sur copie) : `scripts/rollback.sh` n'est exécuté que si vous le décidez.

## Réserves connues
- Prévisions : extrapolation linéaire, jamais une certitude ; sans 7 jours d'historique, aucune date n'est proposée.
- Plus gros consommateurs de **stockage** par conteneur : non mesurable avec les collecteurs actuels (il faudrait `docker system df -v` côté agent) ; dit tel quel dans l'interface.
- Sur 8 Go (hôte) / 6 Go (LXC), la reconstruction s'exécute une image à la fois ; prévoir ~3 Go libres de disque pendant la mise à jour.
