# Master Dashboard — réutilisation et composants UI

BonApp amont audité : `AymericLeFeyer/bonap`, branche main, commit `032600dde420852f6cc3be4b06d7787a05a96842`, MIT. Il ne faut pas assimiler cet amont au déploiement personnalisé familial. Chaque ligne ci-dessous est MIT pour le code BonApp observé, sous réserve des dépendances recensées en 16. Tests disponibles ≠ tests exécutés : aucune suite BonApp n'a été exécutée.

| Fonction | Référence source | Dépendances | Logique réutilisable / adaptation | UI réutilisable | Tests disponibles | Effort j-p | Parité exigée |
|---|---|---|---|---|---|---|---|
| Recettes, recherche, détail, édition | [src/presentation/pages/RecipesPage.tsx](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/presentation/pages/RecipesPage.tsx) | RecipeRepository ; API Mealie | Mapping DTO et recherche ; adapter erreurs et droits | RecipeCard, RecipeDrawer, RecipeEditorShared : comportement à porter | Repository/éditeur, e2e recipes/simple-recipe | 3–5 | Créer/lire/modifier mêmes champs, filtres et erreurs ; aucun champ utile perdu |
| Portions et ingrédients | [src/shared/utils/servings.ts](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/shared/utils/servings.ts) | Unités/quantités Mealie | Algorithmes purs prioritaires ; éviter conversions implicites | RecipeIngredientsList et CookingMode à adapter | servings.test ; portions e2e ; CookingMode tests | 2–3 | Mêmes résultats fractions, portions nulles, unité absente et arrondis |
| Menus et planification | [src/presentation/pages/PlanningPage.tsx](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/presentation/pages/PlanningPage.tsx) | API mealplans, recettes, dates | Services planning et dates ; validation fuseau/date civile | MealCell et interactions semaine à porter | PlanningStatsService/GuestHistoryService ; planning e2e | 3–5 | Même semaine, portions, invités et modifications ; pas de déduction stock à planification |
| Liste depuis recettes | [src/application/shopping/usecases/AddRecipesToListUseCase.ts](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/application/shopping/usecases/AddRecipesToListUseCase.ts) | ShoppingRepository ; moteur canonique à décider | Agrégation et quantités ; journal de réception distinct | ShoppingPage : lignes et édition adaptées | Usecase/repository tests ; shopping-add-from-recipe e2e | 3–5 | Quantités équivalentes et aucun doublon lors du rejeu de réception |
| Cochage et habituels | [src/application/shopping/usecases/ToggleItemUseCase.ts](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/application/shopping/usecases/ToggleItemUseCase.ts) | Mealie shopping ; listes partagées | Cochage seulement ; ne jamais l’assimiler à entrée Grocy | Contrôles ShoppingPage communs | shopping/shopping-habituels e2e | 2–4 | Cochage réversible sans mouvement stock ; habituels conservés selon périmètre signé |
| Batch cooking | [src/shared/utils/batch.ts](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/shared/utils/batch.ts) | RecipeRepository extras.batchStock | Compte de portions frigo/congélateur ; mapping Grocy à concevoir sans second stock autonome | BatchPage, commandes retour/consommation à porter | batch.test et batch e2e | 3–6 | Historique et portions équivalents ; pas deux autorités pour le même lot ; conflits détectés |
| Invités et statistiques | [src/domain/planning/services/GuestHistoryService.ts](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/domain/planning/services/GuestHistoryService.ts) | PlanningStatsService ; historique menus | Calculs purs et historique ; limiter portée des personnes | GuestsPage/StatsPage à adapter | Services unitaires ; parcours à compléter | 2–4 | Même agrégation sur fixtures ; pas de fuite inter-espace |
| Suggestions équilibrées | [src/shared/utils/balancedMealPlanner.ts](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/shared/utils/balancedMealPlanner.ts) | Données recettes et contraintes | Algorithmes et filtres ; critères explicites | SuggestionsPage/WeeklyMealGenerator à porter | balancedMealPlanner.test | 2–4 | Mêmes contraintes satisfaites ; résultats reproductibles ou tolérances définies |
| Nutrition et IA optionnelle | [src/presentation/pages/NutritionMappingPage.tsx](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/presentation/pages/NutritionMappingPage.tsx) | Services nutrition/LLM, BFF selon configuration | Mapping à qualifier ; ne pas reprendre clés navigateur/localStorage | NutritionBulkPage/MappingPage adaptées si retenues | Couverture de parcours à compléter, exécution non faite | 3–6 | Sources/estimations visibles, opt-in et absence de clé côté client |
| Mode cuisine/kiosque | [src/presentation/pages/KioskPage.tsx](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/presentation/pages/KioskPage.tsx) | Recettes/menus ; authentification MK | Affichage simplifié ; verrouillage et droits à conserver | CookingMode, KioskPage sous shell commun | kiosk e2e ; CookingMode tests | 2–4 | Parcours tactile utile et accès révocable sans compte technique partagé |

