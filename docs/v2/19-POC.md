# Master Dashboard — protocoles POC isolés

Protocoles proposés, **aucun de ces trois POC exécuté**. Prérequis communs : Linux/Docker isolé, versions et images figées avec digest, volumes fictifs séparés, aucun secret ni montage de production, sorties réseau bornées, budget temps documenté, journal des commandes et résultats. La réussite exige un résultat observable ; un endpoint annoncé dans une documentation n'est pas une preuve de capacité de l'instance. Les commandes exactes de lancement seront fixées après sélection des versions ; ne pas inventer d'endpoint.

## Actual Budget — 3 à 6 jours-personne

But : qualifier Actual comme moteur financier et son contrat d'accès serveur, sans présumer la couverture bancaire française. Références de départ : [API officielle](https://actualbudget.org/docs/api/), [import](https://actualbudget.org/docs/transactions/importing/).

1. Figer versions serveur/SDK ; créer deux budgets fictifs A/B et un budget partagé. Tester les capacités d'accès effectives ; si le moteur ne fournit pas l'isolation nécessaire, démontrer le cloisonnement par adaptateur serveur ou instances avant toute validation.
2. Charger fixtures : salaire 2 000 EUR, courses 45 EUR, transfert interne 100 EUR, achat partagé 60 EUR (40/20), remboursement 10 EUR ; dates Europe/Paris et changement d'heure. Documenter signe et précision monétaire de l'API.
3. Importer deux fois le même CSV, puis fichier partiellement recouvrant ; montrer aperçu et rapprochement. Vérifier zéro doublon selon la stratégie documentée, sinon déclarer capacité insuffisante et préciser le mécanisme nécessaire.
4. Rapprocher soldes et enveloppes avec l'UI native sur les mêmes écritures. Transfert interne exclu des dépenses ; ventilation partagée liée à la transaction originale, pas une seconde transaction réelle.
5. Tester panne réseau, import partiel, répétition, export, sauvegarde/restauration isolée et changements concurrents. Ne pas déclencher de synchronisation bancaire réelle.
6. Tester A ne lit pas B via API MK, exports, caches ou notifications. Le SDK utilisé côté serveur ne doit pas devenir un accès universel pour le navigateur.

Livrables : versions, contrat typé, tableau opérations supportées/non supportées, fixtures, traces expurgées, rapprochements chiffrés et avis go/no-go PO-05. Blocage si isolation impossible, import non rapprochable ou restauration non démontrée. Les abonnements/prévisions peuvent relever de MK ; leur couverture native n'est pas présumée.

## Apple CalDAV — 3 à 6 jours-personne

But : lecture fiable d'abord. Références : [configuration iCloud](https://support.apple.com/guide/icloud/set-up-icloud-calendar-mm36e4d9b2/icloud), [mots de passe d'application](https://support.apple.com/102654), [CalDAV RFC 4791](https://www.rfc-editor.org/rfc/rfc4791), [sync RFC 6578](https://www.rfc-editor.org/rfc/rfc6578). Les RFC définissent des capacités possibles, pas leur disponibilité chez Apple.

Prérequis spécifique : compte Apple de test autorisé, calendriers fictifs et secret créé par le responsable, stocké hors logs. Sans compte de test, seul un mock CalDAV peut être qualifié ; il ne prouve pas la compatibilité iCloud.

1. Découvrir principal/home-set/calendriers et permissions via les réponses du serveur, sans endpoint codé par supposition.
2. Fixtures : événement simple, journée entière, Europe/Paris aux deux changements d'heure, récurrence hebdomadaire, exception déplacée, occurrence supprimée, calendrier partagé lecture seule.
3. Vérifier rendu, UID/RECURRENCE-ID, timezone, limites de fenêtre, pagination si disponible ; relevé ETag et sync-token si supportés ; fallback documenté sinon.
4. Couper réseau, révoquer secret et permission de partage ; afficher ancien/erreur et stopper accès. Tester absence de fuite entre utilisateurs.
5. Phase écriture distincte après autorisation : création, modification conditionnelle If-Match, conflit 412, suppression d'une occurrence vs série. Ne jamais écraser silencieusement une modification concurrente.

Livrables : matrice de capacités observées, captures expurgées, tests de dates et conflits, stratégie reconnexion graphique. Go lecture et go écriture séparés. Ne pas déduire la couverture Apple Reminders de celle du calendrier.

## Alimentation et réception — 5 à 9 jours-personne

But : choisir Mealie ou Grocy comme autorité unique de liste, conserver Grocy pour le stock et Mealie pour recettes/menus. Références : [Grocy](https://github.com/grocy/grocy), [API Mealie](https://docs.mealie.io/documentation/getting-started/api-usage/). Inventorier l'API de la version de test avant d'écrire l'adaptateur.

Fixtures : riz 1 kg, lait 2 x 1 L, deux lots et dates, produit inconnu, code-barres inconnu, achat partiel, substitution, quantité fractionnaire, emballage 6 unités, conversion impossible. Une recette planifiée pour 2 puis 4 portions ; portion batch préparée déjà comptée séparément des ingrédients.

1. Comparer les deux candidats liste : ajouts manuels/recette/menu, partage/concurrence, unités, éléments non alimentaires, suppression, historique, mapping IDs et possibilités API. Livrer tableau de capacités, pas deux moteurs écrivains simultanés.
2. Dans un seul scénario actif, générer liste et comparer besoin/stock à unités compatibles. Sans conversion démontrée : bloquer ou demander choix explicite.
3. Réception : aperçu, quantité réellement reçue, lot/emplacement/date, confirmation et identifiant d'opération stable. États proposés : draft, confirmed, sending, applied, needs_review, cancelled. Le journal MK suit l'opération ; Grocy demeure vérité du stock.
4. Injecter : double clic, deux clients, reprise après crash avant envoi, après réponse, et après écriture distante mais avant réponse. Si l'API distante ne fournit pas d'idempotence ou preuve de rapprochement, ne pas rejouer automatiquement l'opération incertaine : needs_review et rapprochement utilisateur. Aucun « exactement une fois » promis sans démonstration.
5. Rejouer achat et restauration locale après mouvement distant : stock inchangé au second traitement. Tester réception partielle/substitution et lien à la bonne ligne ; cocher une ligne ne doit pas augmenter le stock.
6. Planifier/déplanifier repas : aucun mouvement Grocy. Consommer seulement après confirmation ; correction compensatoire auditée, sans effacer historique. Une portion batch ne doit pas être comptée à la fois comme portion disponible et comme ingrédients encore disponibles après consommation effective.
7. Exécuter simultanément corrections manuelles moteur/MK et vérifier réconciliation. Évaluer le CAS des extras BonApp et les retries Mealie ; ne pas reporter aveuglément le comportement amont.

Livrables : contrat de réception, table de correspondance unités/IDs, journal de scénarios, stock initial/final attendu/observé, choix motivé liste à soumettre PO-04, critères de parité BonApp signables. Refus de qualification si doublon, mutation à simple planification, écriture incertaine rejouée ou stock fantôme. Les connecteurs personnalisés inconnus ne sont pas supposés couvrir ces cas.
