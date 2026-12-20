# B3-05c — Incidents et supervision indépendante (étude / conception)

Statut : **conception uniquement**, aucune généralisation développée (arrêt prévu au point de contrôle B3-05b).
Tout ce qui suit s'appuie sur l'existant : `events` (alertes, `raiseAlert`, rollup hôte/Docker), `infra_nodes`/`infra_edges` (hébergement, dépendances, arrêt volontaire, maintenance), `deriveState`, `engines/notifications`.

## 1. Constat sur l'existant
- Une alerte = une ligne `events` (source `host:<id>` / `service:<id>` / `integration:docker`). Le **rollup** n'existe qu'à deux endroits codés en dur (hôte arrêté → ses services ; démon Docker → ses services). Aucun modèle d'incident, de cause parente, ni de durée.
- Une seule instance par connecteur (Uptime Kuma, Prometheus, Proxmox…). Aucune notion de *qui* a fait la mesure.
- Les arrêts volontaires et maintenances (B3-01b) suppriment l'alerte mais ne sont pas historisés comme période.

## 2. Modèle proposé

### 2.1 Instances de connecteur (`connector_instances`)
`id, kind (uptime-kuma|prometheus|proxmox|…), label, base_url_ref (secret), vantage ('internal'|'independent'), host_node_id (infra_nodes, où elle tourne), enabled`.
- `vantage` dit **d'où** la sonde regarde : *interne* = tourne dans l'infrastructure supervisée (ex. Uptime Kuma du LXC), *indépendante* = n'en dépend pas (ex. Uptime Kuma sur Home Assistant OS).
- Migration additive ; l'instance historique (variables d'environnement) devient l'instance `default`, ids et droits inchangés.

### 2.2 Vérification identifiée (`check_results`, en mémoire + dernière valeur persistée)
Chaque résultat porte `source_instance`, `checked_at`, `result` (up/down/unknown), `latency`. Une ressource affichée cite ses sources ; deux sources en désaccord s'affichent comme **« désaccord »** (jamais moyennées).

### 2.3 Incident (`incidents`)
`id, status (open|acknowledged|resolved), severity, title, root_ref (nœud ou instance suspectée), cause_certainty ('confirmed'|'assumed'), opened_at, acknowledged_by/at, resolved_at, planned (maintenance), suppressed_by (voluntary_stop|maintenance)` ; `incident_members(incident_id, node_id, first_down_at, recovered_at)`.
- Un incident regroupe des *membres* ; les alertes `events` existantes y sont rattachées (pas de remplacement).

## 3. Corrélation (règles, pas d'IA)
1. **Hébergement** : si un nœud parent (`hosted_on`) est `down` confirmé (3 relevés, comme `OFFLINE_CONFIRM_TICKS`), tous ses descendants hors ligne rejoignent l'incident du parent. Hyperviseur arrêté → LXC → Docker → conteneurs = **un** incident parent.
2. **Dépendance commune** : plusieurs ressources sans parent commun mais avec un même `depends_on` (DNS, proxy, stockage) en défaut dans la même fenêtre de 2 min → incident candidat « dépendance commune » vers cette cible.
3. **Cause supposée ≠ cause certaine** : un incident rattaché par règle d'hébergement ou de dépendance est `assumed` tant que la cause n'a pas été mesurée directement (la sonde du parent elle-même répond *down*). L'interface écrit « cause probable », jamais « cause ».
4. **Désaccord entre vues** : la sonde interne dit *down* et l'indépendante dit *up* → incident `assumed`, libellé « vue interne uniquement » (suspicion : défaut de la sonde ou du réseau interne).
5. **Dédoublonnage** : une alerte ouverte pour une ressource déjà membre d'un incident ouvert n'en crée pas une seconde ; compteur d'occurrences.

## 4. Cycle de vie
ouvert → pris en compte (utilisateur + horodatage, audit) → résolu (retour à `operational` confirmé 2 relevés). Durée = `resolved_at − opened_at` ; durée de rétablissement par membre. Historique consultable (réutilise `events`, pas de table de séries : les métriques restent dans Prometheus).
- **Maintenance planifiée** et **arrêt volontaire** (déjà modélisés) ouvrent une *période* au lieu d'être invisibles : aucune alerte, aucune notification, mais traçables, et exclues de la disponibilité calculée.

## 5. Notifications
- Canaux existants (`notification_channels`, admin global). Règle de sobriété : 1 notification à l'ouverture d'un incident, 1 à sa résolution ; les membres rattachés ensuite ne notifient pas.
- Un compte restreint ne reçoit **jamais** de texte d'incident global : texte neutre reconstruit (déjà en place pour `alerts_view`).
- **Squale arrêté** : les notifications ne peuvent pas venir de Squale. Le cas est traité par une Uptime Kuma *indépendante* qui surveille Squale (`/api/health`) et notifie par ses propres canaux. Squale n'a qu'à (a) exposer un endpoint de santé simple et (b) documenter la configuration de cette sonde. Squale lit cette instance en lecture seule pour l'afficher (« vue indépendante »).

## 6. Procédure de recette contrôlée (aucune panne provoquée sur l'infrastructure réelle)
1. Sur l'infrastructure réelle : **lecture seule** — vérifier que chaque instance est vue, la source citée est la bonne, la fraîcheur est affichée, les arrêts volontaires déclarés (ex. NAS arrêté volontairement) apparaissent comme tels et ne créent aucun incident.
2. Les scénarios de panne (hyperviseur, DNS, Squale) sont joués **uniquement** sur l'infrastructure synthétique de recette (`scripts/recette`), qui passe par les vraies routes mais avec des données simulées.
3. Test réel non destructif de la sonde indépendante : mettre la sonde en *pause* dans Uptime Kuma (opération réversible, sans toucher aux services) et vérifier que Squale affiche « vue indépendante : en pause / inconnue » et non « en panne ».
4. Aucune action de coupure, redémarrage ou arrêt n'est requise ni recommandée.

## 7. Points à valider par le PO avant développement
Seuil de confirmation (3 relevés ≈ 30 s) ; fenêtre de corrélation (2 min) ; libellés « cause probable » ; affichage des désaccords ; conservation de l'historique d'incidents (proposition : 12 mois, SQLite).

## Réalisation (L4)

- Moteur : `engines/incidentsCore.ts` (pur) + `engines/incidents.ts` (cycle de vie, notification unique à l’ouverture et à la résolution, acquittement, historique des changements de sonde). Migration `029_incidents.sql`.
- Uptime Kuma multi-instances : `UPTIME_KUMA_*` + `UPTIME_KUMA_2..4_*` (label, vantage `internal`/`independent`). Chaque sonde garde l’identité de son instance ; une instance injoignable ne dit rien de ses moniteurs.
- Interface : page `/incidents`, onglet « Incidents » des fiches ressource, widgets `incidents-open`, `probe-sources`, `favourite-services`.
- Recette synthétique : deux Kuma simulés (:3112 interne, :3113 indépendant) ; scénarios `hypervisor-outage` (un seul incident groupé, Kuma interne coupé avec son LXC, Kuma indépendant voit la panne), `probe-conflict` (désaccord de sondes), `independent-lost` (instance indépendante injoignable). Vérifié : `scripts/recette/incidents-peek.mjs`.
- Limite : les incidents sont des hypothèses tant que la cause n’est pas confirmée ; la qualification sur l’infra réelle reste à faire.