Les efforts sont des ordres de grandeur par fonction incluant adaptation et tests, avec dépendances communes ; ils ne sont pas à additionner mécaniquement. Adapter les interfaces de repository aux API typées Master Dashboard, à l'autorisation serveur et à la gestion commune des erreurs. Ne pas importer le routeur, Tailwind/Radix ou le thème BonApp en bloc.

## Constats déterminants

- [MealieApiClient](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/infrastructure/mealie/MealieApiClient.ts) : politique de retry générique (MAX_RETRIES=3 ; request autour de 147, méthodes POST/PUT/PATCH autour de 156–164). Vérifier chaque appel non idempotent avant réutilisation ; une agrégation d'ingrédients ne garantit pas l'absence de duplication réseau.
- [RecipeRepository](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/src/infrastructure/mealie/repositories/RecipeRepository.ts) : updateBatch autour de 383 lit/modifie les extras, PATCH et fallback PUT. Risque de mise à jour perdue sans contrôle de concurrence démontré. Le batchStock est un compte de portions, pas un inventaire de produits/lots Grocy.
- ToggleItemUseCase change l'état coché de la liste ; il n'enregistre pas une réception Grocy. Une ligne cochée ne prouve donc ni achat ni entrée de stock.
- [BFF](https://github.com/AymericLeFeyer/bonap/blob/032600dde420852f6cc3be4b06d7787a05a96842/ha-addon/bonap-bff.cjs) et nginx montrent une architecture plus large qu'un simple frontend. Jeton Mealie partagé et modes de configuration navigateur/LLM doivent être remplacés par des secrets serveur. Pas de reprise de l'architecture d'authentification en l'état.

## Stocks et connecteur personnalisés

Recherches bornées dans Mattrix2211, tentative NeoForge2 et dix forks publics de BonApp : pas d'URL/branche du développement personnalisé confirmée. Fork `greg35/Grocyapp` repéré au commit `62c71f399d5a7a1849f06d1c53a8473c4c3d74a8` : README encore BonApp/Mealie et aucun fichier nommé Grocy/sync dans l'arbre observé. Le nom du dépôt ne prouve pas un connecteur. Aucun audit exhaustif de tous les comptes privés ou de tout le contenu de ce fork n'est revendiqué. Ce point ne bloque pas la qualification du socle ni l'absorption amont ; il bloque toute affirmation de parité avec la personnalisation inconnue.

## Inventaire UI Homelab

Tous les chemins suivants sont sous [frontend/src](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/frontend/src), au commit Homelab fixé. Réutilisation interne ; droits de publication à clarifier (16). Aucun test UI existant trouvé.

| Composants | À conserver | Adaptation / test attendu |
|---|---|---|
| styles/tokens.css, styles/global.css | Palette, espacements, thèmes | Tokens sémantiques communs ; contraste et responsive |
| AppShell, Sidebar, TopBar | Structure/navigation | Modules facultatifs, permissions, identité Master Dashboard/Homelab |
| ActionButton, ConfirmModal, ResourceDrawer | Interactions communes | Focus, clavier, confirmation serveur pour actions sensibles |
| EmptyState, ErrorState, Skeleton, StatusBadge | États visuels | Ajouter ancien/non configuré/indisponible distincts |
| MetricCard, MetricChart, HostCard, DiskCard, StorageCard | Affichage technique | Garder métriques/fraîcheur ; jamais détourner estimation en donnée réelle |
| ContainerRow, GuestRow, ServiceCard, AlertCard, EventRow | Parcours Homelab | Autorisations ressource, états et régressions visuelles |
| CommandPalette, NotificationCenter | Recherche/notifications | Filtrage serveur et purge cache ; confidentialité des compteurs |
| Settings, displaySettings | Préférences persistantes | Reset effectif par défaut ; formulaires connecteurs communs |

## Deux architectures réalistes comparées

| Option | Réutilisation | Complexité/coût relatif | Risques |
|---|---|---|---|
| A, coexistence transitoire autorisée | Homelab et BonApp restent séparés, moteurs conservés | Faible effort initial ; maintien de deux expériences et configurations | Jetons/autorités divergents ; n'atteint pas seule l'expérience unifiée cible ; aucune iframe pour masquer cet écart |
| B, cible validée | Monolithe modulaire React/Express/SQLite, logique BonApp portée, Grocy/Mealie via adaptateurs ; agent technique séparé | Effort initial moyen ; moins de redondance UI à terme ; pas de nouveaux services sauf agent justifié par isolation | Parité, concurrence et contrats externes à qualifier ; migration progressive requise |

C est reportée par décision PO ; aucun nouveau moteur de stocks conçu. B est justifiée par la proximité React/TypeScript et les algorithmes/tests réutilisables, sans promettre une compatibilité directe des composants React 19/Router 7 avec le socle React 18/Router 6.
