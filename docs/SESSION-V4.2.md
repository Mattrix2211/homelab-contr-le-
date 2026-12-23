# V4.2 — journal de continuité (23/12/2026, pilotage /rc)
Mission : recette réelle (lecture seule) de la V4.1 installée (ee1717e), puis corrections dans le dépôt, qualification CI, livraison `Squale-Livraison-V4.2.zip` (local). Limites : infra réelle en lecture seule, pas de déploiement, pas de main, pas de force push. Chantier PC suspendu.

## Environnement
- Au démarrage, `C:\Users\matth\squale-dev` et les livraisons V4/V4.1 locales (dossiers et ZIP) n’existaient plus (non supprimés par moi). Dépôt re-cloné depuis GitHub (822dfea). Node 22 portable absent : Node 24 utilisé.

## Observé en réel (GET + navigation uniquement)
- Backend 2.0.0-beta.3-int.2, 48 ressources (18 acceptées, 30 proposées).
- A1 **Deux alertes disque pour une seule mesure** : « disque /etc/hosts à 88 % » et « disque /tmp à 88 % » alors que *Capacité* fusionne déjà ces montages (une ligne `/tmp`, 5 montages cités). Le moteur d’alertes n’utilise pas la fusion.
- A2 La ligne fusionnée est étiquetée `/dev/zram2` (30 Go, 87,5 %) : un zram de 30 Go est invraisemblable, le support réel est plus probablement la partition de données (`mmcblk0p7`) ; le représentant choisi est mauvais.
- Propositions d’inventaire : 30 conseils (accepter 6, archiver 15, vérifier 8, dont 3 copies transitoires certaines).
- A3 **Infrastructure** : la carte démarre à y≈3 230 px sous 30 propositions (3 écrans à défiler) ; les trois dispositions fonctionnent sur les vraies données (Par machine = meilleure lecture : M83 / M710q / Raspberry côte à côte).
- A4 **Frigate sans courbes** : `meta.containerNames=["frigate"]` alors que le conteneur actif est `frigate-old-old` ; la valeur live passe (CPU 49 %) mais `/infra/:id/series` renvoie 0 point (cpu, ram, réseau, disque). Les séries ignorent la règle `containerMatches` utilisée par le live.
- A5 Fiche ressource : interrupteur « arrêt volontaire » sans libellé visible (seule une phrase en dessous) ; bouton « Doublon… » tronqué ; « Origine : Historique » peu clair.
- A6 **Stockage** : la page n’affiche que M710q « Dégradé » (il est volontairement éteint, pas encore déclaré) ; aucun disque de M83/Raspberry (ils ne sont que dans Supervision › Capacité).
- A7 **Réseau** : NPM « Aucun hôte proxy » (à vérifier : intégration non configurée ou vraiment vide ?). **Home Assistant** : Zigbee2MQTT/Mosquitto/Matterbridge « Non configuré » alors que le diagnostic de la même page dit « Pont Zigbee2MQTT en ligne, 31 appareils ».
- A8 Administration › Conteneurs : prometheus, grafana, node-exporter, portainer affichent l’image sous forme de `sha256:…` illisible.
- A9 **Incidents/Kuma** : une seule instance Kuma (« default », vue interne) ; sondes Glances 0 %, Homarr 26 %, TrueNAS 0 % comptées dans les disponibilités alors que Glances/Homarr sont retirés et le M710q éteint ; « Aucune sonde indépendante » → la 2ᵉ instance (HAOS, 192.168.1.152:3001) est à raccorder. Le moniteur « Uptime Kuma — HAOS » de la 1ʳᵉ instance est à 100 %.
- HA : 2 511 entités, 1 529 sans réponse (875 orphelines probables, esphome 285 à 100 %).

## Corrigé dans le dépôt (non déployé)
- A1/A2 `capacity.ts`, `storageLayers.ts`, `repo.ts` : une alerte disque dont le système de fichiers n’est plus un disque mesuré (fusionné avec un autre point de montage) est résolue ; la fusion garde le point de montage lisible mais le support le plus précis (partition réelle > libellé zram/inconnu).
- A3 `ProposalsAdvisor` : au-delà de 3 propositions, détail replié (« Examiner »), actions groupées conservées ; la carte remonte dans le premier écran.
- A4 `lifecycle.liveContainerName` + route séries : les courbes d’un service suivent le conteneur réellement apparié par la supervision (frigate → frigate-old-old).
- A5 libellé visible « Arrêt volontaire » ; A6 page Stockage = Capacité des machines mesurées ; A8 `formatImage` (images sans nom lisibles).
- Tests : `tests/e2e/recette-v42.spec.ts` (4), `storage-layers-b305e` (+3). Playwright complet local : 159 passés.
- **Limite d’environnement** : Node 22 absent, `better-sqlite3` ne se compile pas sous Node 24 → tests backend avec base et `tsc` backend vérifiés **uniquement en CI** (pas de téléchargement d’outil sans votre accord).
- Corrections complémentaires : A7 corrigé (NPM était bien raccordé ; « Aucun hôte proxy » = état vide pendant le chargement, indicateur ajouté pour NPM et WireGuard) ; message Prometheus M710q ; lien panneau machine → fiche ; note de stockage en ⓘ.
- Reste (décision/limite) : Zigbee2MQTT/Mosquitto/Matterbridge « Non configuré » alors que le diagnostic HA voit le pont ; sondes Kuma de ressources retirées encore comptées ; 2ᵉ instance Kuma à raccorder par vous.
- CI : 0c57001 qualification ✔ installation ✔ ; dernière révision poussée avec le déclencheur de recette.
