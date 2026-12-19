# 14 — SLO-01 : fondations de sécurité des agents

**Statut (2026-12-19, après revue PO) : implémenté et testé localement.** Aucun appel à un modèle d'IA, aucune installation externe, **aucune route ni aucun écran** (volontaire), aucune dépendance à un moteur d'orchestration. Migrations **025** (fondations) puis **026** (durcissement, ci-dessous) ; indépendantes des tableaux de bord (024).

## 1. Garanties et où elles sont tenues (`backend/src/engines/agents/gateway.ts`)
| # | Garantie | Mécanisme | Contre-épreuve (`tests/agents-gateway.test.ts`) |
|---|---|---|---|
| 1 | Refus par défaut ; droits agent = ses grants ∩ droits **en direct** de l'humain (`canAccessSpace`) | `check()` à chaque appel ; octroi borné aux droits du propriétaire | « fresh agent », « no escalation », « live rights », cloisonnement espace/module/accès |
| 2 | **Toute écriture d'agent exige une approbation humaine (V1)** | `grant()` n'a plus de paramètre `needsApproval` ; `authorize()` ne peut jamais autoriser une écriture ; **triggers SQL** refusent un grant d'écriture sans approbation (insert + update) | « no bypass » (paramètre forgé ignoré), « trigger » |
| 3 | L'approbation couvre **l'action exacte** : agent, demandeur, espace, module, accès, type d'action, ressource, paramètres, expiration, id de mission → `action_hash` (SHA-256 de la forme canonique) | `proposeMission` fige l'action ; `missionForApproval` montre à l'humain exactement ce qui sera exécuté ; `decideMission(…, seenHash)` refuse si le hash a changé ; `consumeApproval` recalcule le hash de ce qui va être fait | 10 variantes refusées (action, ressource, paramètres, module, espace, accès…), ordre des clés indifférent, approbation non transférable (autre mission/agent/humain) |
| 4 | **Usage unique, consommation atomique avant tout effet** | `consumeApproval` : transaction `BEGIN IMMEDIATE` (verrou d'écriture, aussi inter-processus) + toutes les conditions revérifiées + `UPDATE … WHERE status='approved' AND claim_token IS NULL` ; un seul appelant obtient un *claim* | 100 tentatives = 1 claim ; **concurrence réelle : 8 threads, 8 connexions SQLite, 5 manches → exactement 1 effet à chaque fois** |
| 5 | Échec, interruption, reprise | `finishMission(claim, done\|failed)` réservé au porteur du claim ; un échec n'est **jamais ré-armé** ; `reconcileInterrupted` parque un claim non terminé en `interrupted` (jamais ré-exécutable) ; l'effet métier doit utiliser l'id de mission comme clé d'idempotence ; un nouvel essai = nouvelle mission + nouvelle approbation | « failed is final », « crash recovery » (zombie ne peut plus conclure) |
| 6 | Expiration | contrôlée à la décision **et** à la consommation ; non modifiable (trigger d'immutabilité) | « expired approval », « expired proposal » |
| 7 | Révocation, y compris **pendant** l'exécution | grant/suspension/agent révoqué/perte d'accès humain : refus à la consommation ; missions ouvertes (dont `executing`) passées en `revoked` ; `stillAuthorized(claim)` à appeler juste avant l'effet | « revocation » (4 cas + révocation en cours d'exécution) |
| 8 | Journal sans donnée sensible, non modifiable | `agent_log` : ids, espace/module, accès, **type d'action**, préfixe de hash (12 hex), décision, raison ; triggers `append-only` (UPDATE/DELETE refusés) ; survit à la suppression de l'utilisateur | test « SECRET » : ni paramètres, ni ressource, ni résumé dans le journal |
| 9 | Missions immuables | trigger : l'action approuvée ne peut pas être modifiée en place (même par SQL) ; approbations immuables, une seule par mission | « stored mission is immutable » |

## 2. Écarts trouvés à la revue complète de `f906751` (corrigés par 026 + réécriture)
1. Écriture sans approbation possible (`needsApproval:false`) → supprimé, triggers.
2. `authorize()` acceptait une écriture dès qu'une mission approuvée existait, sans la consommer ; `completeMission` séparé et sans preuve de détention → remplacés par claim atomique.
3. Approbation non liée à l'action (seulement espace/module/accès) → hash d'action complet.
4. Une approbation expirée pouvait être décidée (`decideMission` ne contrôlait pas l'expiration) → corrigé.
5. `proposeMission` n'exigeait qu'un droit de **lecture** pour une mission d'écriture, et écrivait un événement « accès autorisé » trompeur → exige un grant d'écriture, journal exact.
6. Missions de lecture auto-approuvées sans traçabilité → toute mission passe par l'humain en V1 (une lecture directe se fait via `authorize`).
7. Révocation d'un grant annulait *toutes* les missions de l'agent → désormais seulement celles de l'espace/module concernés ; les missions `executing` sont aussi révoquées (auparavant ignorées).
8. Expiration de grant stockée telle que saisie (formats ambigus) → normalisée en ISO ; nombre de grants par agent plafonné (50).
9. Journal modifiable par SQL → append-only par triggers ; contenu métier exclu.
10. 025 jamais déployée : non modifiée, supersédée par 026 (les approbations « legacy » éventuelles sont révoquées, jamais réutilisables).

## 3. Limites connues (non traitées, hors périmètre V1)
- Pas de route ni d'écran de gestion/approbation ; pas d'exécuteur ; pas de quota de coût ; mémoire des agents (T-MEM, benchmark SLO-03).
- L'idempotence de l'**effet métier** est de la responsabilité de l'appelant (clé = id de mission) : la passerelle garantit qu'une approbation ne délivre qu'un claim, pas ce que fait l'appelant ensuite.
- Un mode de connexion SQLite sans verrou d'écriture (hors `better-sqlite3`) romprait la garantie inter-processus ; seule la connexion de l'application est supportée.
- Séparation données personnelles / données Marine : aucune donnée Marine n'existe dans ce modèle ; un espace Marine devra rester un espace distinct, jamais mutualisé par un grant.
