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

## 4. Mise à jour — **amorçage obligatoire depuis la bêta 2**
Le `scripts/update.sh` de la bêta 2 installée chez vous **ne connaît pas `--rev`** (il refuse l'option sans rien toucher) et, sans option, ferait `git pull` jusqu'à la **tête** de la branche, pas jusqu'au commit qualifié. Il ne faut donc pas l'utiliser tel quel. Procédure d'amorçage : on récupère **uniquement les nouveaux scripts** du commit qualifié, **sans déplacer la révision courante** ; le nouveau script fait alors lui-même la sauvegarde chiffrée vérifiée (étiquetée avec la révision **actuelle**) avant d'avancer le code.

```bash
cd /opt/master-dashboard
git status --short                      # doit être vide
git rev-parse HEAD                      # noter la révision actuelle (retour arrière)
git fetch origin
git cat-file -e 3ae104cbe34824ca562c699646b44b53d4c0d752^{commit} && echo "commit présent"
git merge-base --is-ancestor HEAD 3ae104cbe34824ca562c699646b44b53d4c0d752 && echo "avance rapide possible"
```
```bash
# amorçage : nouveaux scripts seulement, HEAD reste sur la révision actuelle
git checkout 3ae104cbe34824ca562c699646b44b53d4c0d752 -- scripts/
git diff --cached --stat HEAD -- scripts/ | tail -3     # uniquement des fichiers de scripts/
```
```bash
# mise à jour épinglée (santé → sauvegarde chiffrée vérifiée → avance rapide EXACTE → reconstruction → santé + fumée)
scripts/update.sh --env-file .env.beta --rev 3ae104cbe34824ca562c699646b44b53d4c0d752 --auto-rollback
git rev-parse HEAD                      # doit afficher 3ae104cbe34824ca562c699646b44b53d4c0d752
git status --short                      # doit être vide
```
- Si l'étape d'amorçage ou la mise à jour s'arrête **avant** l'étape 3 (santé initiale ou sauvegarde en échec : rien n'a été modifié), annuler l'amorçage : `git restore --source=HEAD --staged --worktree scripts/` puis corriger la cause.
- La sauvegarde (`backups/md-*.mdbak` + `.rev`) porte la **révision d'avant** : c'est elle que `--auto-rollback` et `scripts/rollback.sh` restaurent.
- Vérifié localement : un clone à la révision de la bêta 2 accepte l'amorçage `git checkout <commit> -- scripts/` puis l'avance rapide exacte vers `3ae104c` (HEAD = `3ae104c`, arbre propre). **Non qualifié en CI** : le job d'installation teste la mise à jour épinglée depuis une installation de même version, pas ce chemin depuis la bêta 2 ; la première exécution réelle sur votre serveur en fera la qualification.
- Après cette mise à jour, `--rev` est connu : les suivantes n'ont plus besoin d'amorçage.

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
