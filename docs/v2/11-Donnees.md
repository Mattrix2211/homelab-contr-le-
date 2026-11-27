# Master Dashboard — données et sources de vérité

Référence détaillée des autorités ; les modules n'écrivent pas simultanément la même donnée dans deux moteurs.

| Donnée | Autorité cible | Copie Master Dashboard | Portée / conflit |
|---|---|---|---|
| Identités, espaces, permissions | SQLite Master Dashboard | Native | Utilisateur/foyer ; version et audit |
| Transactions et enveloppes | Actual, sous POC | Références/cache daté | Budget autorisé ; imported_id et rapprochement |
| Abonnements, prévisions | Master Dashboard | Native | Personnel ou foyer ; montants exacts |
| Produits, lots, péremptions, mouvements | Grocy | Références + journal orchestration | Portée connecteur ; jamais second moteur de stock |
| Recettes et menus | Mealie | Références/cache | IDs stables, version/ETag si disponible |
| Liste de courses | Ouvert : Mealie OU Grocy | Vue + correspondances | Un seul écrivain canonique après ADR-04 |
| Plats batch BonApp existants | Extras recettes Mealie, constat amont | Migration à spécifier | Parité séparée ; pas assimilation silencieuse aux lots Grocy |
| Calendriers externes | Apple iCloud | Cache/cursor/UID/ETag | Calendrier autorisé ; conflit explicite |
| Tâches, rappels, projets | Master Dashboard | Native | Moteur mutualisé avec recurrence et événements |
| Immobilier, véhicules, animaux | Master Dashboard | Native | Références Task, Reminder, ExpenseLink ; pas de duplication financière |
| Domotique/énergie | Home Assistant | Cache et estimation tarifaire | Entités et commandes explicitement accordées |
| Infrastructure | Services existants | Cache daté/audit | Agent technique, non domaine familial |
| Secrets | Coffre chiffré Master Dashboard | Ciphertext + keyVersion | Clé maîtresse hors base ; rotation/restauration séparées |

Modèles natifs proposés : User, Household, Membership, Space, Permission, ModulePreference, IntegrationConfig, ExternalRef, SyncCursor, Task, Recurrence, Reminder, Project, Subscription, ForecastItem, ExpenseLink, AssetProperty, Vehicle, Pet, ReceiptOperation, AutomationRule, Event, Notification, AuditEntry. owner/space obligatoires selon type ; timestamps UTC et date civile distincts ; Europe/Paris configurable. Référence externe unique par instance+type+id. Aucune pièce jointe documentaire généraliste.

Flux réception proposé : réception ID stable → pending → processing → applied/failed/needs_review. Contrainte unique locale et verrou ; après timeout inconnu, rapprocher le mouvement externe avant tout retry. Stock décrémenté à la consommation confirmée, pas à la planification. Une réservation éventuelle est une donnée distincte et ne diminue pas le stock physique.
