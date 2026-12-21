# Décisions en attente (à trancher par le PO)

_Aucune décision bloquante à ce stade. Les points ci-dessous sont des choix raisonnables déjà pris, à confirmer ou corriger._

1. **Fiche ressource** : `SeriesChart` maison conservé (compact, clavier). Le passer aussi à Recharts supprimerait un second moteur de courbes mais demande de refaire des tests à la lecture clavier : bénéfice faible, à décider.
2. **Alertes Prometheus natives** (`/api/v1/alerts`) : non intégrées (aucune règle d'alerte n'existe sur l'installation décrite). À intégrer seulement si des règles sont créées dans Prometheus/Grafana.
3. **Historique Home Assistant** : non exploité (le recorder HA n'est pas lu). À décider après la recette réelle.
