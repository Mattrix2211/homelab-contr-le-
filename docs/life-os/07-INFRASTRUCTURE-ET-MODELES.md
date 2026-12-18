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

## 3. Conditions réelles d'utilisation (à relire sur les sources officielles)
Relevé par recherche web (sources **secondaires** pour Anthropic ; documentation OpenAI officielle). Tout est **[H] jusqu'à relecture** de la page officielle.
- **Anthropic** : plusieurs sources indiquent que l'usage des jetons OAuth des comptes Free/Pro/Max dans un autre produit, y compris l'Agent SDK, est interdit par les conditions grand public (clarifié ~19 fév. 2026) ; la voie conforme pour un produit/SDK est une **clé API (Console)** ou un fournisseur cloud. L'exécution du CLI officiel `claude -p` par la personne elle-même serait tolérée ; une source récente affirme que la phrase sur l'Agent SDK a disparu — **contradiction non résolue**. → *Page officielle à relire : `code.claude.com/docs/en/legal-and-compliance`.*
- **OpenAI/Codex** : deux modes de connexion (compte ChatGPT / clé API). OpenAI **recommande la clé API pour l'automatisation/CI** ; l'authentification ChatGPT en CI est « avancée » et à réserver aux cas particuliers ; facturation et règles de données différentes.
- **Conséquence [R]** : **ne pas supposer** qu'un abonnement donne des appels API gratuits. Pour tout traitement non interactif de Squale (agents planifiés, événementiels) : **clés API dédiées avec plafond de dépense** chez le fournisseur et plafonds internes. Les abonnements restent pour l'usage **interactif personnel** (Claude Code/Codex sur le poste du PO, ex. développement de Squale), pas comme moteur de Squale.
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
