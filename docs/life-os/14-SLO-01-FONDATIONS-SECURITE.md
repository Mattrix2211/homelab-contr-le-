# 14 — SLO-01 : fondations de sécurité des agents

**Statut (2026-12-19) : implémenté et testé localement.** Aucun appel à un modèle d'IA, aucune installation externe, aucune route HTTP ni écran (volontairement : la surface d'exposition viendra après revue), aucune dépendance à un moteur d'orchestration. Migration **025** (après B3 : 024), tables indépendantes des tableaux de bord.

| Besoin | Réalisation (`backend/src/engines/agents/gateway.ts`, migration `025_agent_foundations.sql`) |
|---|---|
| Identité d'agent distincte (D-08) | table `agents` : id propre, propriétaire humain, statut `active/suspended/revoked` ; 10 agents max par utilisateur |
| Permissions granulaires | `agent_grants` : un droit = (espace, module, lecture ou écriture), durée limitée possible, jamais de joker ; pas de niveau « destructif » représentable (reste dans l'UI native) |
| Cloisonnement des espaces | `authorize()` exige **à chaque appel** `canAccessSpace` du demandeur (droits humains en direct) ∩ grant de l'agent ; l'octroi lui-même est borné à ce que le propriétaire peut atteindre (pas d'escalade, pas d'espace privé d'autrui) |
| Révocation | grant, suspension, révocation d'agent : effet immédiat, missions ouvertes annulées (`revoked`), une identité révoquée ne revient jamais ; suppression d'un utilisateur → ses agents supprimés |
| Journalisation | `agent_log` append-only, sans FK (survit aux suppressions), **sans contenu** (ni prompt ni donnée) : agent, mission, utilisateur, espace, module, accès, décision, raison |
| Missions / approbations | `agent_missions` + `agent_approvals` : écriture ⇒ approbation humaine par mission, liée à l'agent, l'espace, le module et le demandeur, à usage unique (consommée à `done`), expirable ; un agent ne peut pas s'auto-approuver |
| Tests de sécurité négatifs | `tests/agents-gateway.test.ts` (11 cas : défaut = refus, escalade, espace/module voisin, perte d'appartenance, auto-approbation, rejeu, expiration, révocation, limites, journal) |

Non fait (hors périmètre SLO-01) : routes/écrans de gestion, secrets des agents, quotas de coût, exécuteur, mémoire (T-MEM du benchmark SLO-03). Séparation données perso / données Marine : aucune donnée Marine n'existe dans ce modèle ; un espace ou module « Marine » devra rester un espace distinct, jamais mutualisé par un grant.
