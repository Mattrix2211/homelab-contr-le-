# B3-05e — Fiabilisation du Homelab sur infrastructure réelle : livraison

Branche `develop/master-dashboard`. Aucune fusion dans `main`, aucun déploiement, aucune action sur l'infrastructure réelle.
**Toute la qualification ci-dessous est SYNTHÉTIQUE** (tests automatisés, banc de recette fictif). Rien n'est « qualifié réel » : voir § 6.

## 1. Rapport de causes racines

Chaque cause a été établie par lecture du code puis reproduite par un test. Les symptômes viennent des audits de la v2.0.0-beta.3-int.2.

| # | Symptôme observé | Cause racine | Certitude |
|---|---|---|---|
| 1 | « 0 cible active, 3 machines sans cible » | `promInstanceFor` ne savait fabriquer que `instance="<ip>:9100"` ; toute étiquette renommée, tout nom DNS ou port différent donnait « sans cible ». Le diagnostic confondait aussi « série absente » et « Prometheus n'a pas répondu » (`query()` avalait l'erreur). | Code : certaine. Étiquettes réelles de l'infrastructure : **non vérifiables depuis Squale** (voir § 6). |
| 2 | LXC 100 sans nœud propre | **Défaut logiciel**, pas une découverte refusée : la boucle de supervision ne proposait que des conteneurs ; les invités Proxmox n'étaient proposés que par le bouton manuel « Découvrir ». | Certaine |
| 3 | Fantômes (garminia-, voice, piper, whisper, Homarr, Glances, anciens cAdvisor, anciens identifiants Garmin) | La réconciliation ne marquait jamais ce qui avait disparu ; une recréation Compose (`<12 hex>_nom`) était proposée comme nouvelle ressource. | Certaine |
| 4 | Protections « fantômes » (`adguard`, `nginx-proxy-manager`) | Alias de l'ancienne liste ajoutés sans vérifier leur présence dans l'inventaire. Les vraies protections (`npm`, `adguardhome`) existaient : **pas de faille de permission**, mais une protection par nom seul qui se perdait au renommage ou à la recréation. | Certaine (mécanisme vérifié côté serveur) |
| 5 | Disponibilité de TrueNAS à 0 % | La disponibilité des sondes Kuma ignorait l'état « arrêt volontaire » ; aucune période d'arrêt n'était mémorisée. | Certaine |
| 6 | Une seule source Kuma visible | Seule l'instance principale figurait au catalogue d'intégrations ; la seconde n'existait que par variables d'environnement. | Certaine |
| 7 | Alertes « Docker injoignable » répétées | Pas de regroupement ; vraisemblablement les redéploiements fréquents de Squale. | Regroupement : certain. Lien avec les redéploiements : **hypothèse**. |
| 8 | 1 435 entités indisponibles sur 2 477 | Aucune ventilation ; « inconnue » comptait comme indisponible. | Certaine (comptage) ; causes réelles : voir § 6 |
| 9 | Zigbee2MQTT « fetch failed » en ~1 ms | Zigbee2MQTT n'expose pas de liste REST garantie sur `/api` (c'est un WebSocket) ; la lecture directe n'est qu'un « au mieux ». | Probable |
| 10 | Écrans vides à l'ouverture de Supervision | La première machine de la liste (arrêtée volontairement) était sélectionnée d'office. | Certaine |

## 2. Anomalies, corrections, tests

