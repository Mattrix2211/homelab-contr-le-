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

## 4. Choix du moteur d'exécution [R]
| Option | Pour | Contre |
|---|---|---|
| **A. Couche interne mince** (Gateway + runner + boucle d'outils) | cohérence avec authz/foyers ; contrôle total ; pas de PG ni Node 24 ; aucune licence à gérer | à écrire (boucle, reprise, budgets) ; moins de fonctions « clés en main » |
| B. Paperclip en service isolé | délégation/budgets/approbations/routines natifs ; identité par agent | 2ᵉ système de tâches ; PG ; surface énorme ; pont d'outils à construire |
| C. Plurality | léger ; UI de pilotage ; approbations | pas de foyers ; UI Flutter ; maturité tests faible |
| D. OpenClaw | écosystème énorme | modèle mono-opérateur ; poids ; abonnement CLI à éviter |
**Recommandation** : **A pour dot + 3 agents** (V1), parce que 90 % de la valeur est dans les *outils* et les *permissions*, que Squale possède déjà. En parallèle, **benchmark isolé** (11) de B et C sur missions identiques pour décider **avant SLO-05** si l'on remplace la boucle interne par un moteur externe. Tout moteur externe n'accède qu'à l'Agent Gateway (MCP/HTTP) — jamais aux bases.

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
