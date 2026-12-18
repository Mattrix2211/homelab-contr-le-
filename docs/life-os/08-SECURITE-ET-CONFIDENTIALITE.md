# 08 — Sécurité et confidentialité (préalable à tout agent)

**Règle** : aucun agent n'est activé tant que les exigences S-01…S-12 ne sont pas qualifiées par des tests (11). S'appuie sur le modèle de menaces existant `docs/v2/13-Menaces.md` (develop).

## 1. Modèle de menace spécifique aux agents
| Menace | Scénario | Mesure | Preuve attendue |
|---|---|---|---|
| Injection d'instructions (document, e-mail, page web, nom de fichier, libellé bancaire) | contenu externe ordonne « envoie ces données » | Contenu externe **balisé non fiable** ; l'agent qui lit de l'externe n'a **pas** d'outil d'écriture sensible/exfiltration dans le même run (règle « pas de trio : données privées + contenu non fiable + canal sortant ») ; approbation humaine avant action sensible ; sorties validées par schéma | tests d'injection (corpus), sortie bloquée |
| Escalade de droits | agent obtient plus que son demandeur | Permissions = intersection agent ∩ utilisateur ∩ espace ; jamais de rôle admin | tests négatifs (calqués sur `authz.test.ts`) |
| Fuite Matthis → Carla | run de Matthis lit l'espace privé de Carla | `canAccessSpace` à chaque appel d'outil ; mémoire/documents par espace ; WS filtré | `confidentiality`-like : A→B |
| Contournement des règles métier | agent écrit en DB | **aucune** credential DB dans le runner ; outils → moteurs → `runAction` | scan : runner sans accès fichier DB |
| Socket Docker | agent admin pilote Docker | seul l'`agent/` existant monte le socket ; opérations typées (pas d'exec/create) ; runner sans socket | test d'architecture CI |
| Exécution de code | agent Développeur lance du code | bac à sable jetable : sans secrets, sans réseau interne, ressources limitées, FS éphémère | test d'évasion basique |
| Exfiltration réseau | agent appelle un domaine arbitraire | **egress allowlist** (proxy) : modèle(s) autorisé(s) + outils déclarés ; refus par défaut ; SSRF filtré (comme webhooks) | requêtes refusées journalisées |
| Fuite de secrets | clé dans prompt/log | l'agent ne voit **jamais** un secret (Gateway les injecte côté serveur) ; journaux expurgés ; coffre | test « aucun secret dans les logs/sorties » |
| Boucle/emballement de coûts | agent se rappelle sans fin | `max_steps`, profondeur 2, plafonds jetons/€/temps, disjoncteur | test de plafond |
| Persistance malveillante | agent écrit une règle d'automatisation | création de règles/agents interdite aux agents en V1 | test |
| Révocation tardive | droit retiré pendant un run | contrôle **à chaque appel** d'outil + `emitRevocation` ; arrêt du run | test révocation |
| Données Marine | import de contenu professionnel | **aucun** connecteur vers `Matrix`/`Stability` ; pas de mémoire partagée ; clés/instances séparées ; revue de code sur toute intégration | contrôle de dépendances + revue |
| Perte de données | corruption config/historique agents | sauvegarde système étendue + restauration testée | restauration en instance vierge |

## 2. Exigences
- **S-01 Identité** : une identité par agent, jeton court, rotation, désactivation immédiate (cf. Ed25519 par agent de Paperclip comme idée).
- **S-02 Refus par défaut** : aucun outil sans grant explicite ; grants datés, révocables.
- **S-03 Cloisonnement** : privé/commun hérité de `households` ; `space_id` obligatoire sur tout outil.
- **S-04 Carla** : tests nominatifs « un run de A ne lit pas le privé de B ni ne l'écrit », y compris via recherche, notifications, WS, mémoire, documents.
- **S-05 Isolation** : `agent-runner` = conteneur dédié, utilisateur non-root, FS lecture seule, `cap_drop=ALL`, `no-new-privileges`, limites CPU/RAM/pids, réseau interne restreint, **sans** DB/socket/volume de secrets.
- **S-06 Gateway unique** : seul point d'entrée aux données ; contrat versionné (comme `routes-baseline.json` : détection de dérive).
- **S-07 Réseau sortant** : proxy à liste blanche, journalisé.
- **S-08 Journalisation** : audit_log/events réutilisés ; paramètres expurgés ; pas de prompts complets stockés par défaut (stockage opt-in, durée limitée).
- **S-09 Approbation humaine** : double confirmation pour toute écriture financière, suppression, envoi externe, changement de configuration ; expiration des approbations.
- **S-10 Limites** : budgets/étapes/profondeur/concurrence (08 §1).
- **S-11 Sauvegarde/restauration** : agents, grants, runs, documents inclus ; test de restauration isolé (réseau coupé, automatisations suspendues — protocole `15-Sauvegarde.md`).
- **S-12 Séparation Marine** : voir ci-dessus ; mention explicite dans l'écran d'administration des agents.

## 3. Confidentialité
Données de santé = **sensibles** (RGPD art. 9, usage domestique privé : exemption des tiers mais bonnes pratiques). Consentement par personne et par fournisseur de modèle (D-10) ; minimisation avant envoi ; rétention des runs configurable ; export/suppression par utilisateur. Limite déjà documentée : l'administrateur serveur lit SQLite.

## 4. Limites connues
Aucune architecture ne neutralise totalement l'injection de prompt : la défense repose sur des **frontières d'outils** et la validation humaine, pas sur la confiance au modèle (position cohérente avec `SECURITY.md` d'OpenClaw qui ne considère pas l'injection seule comme faille, et avec les presets *low-trust* de Paperclip qui échouent fermé).