| Lot | Correction | Migration | Tests (automatisés, synthétiques) |
|---|---|---|---|
| 1 Protections | Identité d'un conteneur par signaux indépendants : nom canonique (préfixe de recréation retiré), service Compose (`com.docker.compose.service`, champ additif de l'agent), dépôt d'image. Seuls les conteneurs présents sont protégés. Protections d'administrateur : signature mémorisée, suivie après renommage. Aucune permission élargie ; cible inconnue = refus. | 033 | `protection-b305e` (renommage, recréation, alias fantôme, protection manuelle, ancienne ligne), `protection-identity` (inchangé) |
| 2 Prometheus | Lecture de `/api/v1/targets` ; correspondance par adresse collectée (automatique), nom DNS ou job (proposition), ambiguïté signalée ; états cible et mesure distincts ; associations confirmées par un administrateur ; historiques sur l'instance résolue ; diagnostic par état. | 032 | `prom-targets` (pur), `prom-resolver` (routes, associations, illisible, LXC), `series` |
| 3 Ressources | États : découverte, proposée, confirmée, active, arrêt volontaire, absente temporairement, obsolète (seuil configurable, 72 h), archivée. Absence écrite **uniquement** par une collecte saine et non vide. Recréation Compose non proposée. Nettoyage : aperçu d'impact, archivage et restauration en lot, fusion de doublons. Rien n'est supprimé. | 035 | `lifecycle-b305e` |
| 4 Topologie | Invités Proxmox proposés automatiquement (5 min), jamais validés automatiquement ; un invité disparu est marqué absent. | — | `lifecycle-b305e` (invités) |
| 5 Arrêt volontaire | Périodes d'arrêt mémorisées et exclues de la disponibilité ; sans durée observable : « indéterminée » (jamais 0 % ni 100 %) ; règle de reprise configurable (délai, 10 min par défaut, 0 = immédiat) sans fausse alerte ; historique conservé. | 034 | `voluntary-stop` |
| 6 Kuma et incidents | Instances 1 à 4 configurables depuis l'interface (adresse, clé en écriture seule, nom, point de vue) ; test par instance ; sonde qui surveille un autre Kuma distinguée de la connexion réelle ; alertes regroupées (nombre, première et dernière occurrence). Squale ne rejoue pas les verdicts Kuma comme événements : pas de doublon des notifications Discord. | — | `kuma-b305e` |
| 7 HA / Zigbee | Entités sans réponse ventilées par intégration, appareil, domaine, zone, avec causes et degré de certitude ; « inconnue » jamais une panne certaine ; désactivées et inutilisées déclarées non observables ; Zigbee2MQTT via l'intégration MQTT de Home Assistant (aucun service ajouté). Aucune entité HA modifiée. | — | `ha-entities` |
| 8 Ergonomie | Supervision ouvre sur une machine réellement mesurée (choix explicite toujours prioritaire) ; disponibilité « indéterminée » affichée ; le Cockpit séparait déjà les arrêts volontaires. | — | recette visuelle synthétique |

Migrations 032 à 035 : **additives** (tables et colonnes nouvelles). Les migrations 001–019 ne sont pas touchées.
Validation locale : Node 22.23.5 isolé, `better-sqlite3` natif ; 11 tests historiques échouent **uniquement sur ce poste Windows** (chemins, threads) et passent sur la CI Linux ; typecheck, lint et build passent.

## 3. Projets étudiés et réutilisés

Étude documentaire seulement (pas d'essai d'installation). Détail du début de lot : `B3-05E-REUTILISATION.md`.

| Projet | Idée retenue | Décision |
|---|---|---|
| Prometheus (`/api/v1/targets`) | Source de vérité des cibles | **Réutilisé** (déjà en place, aucun service ajouté) |
| Alertmanager | Regroupement des alertes répétées | Concept repris, code propre minimal |
| Checkmk (services « vanished ») / Zabbix (LLD, ressources « perdues » avec délai de conservation) | Une ressource disparue est marquée puis retirée après un délai, jamais supprimée d'emblée | Concept repris (états + seuil configurable) |
| Uptime Kuma | Un monitor qui surveille un autre Kuma ≠ connexion | Concept repris |
| Home Assistant (API de gabarits en lecture seule, intégration MQTT) | Zone, appareil, intégration d'une entité | **Réutilisé** (aucun client MQTT ajouté) |
| Beszel, Netdata, Homarr, Homepage, Portainer, Dockge | Découverte et cartes d'état | Étudiés, non adoptés : ajouteraient un service permanent ou dupliqueraient Prometheus |
| Grafana (tableaux existants) | Mêmes séries que les panneaux existants | **Non intégré** : réutilisation des tableaux laissée à l'utilisateur (voir § 6) |

## 4. Mise à jour et retour arrière

Mise à jour (à lancer par vous, jamais par moi) :
1. `scripts/preflight.sh` (lecture seule) puis une sauvegarde chiffrée depuis Administration.
2. Mise à jour habituelle (`update.sh`). Les migrations 032–035 s'appliquent au démarrage ; elles ne modifient aucune donnée existante.
3. L'agent Docker doit être mis à jour avec le backend : il envoie le champ additif `composeService`. Un ancien agent reste compatible (la protection retombe sur le nom et l'image).

