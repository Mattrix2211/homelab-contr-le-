# 10 — Décisions du Product Owner (VALIDÉES le 2026-12-19, sur fbe2069)

Le lot SLO-00 est **validé sous réserve des arbitrages suivants** (la table détaillée plus bas conserve l'historique des options).

| ID | Arbitrage du PO |
|---|---|
| D-01 | Conservation de `develop/master-dashboard` |
| D-02 | Réutilisation prioritaire du MCP Garmin existant **ou** du service Garminia ; qualification réelle ultérieure avec le PO |
| D-03 | Esthétique d'une frégate moderne, intérieurs fictifs, coque de substitution si nécessaire ; maximiser la réutilisation du moteur 3D de Stability |
| D-04 | Développement parallèle limité aux lots indépendants ; priorité maintenue à la bêta 3 |
| D-05 | Sport et Sommeil prioritaires parmi les nouveaux domaines |
| D-06 | Aucun moteur d'agents définitivement sélectionné avant le benchmark |
| D-07 | Aucun engagement de dépense IA sans nouvel arbitrage |
| D-08 | Identité distincte par agent, permissions minimales |
| D-09 | Services transversaux Documents et Objectifs validés, en coordination avec B3-08 |
| D-10 | Données de santé privées par défaut |
| D-11 | Étude du chiffrement avant intégration de données de santé |
| D-12 | PC gaming à la demande, après qualification de sa stabilité |
| D-13 | Privilégier les abonnements existants lorsque les usages sont officiellement supportés ; prévoir des API plafonnées en complément |
| D-14 | Qualification réelle Home Assistant et CalDAV avec le PO |
| D-15 | n8n écarté de la V1 |
| D-16 | My Virtual Office : inspiration uniquement en V1 |
| D-17 | Licence du maillage à clarifier avant toute réutilisation |
| D-18 | Lecture seule des documentations officielles OpenAI autorisée. Réf. fournie : `developers.openai.com/codex/non-interactive-mode` (modes automatisés avec authentification ChatGPT dans certains scénarios). **Ne pas extrapoler** aux usages non couverts par les conditions officielles |

**Nettoyage** : l'ancien ZIP périmé est supprimé du dépôt (nouveau commit, historique intact). Les archives ZIP sont fournies séparément et **jamais** versionnées.
**Autorisation de développement** : B3-03 (a, b, c) en priorité ; SLO-01 en parallèle si indépendant ; SLO-03 = protocole de benchmark seulement. Arrêt obligatoire au point de contrôle graphique B3-03c.

---

# Historique des options (SLO-00)

Le PO conserve la décision finale. **Arrêt obligatoire** : aucun développement avant validation.

> Mise à jour du 2026-12-19 (revue intermédiaire du PO) : D-02, D-03, D-06, D-13 reformulées ; D-17 et D-18 ajoutées ; D-01 tranchée.

## Bloquantes (avant SLO-01)
| ID | Décision | Options | Recommandation |
|---|---|---|---|
| **D-01** | Où vit le dossier et le programme Life OS ? Le dépôt a **trois branches** : `main` (ancien), `develop/master-dashboard` (Squale réel), `claude/homelab-control-center-fmz01l` | (a) dossier sur `develop/master-dashboard` ; (b) branche dédiée `life-os` | **(a)** — **TRANCHÉ par le PO (2026-12-18)** : Squale vit sur `develop/master-dashboard` ; le dossier y est déposé (un commit documentaire), `main` intact |
| **D-02** | MCP Garmin : conserver les **deux options** (A client MCP / B service HTTP `garmin-sync`) ; qualification du MCP existant avec le PO plus tard | A / B | Pas de choix maintenant ; qualification planifiée avec le PO (04 §2, sans secret) |
| **D-03** | Navire : **privilégier la réutilisation de la frégate/FREMM** (Stability `evaluation/lot-6`) avec **aménagements intérieurs fictifs** et sans donnée professionnelle | A modèle local non versionné ; B coque paramétrique ; C coque fictive nouvelle | **A conditionné par D-17, avec repli B** ; réutilisation des modules 3D de Stability extraits (06) ; intérieurs 100 % fictifs |
| **D-04** | Ordre B3 / Life OS | strict B3 puis Life OS ; ou SLO-01/03 en parallèle | **Parallèle limité** à SLO-01 et SLO-03 (sans UI, sans conflit avec B3-03) |

## Structurantes
| ID | Décision | Recommandation |
|---|---|---|
| D-05 | Priorité des domaines et périmètre du module Sport V1 (activités, sommeil/récup, plan) | Sport + Sommeil d'abord, puis Documents/Objectifs |
| D-06 | Moteur d'agents : **non tranché** — interne, Paperclip, OpenClaw ou Plurality | Décider après le benchmark SLO-03 au vu de 05 §4 (fonctions à développer, réutilisables, maintenance) |
| D-07 | Fournisseurs de modèles autorisés et plafonds mensuels (€) | 1 fournisseur principal + 1 repli + local ; plafonds bas au démarrage |
| D-08 | Identité des agents : jeton de service interne vs identités par agent à clés asymétriques | Jeton court signé par la Gateway (simple) ; clés asymétriques si moteur externe |
| D-09 | Services transversaux **Documents** et **Objectifs** : création | Oui, migrations additives, FTS5 |
| D-10 | Politique santé : espace privé par défaut, consentement par fournisseur de modèle, rétention des runs | Privé par défaut ; modèle externe uniquement après consentement ; prompts non stockés |
| D-11 | Chiffrement au repos des données de santé/finance (au-delà du coffre) | À étudier (SQLCipher ou chiffrement applicatif ciblé) ; à décider avant SLO-02 |

## Infrastructure et exploitation
| ID | Décision | Recommandation |
|---|---|---|
| D-12 | PC gaming à la demande : acceptable (Wake-on-LAN, service Ollama) ? Environnement jetable pour le benchmark (LXC/VM sans données réelles) | Oui, sur le PC gaming, sans exposition réseau |
| D-13 | Abonnements Claude/ChatGPT pour exécutions automatisées et agents spécialisés | Usage interactif : permis. Automatisation : zone grise (07 §3) → **demander confirmation écrite au support Anthropic** ; sinon clés API plafonnées. Ne jamais acheminer pour d'autres membres du foyer |
| D-14 | Qualification Home Assistant et CalDAV **réels** (prérequis de l'agent domotique) | À planifier dans B3/bêta |
| D-15 | Alternative n8n : confirmer l'écartement pour V1 | Écarter |
| D-16 | Licences : accepter l'AGPL en service séparé (my-virtual-office) ? | Non pour V1 ; inspiration seule |
| **D-17** | **Licence du maillage de frégate** (LOTUSim `frigate.dae`, EPL-2.0 pour le dépôt, **maillage non établi**) : établir auteur/origine/licence par écrit ou accord des auteurs avant toute distribution ; usage local non versionné d'ici là | Faire la démarche ; repli sur coque paramétrique |
| D-18 | Autoriser l'accès réseau de la session à `developers.openai.com` / `openai.com` (lecture seule) pour lire les conditions Codex, ou lecture par le PO | Autoriser (lecture seule), non bloquant |

## Questions ouvertes [M]
Existence d'un dépôt/branche supplémentaire hébergeant B3 non lu ; RAM/stockage du serveur ; version et mode d'exécution du MCP Garmin ; confirmation que le maillage est bien une FREMM et son auteur (non démontré) ; performances GPU/mobile de la vue 3D (non mesurées) ; approbation éventuelle du programme développeur Garmin ; avis sur la création d'un module Abonnements & contrats avant le Life OS.

## 11 — Revue du point de contrôle B3-03c / SLO-01 / SLO-03 (2026-12-19)
- B3-03a et B3-03b : avis favorable. B3-03c : validation graphique en attente de la revue de l'archive v2.
- SLO-01 : toute écriture d'agent exige une approbation humaine (V1) ; approbation à usage unique consommée atomiquement avant tout effet ; liée à l'action exacte ; aucune route/écran/appel IA. Voir `14-SLO-01-FONDATIONS-SECURITE.md`.
- SLO-03 : protocole et pondération acceptés comme base ; **budget API 0 €** ; étape 1 à fournisseurs simulés, étape 2 à modèles locaux après stabilité du PC de jeu ; plafonds 10 € / 2 € en attente d'arbitrage ; aucune installation sur l'infrastructure réelle ; aucune exécution de moteur externe avant validation de l'isolation et du matériel.
- B3-03d (Cockpit) : prochaine priorité **après** validation graphique ; non commencé.
