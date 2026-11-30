# Livraison intermédiaire 2.0.0-beta.3-int.1 (B3-00 + B3-01 + B3-01b + A-18/A-19/A-22)

**Ce n'est pas la bêta 3.** Aucune fusion dans `main`, aucun déploiement sans votre accord ; rien n'est modifié sur votre infrastructure par ce document.

## 1. Révision à installer
| | |
|---|---|
| Version | `2.0.0-beta.3-int.1` (barre latérale, `/api/health`) |
| Branche | `develop/master-dashboard` |
| **Commit à installer** | `3ae104cbe34824ca562c699646b44b53d4c0d752` (abrégé `3ae104c`) |
| Migrations ajoutées depuis la bêta 2 | `020_finance_ops.sql`, `021_infra.sql`, `022_infra_maintenance.sql` (additives, aucune destructive) |
| Compose / Dockerfile / agent | **inchangés** depuis la bêta 2 (compatible avec : `.env.beta`, projet `md-beta`, overlay `PROXY_NETWORK`, profil `docker-agent`, pile Grocy + Mealie indépendante) |

Les commits poussés **après** `3ae104c` ne contiennent que de la documentation (`git diff --stat 3ae104c..<tête> -- . ':!docs' ':!CHANGELOG.md'` doit être vide) : l'installation par `--rev` reste sur `3ae104c`, même si la branche avance.

## 2. Niveaux de preuve (à ne pas confondre)
| Niveau | État |
|---|---|
| Implémenté | oui |
| Testé localement (`npm run qualify` : lint, typecheck, build, 308 tests vitest ; 28 e2e Playwright) | oui, sur `3ae104c` |
| Qualifié en CI (`Squale qualification` #103, `Installation qualification` #44) | **oui** (§ 8) |
| Validé sur votre infrastructure réelle | **non** : A-04, A-05, A-17 restent ouvertes jusqu'à la recette `docs/RECETTE-INFRA.md` |
| Accepté par le PO | non |

Nouveautés depuis la revue : A-18 (topologie uniquement issue du backend, plus rien en dur dans le frontend), A-19 (« — » sans mesure), A-22 (diagnostic Docker par étapes, verdict global). Le diagnostic Docker est testé contre un agent **factice local**, pas contre un agent réel.

## 3. Avant de commencer (sur votre serveur)
```bash
cd /opt/master-dashboard
git status --short            # doit être vide
grep -E '^(COMPOSE_PROJECT_NAME|PROXY_NETWORK|COMPOSE_PROFILES|DOCKER_ENABLED)=' .env.beta
ls secrets/backup-passphrase.md-beta   # la phrase de passe de sauvegarde (mode 600) doit exister
```
Attendu : `COMPOSE_PROJECT_NAME=md-beta`, `PROXY_NETWORK=<réseau de votre NPM>`, `COMPOSE_PROFILES=docker-agent`, `DOCKER_ENABLED=true`.

## 4. Mise à jour (sauvegarde chiffrée vérifiée automatique)
```bash
cd /opt/master-dashboard
git fetch origin
scripts/update.sh --env-file .env.beta --rev 3ae104cbe34824ca562c699646b44b53d4c0d752 --auto-rollback
```
Le script : contrôle de santé → **sauvegarde chiffrée vérifiée** (`backups/md-*.mdbak` + révision précédente) → avance rapide exactement sur le commit demandé (refus si la révision est inconnue ou n'est pas descendante) → reconstruction → santé + tests de fumée. Avec `--auto-rollback`, un échec restaure l'état précédent.
Grocy et Mealie (pile indépendante) ne sont pas touchés.

## 5. Retour arrière
```bash
scripts/rollback.sh --env-file .env.beta backups/<archive>.mdbak
```
Vérifie l'archive, fait une sauvegarde de pré-retour, restaure par étape puis revient à la révision enregistrée. **Attention** : les données créées après la sauvegarde (finances comprises) sont perdues par le retour arrière.

## 6. Contrôles après installation (5 min)
1. Pied de la barre latérale : `2.0.0-beta.3-int.1`.
2. Administration › Diagnostic › Lancer : lire le **résultat global** ; les cinq contrôles Docker (agent, authentification, moteur, conteneurs, exploitabilité) doivent être « OK ».
3. Cockpit (admin) : vos machines et services réels ; une mesure absente s'affiche « — », jamais « 0 % ».
4. Infrastructure : uniquement vos ressources (aucun nom ni IP inventé) ; avec un compte lecteur sans accès : « Aucune ressource accordée à votre profil ».
5. Finances, Foyer : parcours habituels.

## 7. Recette Homelab et compte financier dupliqué
- **Recette Homelab** : `docs/RECETTE-INFRA.md` (lecture seule ; l'action d'arrêt volontaire/maintenance est séparée, facultative et auditée).
- **Compte dupliqué (solde initial 2 011,86 €)** : Finances › Comptes › *Gérer* sur le compte en trop › *Supprimer*. La revue liste les écritures du compte et la conséquence sur les totaux ; vérifier que le doublon ne contient que le solde initial, taper le nom du compte pour confirmer. **Aucun virement artificiel** n'est créé et aucune écriture réelle n'est supprimée automatiquement ; si le compte contient autre chose, la revue le montre et vous décidez. Faire la sauvegarde (étape 4) avant.

## 8. Qualification CI de la révision livrée
| Workflow | Run | Résultat |
|---|---|---|
| Squale qualification | #103 (`3ae104c`) | **succès** (qualify + e2e + images + backend isolé) |
| Installation qualification | #44 (`3ae104c`) | **succès** (installation, mise à jour épinglée `--rev`, Grocy/Mealie, AdGuard) |
| Squale qualification | #104 (`700cfd4`, docs seulement) | succès — confirme que la différence avec `3ae104c` est documentaire |
| Recette visuelle | #6 | non déclenché (pas de marqueur `[recette]`) |
