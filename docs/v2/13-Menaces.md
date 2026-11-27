# Master Dashboard — modèle de menace

Actifs : finances privées, secrets, accès hôte, données alimentaires, sauvegardes, journal. Frontières : navigateur/API, API/SQLite/coffre, API/agent, connecteurs/services, sauvegarde/stockage. Attaquants envisagés : visiteur, compte foyer compromis, opérateur technique hors périmètre métier, service tiers compromis. Ce modèle n'affirme aucune intrusion observée.

| Menace constatée ou plausible | Preuve L0 / frontière | Réduction et preuve attendue |
|---|---|---|
| Lecture technique trop large | routes containers/logs protégées seulement par session | Permissions ressource ; tests négatifs API/recherche |
| WS après révocation | ws/index.ts contrôle au handshake seulement | Contrôle continu/revocation ; connexion coupée |
| Fuite cache entre comptes | QueryClient global, logout sans purge | Clés par portée, annulation/purge ; test A→B |
| Compromission hôte | Socket Docker dans backend | Agent isolé, allowlist et identité ; aucune exécution arbitraire |
| SSRF / rebinding / redirect | Webhooks et URLs intégrations | Protocoles/hôtes autorisés, résolution contrôlée, redirections refusées ou revalidées |
| Secrets exposés | Webhooks en clair ; Bonap modes IA navigateur | Coffre chiffré, masquage, logs expurgés ; test absence secret |
| Droits règles obsolètes | Automations exécutées admin fixe | Identité et permissions actuelles ; suspension après révocation |
| Panne fausse déclenchant action | Erreur API hôte convertie offline | Distinguer auth/error/unknown/offline ; pas d'action sur incertitude |
| Doubles écritures | Retry POST Bonap ; timeout après réception | Journal, rapprochement, needs_review ; tests concurrence |
| Écrasement batch concurrent | Lecture puis PATCH/PUT extras Mealie | Version/ETag si disponible, verrou et rapprochement ; ne pas copier tel quel |
| Indisponibilité / saturation | Boucles périodiques, logs, PromQL | Taille/charge/concurrence bornées, cache daté, supervision |
| Perte données/clé | Sauvegarde incomplète | Restauration isolée incluant clés versionnées et moteurs |

## Limite administrateur physique

L'indépendance des permissions applicatives n'empêche pas un administrateur disposant de root, de la mémoire du processus ou des clés de déchiffrement d'accéder techniquement aux données. Le chiffrement au repos protège certains vols de supports, pas un hôte actif entièrement compromis. Chiffrer avec une clé détenue exclusivement par l'utilisateur impliquerait une autre architecture et des limitations d'automatisation ; ce n'est pas promis. Documenter clairement cette frontière et limiter accès système, sauvegardes et clés.

Secrets réels, .env de production, logs de conteneurs et services réels n'ont pas été consultés pendant L0-B. Les tests utilisent uniquement des fixtures.
