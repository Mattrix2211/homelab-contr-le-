# 05 — Architecture de l'équipage d'agents

## 1. Principes
1. **Un agent = une identité de service**, jamais un utilisateur ni un admin (CLAUDE.md : « automatisations avec identité explicite, jamais admin »).
2. Les agents n'accèdent aux données **que par des outils typés** de l'Agent Gateway → moteurs Squale existants → `canAccessSpace`/`authz`/`runAction`. Pas de SQL, pas de socket Docker, pas de réseau libre.
3. **Trois catégories de travail** (ne pas faire de l'IA par défaut) :
   | Catégorie | Exemples | Mécanisme |
   |---|---|---|
   | Métier classique | afficher stats sport, solde, stocks | UI + services, sans IA |
   | Automatisation déterministe | redémarrer un conteneur après 5 min de panne, rappel d'échéance | `automation.ts` / `flows.ts` existants |
   | Tâche nécessitant un modèle | analyser une semaine d'entraînement, résumer des documents, expliquer un écart budgétaire, rédiger un plan | Agent (run borné) |
4. **Pas d'agents permanents** : un agent n'existe en mémoire que pendant un *run*. Déclencheurs : manuel (dot), planifié (cron), événementiel (alerte, nouvelle activité, échéance). Au repos : zéro processus, zéro coût.

## 2. Modèle d'un agent
`agents(id, nom, rôle, instructions, modèle_politique, mémoire_ref, budget_jour, budget_run, max_étapes, max_profondeur, actif, créé_par)` ; `agent_grants(agent_id, outil, espace/module, niveau, expire_le)` ; `agent_runs(id, agent_id, déclencheur, demandé_par, état, étapes, coût, parent_run)` ; `agent_approvals(run_id, action, params_expurgés, état, décideur)`. Identité technique : jeton de service **court** (JWT/HMAC, durée = run), signé côté Gateway ; secrets jamais visibles de l'agent.
- **Permissions effectives = intersection** (grants de l'agent) ∩ (droits **actuels** de l'utilisateur demandeur) ∩ (espace choisi). Un run lancé par Matthis ne peut jamais voir l'espace privé de Carla ; un run planifié garde l'identité de son créateur et s'arrête si ses droits sont révoqués (comme les règles d'automatisation).
- **Mémoire** : (a) mémoire de travail = contexte du run ; (b) mémoire longue = notes/documents du **service documents** d'un espace donné (FTS5 d'abord ; vectoriel seulement si nécessaire [H : sqlite-vec]), jamais partagée entre espaces ; (c) rien n'est stocké hors Squale.
- **Budget** : plafond par run, par jour et par agent ; dépassement = arrêt propre + notification.

