# SLO-00 — Synthèse et arbitrages principaux

> Dossier de conception **Squale Life OS** — lot SLO-00 (étude uniquement). Aucun code applicatif modifié, aucun service installé, aucun dépôt externe intégré ni exécuté.
> Date : 2026-12-18. Auteur : Claude (Lead Dev/Architecte). **Décisionnaire : le Product Owner.** Arrêt obligatoire après livraison.

## Légende (utilisée dans tout le dossier)
- **[F]** fait vérifié (code lu, commande exécutée, fichier cité) · **[H]** hypothèse (non vérifiée) · **[R]** recommandation · **[M]** information manquante.

## 1. Cinq constats à connaître avant tout
1. **[F] Le vrai Squale n'est pas sur `main`.** `main` (e748195, 2026-09-19) est l'ancien « MK HomeLab Control Center ». Le Squale actuel, la bêta 3 et B3-02 (terminé)/B3-03 vivent sur **`develop/master-dashboard`** (4ff93c8, 2026-11-30, 152 commits). L'audit (01) porte sur cette branche. **Complément du 2026-12-19 (revue PO)** : B3-02 est **terminé**, B3-03 est la **prochaine priorité applicative** ; la partie 3D est reprise sur Stability `evaluation/lot-6` (e58fc13) ; le choix du moteur d'agents est **rouvert** ; les abonnements IA sont réanalysés sur pages officielles. Confirmé par le PO : le dossier est déposé sur `develop/master-dashboard` (un seul commit documentaire, aucun code modifié).
2. **[F] Squale est déjà un socle adapté au Life OS** : foyers et espaces privé/commun avec refus par défaut (`engines/households.ts`), autorisation technique par ressource (`engines/authz.ts`), coffre de secrets AES-GCM, agent Docker isolé (HMAC, protocole fermé), worker financier isolé, révocation de sessions/WS, 283 tests Vitest + 12 specs Playwright + CI de qualification. Il ne faut **rien réécrire**.
3. **[F] B3-03 (moteur de widgets) n'est qu'une proposition** (`docs/B3-03-ARCHITECTURE.md` : « Rien n'est implémenté »). Il n'existe pas de `frontend/src/dashboard/`. Seul l'Accueil à grille (`pages/Home.tsx`, react-grid-layout) existe. Toute fonctionnalité Life OS « widget » dépend donc de B3-03.
4. **[M] Deux éléments demandés sont inaccessibles ou absents** : (a) le **MCP Garmin du LXC** (`Garmin_homelab`) a échoué à la connexion (502 puis timeout) depuis cette session → ses outils n'ont pas pu être listés ; (b) le **modèle 3D FREMM n'est pas dans le dépôt `Stability`** (8 fichiers, uniquement documentation). Détails en 04 et 06.
5. **[F] Aucun domaine « Sport / Sommeil / Carrière / Voyages / Documents / Objectifs de vie » n'existe dans Squale.** Les modules actuels : Finances, Alimentation, Organisation, Immobilier, Véhicules, Animaux, Maison & énergie, Homelab ; « Abonnements & contrats » est déclaré `implemented: false`.

## 2. Arbitrages recommandés (à valider par le PO)
| # | Arbitrage | Recommandation | Section |
|---|---|---|---|
| A1 | SQLite → PostgreSQL | **Non.** Aucune nécessité démontrée ; critères de réouverture définis. | 01 §7 |
| A2 | Moteur d'agents | **Non tranché.** Quatre scénarios comparés (interne / Paperclip / OpenClaw / Plurality) : fonctions à développer, réutilisables et coût de maintenance par scénario. Dans tous les cas : Agent Gateway Squale obligatoire (cas Carla, audit). Jamais deux orchestrateurs empilés. Décision D-06 après benchmark. | 05, 11 |
| A3 | Paperclip / OpenClaw / Plurality | Comparés sans présélection : Paperclip (le plus riche, le plus lourd), OpenClaw (mono-opérateur, sandbox désactivée par défaut), Plurality (léger mais **inactif depuis 2026-07-01**). Tous MIT. | 03, 05 |
| A4 | Bureaux virtuels | `agent-office` (MIT) : réutilisation de concepts/composants. `my-virtual-office` (AGPL) : inspiration seule. `tiny-office` (aucune licence) : écarté. | 03, 06 |
| A5 | n8n | **Écarté pour V1** (Squale a déjà `automation` + `flows`) ; option documentée. Licence « Sustainable Use », non OSI. | 03 |
| A6 | Garmin | **Un seul connecteur** : réutiliser le MCP existant, derrière un adaptateur d'ingestion côté Squale ; le module Sport vit sans IA ; le coach lit les mêmes tables. | 04 |
| A7 | Modèles | Usage interactif sur abonnement : permis. Automatisation personnelle `claude -p`/`setup-token` : documentée mais « usage ordinaire/individuel » ; agents spécialisés multiples : **non couverts** par les textes ; acheminer pour d'autres membres du foyer : **interdit**. Clés API plafonnées en l'absence de confirmation écrite d'Anthropic. OpenAI : pages officielles non lues. Local (PC gaming) à la demande ; routeur + budgets + repli. | 07 |
| A8 | Navire 3D | **Réutilisation de Stability `evaluation/lot-6`** : visionneuse Three.js, ponts, locaux, vue éclatée, import local de coque, démonstration fictive. Coque « frégate » LOTUSim (≈ 45 k triangles) utilisable techniquement ; **licence du maillage non établie** → conditionnée (D-17), repli paramétrique. Aménagements 100 % fictifs ; alternative classique mobile obligatoire. | 06 |
| A9 | Sécurité | Condition préalable : **aucun agent avant** identité propre, grants refus-par-défaut, intersection avec les droits de l'utilisateur, bouton d'arrêt, journal expurgé, validation humaine. | 08 |

## 3. Architecture cible (vue d'ensemble)
```mermaid
flowchart LR
  subgraph UI[Trois interfaces, mêmes services]
    C[Classique : modules + tableaux de bord B3-03]
    D[Conversationnelle : dot + assistants]
    N[Immersive : navire 3D]
  end
  subgraph SQ[Squale backend existant]
    API[API REST/WS filtrées par utilisateur]
    ENG[Moteurs métier : finance, food, organisation, home, infra…]
    AUTHZ[households.canAccessSpace + authz + actions.runAction]
    VAULT[Coffre secrets + audit_log + events]
    GW[(NOUVEAU) Agent Gateway : identités, grants, budgets, approbations, kill-switch]
  end
  subgraph ISO[Conteneurs isolés]
    RUN[(NOUVEAU) agent-runner : sans DB, sans socket, egress filtré]
    DAG[agent Docker existant]
    FW[finance-worker existant]
  end
  subgraph EXT[Externe]
    LLM[Routeur de modèles : API plafonnées / local PC / repli]
    GAR[MCP Garmin existant]
  end
  C & D & N --> API
  API --> ENG --> AUTHZ
  D --> GW --> RUN --> LLM
  RUN -- outils typés, jamais d'accès direct DB --> GW --> AUTHZ
  GAR --> ENG
  N -. états réels des runs .-> GW
```

## 4. Ce que dit la première version minimale (détail en 05 et 09)
dot + 3 agents représentatifs : **Coach sportif** (lecture Sport), **Assistant financier** (lecture seule, espace choisi), **Administrateur homelab** (lecture + actions de niveau 1/2 existantes via `runAction`). Aucun agent permanent : exécutions planifiées/événementielles uniquement. Navire : prototype 2D/SVG des ponts avant tout 3D.

## 5. Limites de ce dossier
Rien n'a été **exécuté** côté projets externes : consommation de ressources = **inconnue** (mesures prévues en 11). Vulnérabilités connues : **non consultées** (advisories inaccessibles depuis cette session) → à faire en environnement isolé. Les conditions d'abonnement ont été relevées par recherche web (sources secondaires, voir 07) et **doivent être relues sur les pages officielles** avant décision.

## 6. Décisions à prendre avec le PO (priorisées)
Voir `10-DECISIONS-PO.md` (D-01 à D-18). Bloquantes : **D-02** (MCP Garmin : qualification ultérieure avec le PO, deux options conservées), **D-03/D-17** (coque FREMM/frégate : licence du maillage), **D-06** (moteur d'agents, non tranché), **D-13** (abonnements : confirmation écrite Anthropic). D-01 est tranchée.
