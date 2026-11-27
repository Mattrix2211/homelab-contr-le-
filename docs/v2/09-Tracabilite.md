# Master Dashboard — traçabilité

Périmètre des statuts : dépôt Homelab au commit fixé dans 20. « Absent » signifie absent de ce périmètre inspecté, pas inexistant dans un service familial. « Partiel » ne signifie pas qualifié. Aucun besoin complet n'est déclaré livré par le seul audit statique. Les critères normatifs restent exclusivement dans [02](02-Exigences.md). Sources externes et parité : [18](18-Reutilisation.md).

| Exigence | Statut | Preuve au commit | Écart | Lot proposé |
|---|---|---|---|---|
| CORE-01 | Partiel | [backend/src/middleware/auth.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/middleware/auth.ts) | Comptes/rôles globaux ; pas de portée ressource/foyer | L1-B |
| CORE-02 | Partiel | [frontend/src/lib/displaySettings.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/frontend/src/lib/displaySettings.ts) | Affichage/navigation ; pas de cycle de vie complet des modules | L1-F |
| CORE-03 | Partiel | [frontend/src/pages/Settings.tsx](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/frontend/src/pages/Settings.tsx) | Préférences persistées ; constructeur libre de widgets absent | L1-F |
| CORE-04 | Partiel | [backend/src/config/env.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/config/env.ts) | Connecteurs principalement configurés au bootstrap ; formulaire complet absent | L2 |
| CORE-05 | Partiel | [backend/src/routes/search.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/routes/search.ts) | Recherche technique et notifications ; filtrage métier absent | L1-B |
| CORE-06 | Partiel | [frontend/src/styles/global.css](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/frontend/src/styles/global.css) | Responsive déclaré ; accessibilité et appareils non testés | L1-F |
| CORE-07 | Partiel | [backend/src/engines/backups.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/engines/backups.ts) | Jobs externes ; restauration complète MK absente | L1-E |
| LAB-01 | Partiel | [frontend/src/App.tsx](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/frontend/src/App.tsx) | Fonctions observées ; parité non signée, exécution intégrée non testée | L1-A/G |
| LAB-02 | Partiel | [backend/src/engines/actions.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/engines/actions.ts) | Rôles et confirmation UI ; portée ressource/agent manquants | L1-B/D |
| FIN-01 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun moteur financier intégré | POC Actual puis L3 |
| FIN-02 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucune gestion budgets/enveloppes | L3 |
| FIN-03 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucune répartition financière par espace | L3 |
| FIN-04 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun registre abonnements/contrats | L3 |
| FIN-05 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun crédit/prévision métier | L3 |
| FOOD-01 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun connecteur Grocy dans Homelab | POC alimentaire puis L4 |
| FOOD-02 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun journal de réception idempotent | L4 |
| FOOD-03 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | BonApp amont fournit un candidat ; absent du dépôt Homelab | L4 |
| FOOD-04 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Candidat BonApp/Mealie externe ; autorité ouverte | POC alimentaire |
| FOOD-05 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun protocole consommation/correction Grocy | L4 |
| ORG-01 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun CalDAV | POC Apple puis L5 |
| ORG-02 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Événements techniques ≠ tâches métier | L5 |
| ORG-03 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun projet foyer | L5 |
| HOME-01 | Partiel | [backend/src/integrations/homeassistant.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/integrations/homeassistant.ts) | États/commandes techniques ; sélection graphique et énergie incomplètes | L6 |
| PROP-01 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun modèle immobilier | L6 |
| CAR-01 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun modèle véhicule | L6 |
| PET-01 | Absent | [Arbre et manifeste](preuves/source-manifest.json) | Aucun modèle animal | L6 |
| AUTO-01 | Partiel | [backend/src/engines/automation.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/engines/automation.ts) | Règles techniques ; simulation et correspondance actions incomplètes | L1-G/L7 |
| AUTO-02 | Partiel | [backend/src/engines/automation.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/engines/automation.ts) | Cooldown existant ; idempotence et boucles non qualifiées | L1-G/L7 |

| Exigence transverse | Statut | Preuve / qualification manquante | Lot |
|---|---|---|---|
| NFR-01 | Partiel | tokens.css, AppShell ; aucun parcours externe absorbé | L1-F/L4 |
| NFR-02 | Partiel | Settings et config/env.ts ; connecteurs encore env | L2 |
| NFR-03 | Absent | auth.ts et ws/index.ts : rôles techniques globaux | L1-B |
| NFR-04 | Absent | docker-compose.yml : socket backend | L1-D |
| NFR-05 | Absent | db/repo.ts : URLs de notifications non chiffrées | L1-C/E |
| NFR-06 | Partiel | monitoring.ts/anomaly.ts ; fraîcheur et erreur à distinguer | L1-G |
| NFR-07 | Partiel | 11 essais DB réussis ; intégration/rollback complet non exécutés | L1-A/E/G |
| NFR-08 | Absent | Aucun connecteur alimentaire ; choix liste non arbitré | POC/L4 |
| NFR-09 | Existant prouvé documentaire | Décision PO et présent référentiel ; renommage distant non exécuté | Après validation |

Non vérifiable : version réellement déployée, droits/données des services familiaux, fonctionnalités du BonApp personnalisé, stock personnalisé et connecteur Grocy-Mealie non identifiés. Ne pas transformer ces inconnues en « absent » ni en parité acquise. Les tests d'acceptation sont ceux de 02 ; scénarios de sécurité dans 10/13, protocoles dans 19 et sous-lots dans 17.
