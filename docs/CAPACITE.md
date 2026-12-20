# Capacité : ce qui est réutilisé, ce qui est calculé, ce qui ne l'est pas

Principe : **aucun nouveau service**. Squale lit ce qui existe déjà (Prometheus + node_exporter, cAdvisor s'il est scrapé, l'agent Docker) et ne duplique aucune série temporelle (elles restent dans Prometheus).

## Étude de réutilisation
| Besoin | Source existante | Décision |
|---|---|---|
| Classement CPU des conteneurs | cAdvisor `container_cpu_usage_seconds_total` (Apache-2.0) via Prometheus ; à défaut `cpuPercent` de l'agent Docker | **Intégré**, requête PromQL standard `topk(5, sum by (name)(rate(…[5m])))` ; source affichée |
| Classement mémoire | cAdvisor `container_memory_working_set_bytes` ; à défaut `ramMb` de l'agent | **Intégré** |
| Occupation et évolution des disques | node_exporter `node_filesystem_*` (Apache-2.0), filtré sur les vrais systèmes de fichiers | **Intégré** (30 j, pas d'1 h) |
| Date de saturation | `predict_linear` de Prometheus **ou** calcul local | **Calcul local** (régression des moindres carrés) : `predict_linear` ne donne ni fourchette ni confiance, or l'exigence est de ne jamais présenter une prévision comme une certitude |
| Évolution de la consommation moyenne, tendance anormale | mêmes séries | **Intégré** : 7 derniers jours contre les 7 précédents ; « anormal » seulement si l'écart dépasse 10 points **et** deux écarts-types de la moyenne |
| Alertes de capacité configurables | table `admin_settings` existante | **Intégré** : avertissement/critique disque, délai de saturation, historique minimum (Supervision › Capacité › « Seuils d’alerte », administrateur) |
| Plus gros consommateurs de stockage | rien d'existant ne le mesure par conteneur | **Non mesurable aujourd'hui**, dit dans l'interface. Prérequis précis : `docker system df -v` exposé par l'agent Docker (lecture seule). Non ajouté : cela modifie l'agent (pas un nouveau service) et sort du périmètre de ce lot |

Tableaux de bord Grafana / dépôts open source consultés : Node Exporter Full et cAdvisor (tableaux publics) ont servi à **vérifier les noms de métriques et les filtres** (`fstype` exclus : tmpfs, overlay, squashfs…). **Aucun tableau de bord n'est copié** : la licence d'un tableau publié sur grafana.com dépend de son auteur, et Grafana lui-même est sous AGPL-3.0. Seules des requêtes PromQL standard, documentées par Prometheus/node_exporter/cAdvisor (Apache-2.0), sont utilisées.

## Garde-fous de la prévision (`backend/src/engines/capacityMath.ts`, 6 tests)
- **Historique minimum** : 7 jours et 48 points (configurable ≥ 3 j) ; en dessous : « historique insuffisant », **aucune date**.
- **Cas distingués** : stable (|pente| < 0,05 pt/jour), en baisse, croissance régulière (date estimée), croissance irrégulière (R² < 0,5 : tendance seulement, **pas de date**).
- **Fourchette** : bornes à 95 % sur la pente ; la date affichée est « 38 à 61 jours », jamais un nombre seul.
- **Confiance** : correcte (R² ≥ 0,8 et ≥ 14 j), moyenne (R² ≥ 0,5), faible (pas de date).
- **Alerte** : seuil franchi (avertissement/critique), ou prévision **proche et fiable** (borne optimiste ≤ délai configuré, confiance ≥ moyenne). Jamais sur une tendance faible.
- La mention « ce n'est pas une certitude » accompagne toute date.
