# 10 — Décisions à prendre avec le Product Owner (priorisées)

Le PO conserve la décision finale. **Arrêt obligatoire** : aucun développement avant validation.

## Bloquantes (avant SLO-01)
| ID | Décision | Options | Recommandation |
|---|---|---|---|
| **D-01** | Où vit le dossier et le programme Life OS ? Le dépôt a **trois branches** : `main` (ancien), `develop/master-dashboard` (Squale réel), `claude/homelab-control-center-fmz01l` | (a) dossier sur `develop/master-dashboard` ; (b) branche dédiée `life-os` | **(a)** — **TRANCHÉ par le PO (2026-12-18)** : Squale vit sur `develop/master-dashboard` ; le dossier y est déposé (un commit documentaire), `main` intact |
| **D-02** | MCP Garmin : fournir les informations de 04 §2 (sans secret) | — | À fournir ; sans cela SLO-02 reste en mode « adaptateur à deux implémentations » |
| **D-03** | Navire : coque fictive vs modèle existant | fictive/stylisée ; asset licence claire ; FREMM réel | **Fictive**. Si FREMM : preuve de licence et d'absence de donnée Marine |
| **D-04** | Ordre B3 / Life OS | strict B3 puis Life OS ; ou SLO-01/03 en parallèle | **Parallèle limité** à SLO-01 et SLO-03 (sans UI, sans conflit avec B3-03) |

## Structurantes
| ID | Décision | Recommandation |
|---|---|---|
| D-05 | Priorité des domaines et périmètre du module Sport V1 (activités, sommeil/récup, plan) | Sport + Sommeil d'abord, puis Documents/Objectifs |
| D-06 | Moteur d'agents : couche interne ou moteur externe (Paperclip/Plurality) après benchmark | Interne en V1 ; trancher après SLO-03 |
| D-07 | Fournisseurs de modèles autorisés et plafonds mensuels (€) | 1 fournisseur principal + 1 repli + local ; plafonds bas au démarrage |
| D-08 | Identité des agents : jeton de service interne vs identités par agent à clés asymétriques | Jeton court signé par la Gateway (simple) ; clés asymétriques si moteur externe |
| D-09 | Services transversaux **Documents** et **Objectifs** : création | Oui, migrations additives, FTS5 |
| D-10 | Politique santé : espace privé par défaut, consentement par fournisseur de modèle, rétention des runs | Privé par défaut ; modèle externe uniquement après consentement ; prompts non stockés |
| D-11 | Chiffrement au repos des données de santé/finance (au-delà du coffre) | À étudier (SQLCipher ou chiffrement applicatif ciblé) ; à décider avant SLO-02 |

## Infrastructure et exploitation
| ID | Décision | Recommandation |
|---|---|---|
| D-12 | PC gaming à la demande : acceptable (Wake-on-LAN, service Ollama) ? Environnement jetable pour le benchmark (LXC/VM sans données réelles) | Oui, sur le PC gaming, sans exposition réseau |
| D-13 | Abonnements Claude/ChatGPT : usage interactif uniquement ; clés API dédiées pour Squale | Confirmer ; relire les pages officielles |
| D-14 | Qualification Home Assistant et CalDAV **réels** (prérequis de l'agent domotique) | À planifier dans B3/bêta |
| D-15 | Alternative n8n : confirmer l'écartement pour V1 | Écarter |
| D-16 | Licences : accepter l'AGPL en service séparé (my-virtual-office) ? | Non pour V1 ; inspiration seule |

## Questions ouvertes [M]
Existence d'un dépôt/branche supplémentaire hébergeant B3 non lu ; RAM/stockage du serveur ; version et mode d'exécution du MCP Garmin ; origine du modèle FREMM ; approbation éventuelle du programme développeur Garmin ; avis sur la création d'un module Abonnements & contrats avant le Life OS.
