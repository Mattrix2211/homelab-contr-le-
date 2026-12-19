# 07 — Infrastructure et modèles d'IA

## 1. Inventaire fourni (non vérifié sur site)
Serveur Lenovo (Proxmox, LXC Docker avec Portainer/AdGuard/Frigate/Prometheus/Grafana…), Home Assistant (Pi), PostgreSQL disponible, PC gaming (Ryzen 5 7600X, RX 7800 XT 16 Go, 32 Go RAM), TrueNAS **arrêté volontairement**. **[M]** RAM/CPU/stockage libres du serveur, version Proxmox, liste des LXC actifs, Wake-on-LAN possible sur le PC gaming, réseau/VLAN.

## 2. Répartition des traitements [R]
```mermaid
flowchart TB
  subgraph SRV[Serveur permanent Lenovo / LXC Docker]
    SQ[Squale backend + frontend + agent + finance-worker]
    AR[agent-runner léger, sans GPU]
    RT[Routeur de modèles / LiteLLM éventuel]
  end
  subgraph PC[PC gaming, à la demande]
    OL[Ollama / llama.cpp, modèles 7-14B]
  end
  subgraph CLOUD[Fournisseurs externes sous plafond]
    A[API Anthropic]
    O[API OpenAI]
  end
  SQ --> AR --> RT
  RT -->|tâches courantes ou difficiles, données minimisées| A & O
  RT -->|tâches peu sensibles, hors-ligne| OL
  RT -. repli .-> OL
```
| Charge | Où | Pourquoi |
|---|---|---|
| Squale, runner d'agents (orchestration, outils) | Serveur permanent | léger (I/O), pas de GPU |
| Inférence interactive de qualité (coach, finance, admin) | API externe plafonnée | qualité, aucune charge GPU, pas d'achat |
| Résumés, classification, embeddings, brouillons non sensibles | PC gaming (Ollama) **si éveillé** | gratuit à l'usage, données locales |
| Travaux nocturnes planifiés | API Haiku-classe ou PC si éveillé | coût/latence |
| Entraînement | Hors périmètre | — |
Le PC gaming **n'est jamais un prérequis** : absent → repli API (ou file d'attente). Réveil par Wake-on-LAN + service Ollama [H : à tester ; RDNA3 via ROCm/Vulkan, support à vérifier sur la distribution/OS choisi]. Ordre de grandeur [H, non mesuré] : modèles quantifiés 7–14 B tiennent dans 16 Go de VRAM ; un 30 B+ n'y tient pas entièrement. **Aucun achat de matériel prévu.**

## 3. Abonnements Claude Code / Codex : ce qui est officiellement permis (révisé)
Sources : pages **officielles** Anthropic lues le 2026-12-19 (liste et dates en 12). Les pages OpenAI officielles étaient **inaccessibles** depuis cette session (réseau) : les éléments OpenAI viennent d'extraits de recherche web, donc **[H] à vérifier**. Aucune page n'est datée, sauf l'article de support Anthropic.

### 3.1 Anthropic — ce que disent les pages officielles [F]
| Sujet | Énoncé officiel (cité/résumé) | Source |
|---|---|---|
| Usage de `claude -p` / Agent SDK avec son propre abonnement | « when you're signed in with your Claude plan, the Claude Agent SDK and `claude -p` still draw from your subscription limits » | support « Use the Claude Agent SDK with your Claude plan » (en-tête 30 oct. 2026) |
| Changement annoncé puis suspendu | « We've paused the previously-announced changes to Claude Agent SDK usage » (mise à jour du 15 juin 2026) ; crédits API mensuels pour Max/Ultra/Team réservés au SDK/`claude -p` exécutés avec une **clé API** | idem |
| Limite de l'usage | « Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of Claude Code and the Agent SDK » | `code.claude.com/docs/en/legal-and-compliance` |
| Nature de l'OAuth | conçu pour « ordinary use of Claude Code and other native Anthropic applications » | idem |
| Produits/services de tiers | « Developers building products or services … including those using the Agent SDK, should use API key authentication » ; interdiction d'offrir la connexion Claude.ai dans son application ou d'acheminer des requêtes via les identifiants d'un forfait **pour le compte de ses utilisateurs** ; interdiction de collecter/stocker/intermédier des identifiants ou jetons de session Claude.ai ; ne pas modifier le binaire ni contourner son authentification | idem |
| Automatisation CI | `claude setup-token` produit un jeton OAuth d'**un an** (`CLAUDE_CODE_OAUTH_TOKEN`) « pour pipelines CI et scripts » (Pro/Max/Ultra/Team/Enterprise) ; la page GitHub Actions autorise un jeton OAuth (« runs use your Claude subscription ») mais recommande une clé API pour les secrets partagés | `/docs/en/authentication`, `/docs/en/github-actions` |
| Priorité des identifiants | `ANTHROPIC_API_KEY` l'emporte sur le jeton OAuth ; en mode non interactif (`-p`), la clé est **toujours** utilisée si présente | `/docs/en/authentication` |
| Conditions grand public (en vigueur 8 oct. 2025) | §3 interdit l'accès automatisé « sauf via une clé API Anthropic ou lorsque nous l'autorisons explicitement » ; §2 interdit le partage d'identifiants de compte ; application sans préavis | Consumer Terms |
| Agents multiples / sous-agents | **Aucune page n'en traite directement** | — |