## 3. Orchestration (cible V1)
```mermaid
sequenceDiagram
  participant U as Utilisateur / planning / événement
  participant D as dot (agent principal)
  participant G as Agent Gateway
  participant R as agent-runner (isolé)
  participant S as Moteurs Squale (authz, runAction)
  participant M as Routeur de modèles
  U->>D: demande ou déclencheur
  D->>G: créer run (agent, objectif, demandeur)
  G->>G: intersection des droits, budget, jeton court
  G->>R: démarrer run (outils autorisés seulement)
  loop étapes bornées
    R->>M: appel modèle (politique de routage)
    R->>G: appel d'outil typé
    G->>S: exécution avec droits du demandeur
    S-->>G: résultat filtré
    G-->>R: résultat (marqué « contenu externe » si non fiable)
  end
  alt action sensible
    G-->>U: demande d'approbation (agent_approvals)
    U-->>G: approuve / refuse
  end
  R-->>G: résultat + coût
  G-->>D: synthèse ; événements d'état pour le navire
```
- **Délégation** : dot peut créer un sous-run pour un agent spécialisé (profondeur max 2, nombre de sous-runs borné). Collaboration = messages via la Gateway (journalisés), pas de canal direct entre agents.
- **Reprise après interruption** : chaque étape persiste son état (`agent_runs.étapes`) ; un run `interrupted` reprend à la dernière étape idempotente ; les outils d'écriture portent une **clé d'idempotence** (comme `Idempotency-Key` de `food.ts`).
- **Arrêt immédiat** : bouton « Stop » → `emitRevocation({agentId})` (même mécanisme que les sessions) : le runner annule l'appel modèle en cours, la Gateway révoque le jeton ; un arrêt par agent et un arrêt global (« tous les agents »).
- **Consultation** : liste des runs, étapes, coûts, sorties, journal expurgé ; filtrée par utilisateur.
- **Validations humaines** : niveau 1 = automatique ; niveau 2 = approbation ; niveau 3 = jamais câblé (conforme à `actions.ts`). Toute action d'écriture d'un agent est ≥ niveau 2 en V1, sauf création de brouillons.
- **Création/configuration depuis Squale** : écran « Équipage » (administrateur d'agents) : modèle d'agent (preset), instructions, outils cochés (refus par défaut), budget, déclencheurs. Aucune création d'agent par un autre agent en V1.

## 4. Orchestration : comparaison par scénario — **aucune décision prise** [F][H][M]
Révision après la revue du PO : la recommandation « couche interne » est **retirée**. Quatre scénarios sont comparés sur les mêmes capacités ; le choix est renvoyé à D-06 après benchmark (11). Dans tous les scénarios, le moteur n'accède qu'à l'**Agent Gateway** de Squale (HTTP/MCP), jamais aux bases ni au socket Docker.

Légende : **R** = réutilisable tel quel ; **A** = à adapter ; **D** = à développer dans Squale ; **—** = sans objet. Les statuts reposent sur la lecture du code/doc (aucune exécution) ; tout ce qui n'a pas été lu est **[M]**.

| Capacité | Interne (Gateway + runner + boucle d'outils) | Paperclip (service isolé) | OpenClaw (service isolé) | Plurality (service isolé) |
|---|---|---|---|---|
| Identité d'agent | **D** (jeton court signé) | **R** : clés API d'agent + identité Ed25519 (schéma `agent_api_keys`, `agent_identity_keys`) | **A** : un agent = workspace + `agentDir` | **A** : sous-agents/presets, pas d'identité propre [M] |
| Droits (grants) | **D** (déjà modélisés 08) | **A** : `agent-permission-grants`, RBAC par société — **mais** modèle « société », pas « foyer/espace » | **A** : politiques d'outils/appairage ; « qui opère un agent peut tout ce qu'il peut » | **A** : approbation d'outil ; comptes OIDC |
| Droits = intersection avec l'utilisateur et l'espace privé (cas Carla) | **D** mais natif (appelle `canAccessSpace`) | **D** : impossible côté moteur ; reste à faire dans la Gateway | **D** (idem) ; moteur **mono-opérateur de confiance** | **D** (idem) |
| Budgets / plafonds | **D** (compteur + coupe) | **R** : budgets société/agent/projet, pause au plafond | **A** : suivi d'usage seulement | **A** : coût par message ; pas de plafond dur [M] |
| Approbations humaines | **D** (table + UI, déjà prévue) | **R** : approbations + gouvernance MCP (Autorisé/Demander/Off) ; **UI Paperclip, pas Squale** → écran Squale à brancher | **A** : approbation d'exécution / appairage | **R** : approbation avant outil (UI Flutter) |
| Délégation (dot → spécialistes) | **D** (simple en V1 : appel de sous-run) | **R** : organigramme, tâches, fils | **A** : multi-agents isolés, routage par liaisons | **R** partiel : sous-agents d'une conversation |
| Exécution planifiée / événementielle | **A** : réutilise `automation.ts`/`flows.ts` (déjà dans Squale) | **R** : heartbeats, routines (cron/API), wake-queue | **R** : cron/automatisation | **R** : cron + webhooks signés |
| Reprise après redémarrage | **D** (état de run en SQLite) | **R** : sessions de tâche, watchdog, lifecycle | **A** : sessions SQLite par agent | **A** [M] |
| Arrêt immédiat / kill-switch | **D** (simple : annuler le conteneur/run) | **R** : pause, annulation de run, freins automatiques | **A** : commandes de session | **R** : bouton stop |
| Pont d'outils vers Squale | **D** (Gateway = le produit) | **A** : serveur MCP/HTTP Squale à écrire + adaptateur | **A** : idem (pont MCP loopback pour CLI) | **A** : idem (MCP) |
| Routeur de modèles | **D** (07 §4) | **A** : adaptateurs (claude-local, codex-local, gemini…) | **R** : fournisseurs + CLI backends | **R** : proxy LiteLLM |
| UI Équipage dans Squale | **D** | **D** (ou iframe vers l'UI Paperclip, hors design system) | **D** | **D** |
| Journal/historique | **D** (déjà table `runs`) | **R** (en double de celui de Squale) | **A** | **R** (en double) |
| Événements pour le navire | **D** (naturel) | **A** : webhooks/flux à traduire | **A** | **A** |
| Isolation d'exécution | **D** (conteneur runner 08) | **A** : presets low-trust, workspaces ; durcissement à vérifier | **A** : sandbox Docker/SSH **désactivée par défaut** | **A** : « VM annoncées » **non vérifiées** |
| Dépendances/empreinte | aucune nouvelle | Node ≥ 24.11, Postgres (embarqué ou externe), ≈ 1,47 M lignes TS hors tests | Node ≥ 24.16, 198 extensions | Go + SQLite, Flutter ; LiteLLM (Python) |
| Licence | propre | MIT | MIT | MIT |

### Ce qu'il faudrait développer, par scénario
| Scénario | À développer dans Squale (ordre de grandeur **[H], non chiffré en jours**) | Réutilisé |
|---|---|---|
| **Interne** | Gateway complète (identités, grants, runs, approbations, budgets, kill-switch), boucle d'outils LLM (appel de fonctions, reprise), runner isolé, routeur de modèles, UI Équipage, événements navire, plafonds | Authz, `canAccessSpace`, `runAction`, coffre de secrets, audit, `automation.ts`, WS filtré, backup |
| **Paperclip** | Gateway **quand même** (cas Carla, outils Squale, audit Squale) + serveur MCP/HTTP vers Squale + adaptateur de traduction identité/grants + UI/lien Équipage + exploitation d'un 2ᵉ système (Node 24, Postgres, sauvegardes, mises à jour) | Délégation, heartbeats, budgets, approbations, reprise, adaptateurs de modèles, kill-switch |
| **OpenClaw** | Gateway + pont d'outils + **tout le contrôle multi-utilisateur** (moteur mono-opérateur) + activation/validation de la sandbox + UI Équipage | Exécution d'agents, CLI backends (dont Claude CLI), cron, fournisseurs, canaux de messagerie (hors périmètre V1) |
| **Plurality** | Gateway + pont MCP + budgets durs + reprise/état + isolation à vérifier + UI Équipage (UI Flutter non intégrable au design system) | Boucle d'outils, approbation, sous-agents, cron/webhooks, proxy de modèles |

### Coût de maintenance associé (qualitatif, fondé sur les cadences observées)
| Scénario | Charge récurrente | Risque principal |
|---|---|---|
| Interne | **Élevée en code propre, faible en dépendances** : on maintient la boucle d'outils et les budgets ; aucune montée de version externe | Réinventer des fonctions déjà matures ailleurs ; qualité de la boucle d'outils à qualifier |
| Paperclip | **Élevée** : cadence de commits très élevée (dernier : 2026-12-18), Node 24+, Postgres, schéma de 211 fichiers, offre cloud en parallèle ; chaque montée de version peut casser le pont/adaptateur | Dépendance à une feuille de route tierce ; surface d'attaque et d'exploitation d'un 2ᵉ système ; chevauchement avec les tâches/budgets de Squale |
| OpenClaw | **Élevée** : cadence très élevée, 198 extensions, Node ≥ 24.16 ; modèle de confiance non adapté au multi-utilisateur ⇒ durcissement permanent | Modèle de sécurité (mono-opérateur) ; inclinaison vers l'usage d'abonnement via CLI (voir 07 §3) |
| Plurality | **Incertaine** : **aucun commit depuis 2026-07-01** (≈ 5,5 mois au 2026-12-19 ; 243 commits depuis 2025-03) ⇒ risque d'abandon ; client Flutter non utilisé par Squale | Dépendance à un projet possiblement inactif ; tests limités (7 fichiers) |
Note de nommage [F] : le dépôt Paperclip contient une route `dot-runner` (« Dot agent binding », invitations « Dot ») : c'est une fonction de **ce produit** qui n'a pas de lien établi avec l'agent « dot » de Squale ; non analysée en détail [M].

### Synthèse sans choix
- Aucun moteur ne dispense de la **Gateway Squale** : l'autorisation par foyer/espace privé (cas Carla), l'audit et les outils sont propres à Squale dans **tous** les scénarios.
- Les moteurs externes apportent surtout : délégation, budgets, approbations, reprise, planification. L'option interne évite un 2ᵉ système mais impose d'écrire ces fonctions.
- Un scénario **hybride** reste possible (Gateway + exécuteur externe remplaçable derrière une interface `AgentRuntime`) : à évaluer au benchmark (11), pas décidé ici.
- **Décision : D-06, après SLO-03, au vu de mesures** (sécurité, effort réel, coûts, empreinte).

## 5. Équipage et première version minimale
| Agent | V1 | Outils | Notes |
|---|---|---|---|
| **dot** | ✔ | délégation, lecture agenda/tâches de l'espace choisi | seul point d'entrée conversationnel |
| Coach sportif | ✔ | `sport.*` lecture, `calendar.upcoming` | espace privé de la personne |
| Assistant financier | ✔ (lecture seule) | `finance.summary`, `budget.status` | après B3-04 |
| Administrateur homelab | ✔ (lecture + niveau 1/2) | snapshot filtré, `runAction` restreint | après B3-05 ; droits Homelab explicites |
| Domotique, Alimentation, Carrière, Voyages, Documentaliste, Chef de projet, Développeur, Admin administratif | V2+ | services correspondants | un agent n'est ajouté qu'après son module métier |
Le **Développeur** (code) est le plus risqué : exécution de code uniquement dans un bac à sable jetable sans secrets ni accès aux dépôts sensibles ; hors V1.

## 6. États exposés (alimentent aussi le navire — 06)
`idle · working · searching · collaborating · waiting_approval · error · done`, plus `step`, `tool`, `cost`. Contrat d'événements calqué sur `report_status` d'agent-office (`{agent, state, text, to?, with?}`) mais **émis par la Gateway**, jamais déclaré par l'agent lui-même (anti-triche).