Retour arrière :
- Restaurer l'archive prise à l'étape 1 (procédure de restauration existante, testée par `update-from-beta2`).
- Les ajouts de schéma étant additifs, une ancienne version peut lire la base mise à jour ; la restauration reste le chemin recommandé.

## 5. Procédure de recette réelle, sans action destructive

À faire après un déploiement décidé par vous. Lecture seule sauf mention :
1. Administration › Prometheus : chaque machine a un état ; les propositions « À confirmer » sont à confirmer **une par une** (action d'administration, réversible).
2. Administration › Inventaire : consulter les absentes et obsolètes ; **aperçu** avant tout archivage ; archiver est réversible (restaurer).
3. Incidents › Disponibilité : TrueNAS arrêté affiche « Indéterminée ».
4. Supervision : s'ouvre sur une machine mesurée.
5. Événements : alertes répétées regroupées.
6. Home Assistant : ventilation des entités sans réponse (aucune modification).
7. Administration › Intégrations : deuxième Uptime Kuma (test de connexion en lecture).
Ne lancer aucune action Docker ou Proxmox pendant la recette.

## 6. Ce qui reste à faire chez vous / ce qui n'est pas qualifié en réel

- **Non qualifié en réel** : tout. Les tests utilisent des simulateurs et des données fictives. Les étiquettes `instance` réelles, la sortie réelle de l'API de gabarits de Home Assistant et le nom réel de l'entité du pont Zigbee2MQTT n'ont pas été observés.
- Confirmer l'association Prometheus des machines non résolues automatiquement (Administration › Prometheus).
- Accepter l'invité Proxmox du LXC 100 une fois proposé, le désigner comme hôte Docker (Infrastructure) ou renseigner `SQUALE_HOST_GUEST`.
- Configurer la seconde instance Uptime Kuma (adresse, clé API, point de vue « indépendant ») depuis Administration › Intégrations.
- Choisir le délai de reprise après arrêt volontaire (10 min par défaut) et le seuil d'obsolescence (72 h).
- Zigbee2MQTT : vérifier que l'intégration MQTT de Home Assistant expose le pont (`…zigbee2mqtt_bridge_connection_state`).
- Grafana : réutiliser vos tableaux existants reste à décider ; aucun n'a été modifié.
- **Performance avant/après : non mesurée.** Coût ajouté par construction : une lecture partagée de `/api/v1/targets` par 10 s et une lecture des invités Proxmox par 5 min ; à mesurer sur le banc de perf existant avant d'affirmer quoi que ce soit.
- **Limites connues** : la liaison sonde Kuma → ressource se fait par nom (exclusion appliquée seulement si le nom est unique) ; la détection « sonde qui surveille un Kuma » est suspectée d'après le nom ; la topologie ne propose pas encore de relation physique automatique (aucune n'est inventée) ni de rattachement automatique des conteneurs à l'invité LXC (désignation manuelle de l'hôte Docker).

## 7. Archive de captures et état de la qualification (commit 1751a6c)

- Archive : `Squale-B3-05e-captures-synthetiques.zip` (115 captures pleine résolution : bureau 1440, tablette 768, téléphone 390 ×2 ; clair et sombre ; scénarios normal, dégradé, connexions en erreur), avec `MANIFEST.json` (SHA-256 de chaque image) et rapport de contrôles. SHA-256 de l'archive : `3eefe7a69d767eb23f42af990794999e968a658129bf4ef1923da2d1627b3ad6`. **Données synthétiques uniquement.**
- Contrôles automatiques : 24 sur 24 réussis, aucun débordement horizontal, aucune étape manquante.
- Défauts trouvés par la recette puis corrigés : disponibilité « Indéterminée » invisible sans incident enregistré ; résumé d'inventaire en anglais ; champ de délai de reprise sans le style de l'application ; harnais (onglets, étiquette explicite incohérente).
- Les 11 échecs de tests locaux sous Windows sont **identiques sur le commit antérieur au lot** (e8a5127) : chemins ESM, verrous de fichiers, fuseau ; aucune régression.
- **Non fournis** : comparatifs avant/après (les écrans du lot n'existaient pas avant) ; mesure de performance ; topologie hiérarchique React Flow (le backend est prêt : invités proposés, hôte Docker désignable) ; tests Playwright e2e dédiés ; unités et fraîcheur au-delà des correctifs listés.