### 3.2 Lecture par cas d'usage [H, qui n'est pas un avis juridique]
| Cas | Appréciation | Niveau de risque |
|---|---|---|
| A. Le PO lance **lui-même** Claude Code interactif (développement) | Usage ordinaire, expressément prévu | Faible |
| B. Exécution **non interactive personnelle** (`claude -p`, jeton `setup-token`, tâche planifiée du PO sur sa machine/CI privée) | Prévue par la doc (« CI pipelines and scripts », `-p` sur forfait) ; la clause « usage ordinaire/individuel » s'applique ; la clause §3 des conditions grand public reste **ambiguë** sur l'automatisation | **Moyen** (zone grise) |
| C. **Agents spécialisés** de Squale lancés par un service (plusieurs agents, plusieurs runs en parallèle, déclenchés par événements) avec le jeton du PO | **Aucun texte** ne l'autorise ni ne l'interdit explicitement ; relève de « produit/service » si d'autres personnes (Carla…) en bénéficient ; jeton à longue durée stocké dans un service = « stocker » un identifiant | **Moyen à élevé** |
| D. Squale **achemine pour d'autres utilisateurs** (foyer) via le forfait d'un seul | Explicitement **interdit** (« on behalf of their users ») | **Élevé — à éviter** |
| E. Passage à une **clé API Console** (plafonnée) | Voie recommandée pour produits/services et prioritaire en `-p` | Faible (coût variable) |

### 3.3 Contradictions/ambiguïtés relevées dans les pages officielles [F]
1. Le forfait Free apparaît tantôt exclu, tantôt non précisé pour `setup-token`.
2. L'article de support (SDK sur forfait « inchangé ») et la page légale (produits ⇒ clé API) peuvent sembler opposés ; la distinction tient à **qui** utilise : soi-même vs des tiers.
3. « Own use » du Agent SDK : toléré avec son forfait, mais l'Agent SDK est aussi cité comme exemple de produit nécessitant une clé API.
4. Conditions grand public §3 (automatisation interdite sauf clé API) vs article de support (SDK/`-p` sur forfait) : l'« autorisation explicite » est donnée par le second, sans le dire.
5. Un jeton partagé entre plusieurs personnes/services contredit §2 (partage d'identifiants).
6. « Ordinary individual usage » n'est pas défini (nombre d'exécutions parallèles, planification, agents).
**Recommandation** [R] : si le PO veut s'appuyer sur son abonnement pour des agents automatisés, **obtenir une confirmation écrite du support Anthropic** (D-13) ; en l'absence de réponse, planifier avec des clés API plafonnées (cas E) et traiter l'abonnement comme un bonus interactif.

### 3.4 OpenAI / Codex [H — pages officielles non lues]
- Codex est inclus dans les forfaits ChatGPT ; limites variables selon le forfait (fenêtre de 5 h + hebdomadaire selon le plan) ; `/status` affiche l'usage.
- `codex exec` (non interactif, JSONL, reprise) est annoncé stable ; `codex login` accepte compte ChatGPT (OAuth/appareil), clé API ou jeton d'accès.
- La doc recommande la **clé API** pour le programmatique/CI ; un guide « avancé » décrit la copie de `~/.codex/auth.json` depuis une machine de confiance : un seul poste ou flux sérialisé par copie, fichier à traiter comme un mot de passe, authentification gérée par ChatGPT uniquement ; jetons d'accès d'entreprise pour automatisation de confiance (expiration minimale un jour), pas pour CI publique/forks.
- **[M]** : aucune déclaration officielle trouvée sur la légitimité de copier des identifiants d'abonnement ChatGPT vers un exécuteur privé multi-agents. À vérifier : autoriser `developers.openai.com`/`openai.com` dans l'environnement (D-18) ou lecture par le PO.

### 3.5 Garde-fous retenus quel que soit le choix [R]
Ne jamais coder d'authentification d'abonnement dans Squale ; ne pas stocker de jeton OAuth dans la base ; si un jeton d'abonnement est un jour utilisé, il reste dans l'environnement du poste/CI du PO, un seul exécuteur, hors du coffre partagé, avec repli automatique sur clé API plafonnée ; aucun usage pour le compte d'un autre membre du foyer.
- **Garmin** : API non officielle, conditions à relire (04).

## 4. Routeur de modèles [R]
Une interface unique `ModelRouter.complete({tier, sensibilité, outils, budget})` :
- **Paliers** : *léger* (classe Haiku / local 7-8 B), *standard* (classe Sonnet), *raisonnement* (classe Opus ou équivalent OpenAI) — identifiants de modèles dans la configuration, pas dans le code ; tarifs **[M]** non figés ici (à relever à la mise en œuvre).
- **Politique de sensibilité** : données de santé/finance → pas de modèle externe sans consentement par espace ; sinon minimisation (agrégats, pas de libellés bruts) ; local pour le plus sensible si qualité suffisante.
- **Limites** : plafonds par run/jour/mois/fournisseur, `max_tokens`, `max_steps`, délai ; **coupure dure** au plafond.
- **Suivi des coûts** : `agent_runs.coût` + table `model_usage` (tokens, tarif configurable, fournisseur), vue « Consommation » ; alerte à 80 %.
- **Repli** : échec/plafond fournisseur A → B → local → « indisponible » avec message clair (le module classique reste utilisable).
- Réutilisation possible : LiteLLM (proxy multi-fournisseurs, coûts) à tester dans le benchmark, sinon routeur interne (≈ quelques centaines de lignes).

## 5. Ressources [M]
Aucune mesure : rien n'a été exécuté. Plan de mesure en 11 (`docker stats`, RSS/CPU/disque au repos et en charge, VRAM `rocm-smi`). Contrainte de conception : **empreinte au repos nulle** pour les agents ; runner ≤ quelques centaines de Mo [H] ; si le serveur est contraint, le runner peut tourner sur le PC gaming (à la demande) avec les mêmes contrats.
