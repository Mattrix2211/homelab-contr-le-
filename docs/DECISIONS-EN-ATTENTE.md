# Décisions en attente (à trancher par le PO)

_Aucune décision bloquante. Choix raisonnables déjà pris, à confirmer ou corriger._

**Mise à jour V4.1 — décisions validées par le PO** : migration 037 (arrêts récurrents) autorisée et développée ; M710q volontairement arrêté ; Glances et Homarr retirés définitivement ; Garmin MCP conservé ; `frigate-old-old` est le Frigate actif. Les changements réels de configuration seront faits plus tard, avec le PO.

1. ~~**Service périodique**~~ (fait en V4.1, voir *Planification*) (arrêt récurrent attendu, ex. sauvegarde nocturne) : demande une migration 037 (planification + exclusion du dénominateur de disponibilité). Non faite en V4 ; la maintenance planifiée couvre le cas ponctuel.
2. **Archivage de Glances et Homarr** (conteneurs introuvables) : à faire par vous dans *Infrastructure › propositions / anciennes ressources* ; Squale le recommande mais ne l'applique pas.
3. **Acceptation du LXC « Docker » et des piles** (garmin-mcp, md-beta, monitoring, squale-food) : recommandée ; sans elle les services restent rattachés directement au M83.
4. **Fenêtre de disponibilité** : calculée du premier relevé au dernier (« mesurée sur N j »). Alternative : afficher « — » tant que < 7 j observés.
5. **Fiche ressource** : `SeriesChart` maison conservé (compact, clavier) plutôt que Recharts.
6. **Alertes Prometheus natives** : non intégrées (aucune règle sur l'installation décrite).
7. **Historique Home Assistant** : non exploité.
