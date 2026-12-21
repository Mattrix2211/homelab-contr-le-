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

## 8. Lot « v2 » (revue du PO) : corrections et état

### 8.1 Causes des incohérences relevées dans les captures
| Constat | Cause | Correction |
|---|---|---|
| 5 machines, mêmes disques (78,8 %, +6,3 pt, 20–27 j, /mnt/data 41,2 %) | **Simulateur** : une seule série disque renvoyée quelle que soit l'instance (un vrai Prometheus filtre) | Simulateur filtré par instance ; profils distincts par machine |
| NAS arrêté « en ligne » en Capacité, alerte de saturation | **Moteur** : prévision et alertes aussi pour une machine arrêtée ou sans mesure récente ; badge « En ligne » = niveau du disque, pas état de la machine | Mesure ancienne = « historique » datée, sans prévision ni alerte ; alertes résolues ; badge « Normal / Avertissement / Critique / Historique » |
| PC de jeu « en ligne » sans cible | Son état vient d'une autre source ; aucune mesure de capacité n'existe | Rubrique « Sans mesure de capacité » avec la raison ; jamais d'adresse devinée |
| Prévisions pour un disque à rétention (Frigate) | Régression linéaire sur une dent de scie | ≥ 3 libérations d'espace : « rotation », pas de date ; suppression massive ou changement de taille : l'historique repart après |
| HA : « aucune donnée » et « 64 entités sans réponse » | Liste de services **codée en dur** (ids home-assistant, mosquitto…) indépendante de l'API ; ancienne carte comptant inconnues et orphelines comme « indisponibles » | Diagnostic en lecture seule (config, API, jeton, entités, regroupements, pont Zigbee) ; compteur unique ; redémarrage sous « Actions avancées » |
| Fusion `24d04b3ddbec_grafana` | Fusion sans aperçu | Aperçu des 9 conséquences, refus si identité différente / hôte différent / projet différent, risques à acquitter, droits jamais copiés, protections reportées, journal et annulation (migration 036) |

Aucune requête de capacité ne cible une série globale : toutes portent `instance="…"` (test `capacity-b305e`). Aucune requête n'est faite sur une adresse devinée pour une machine sans cible.

### 8.2 Topologie
React Flow et dagre sont conservés. **ELK.js étudié, non adopté** : dagre dispose 1 690 ressources en 291 ms toutes branches ouvertes et 19 ms avec les replis initiaux (mesure § 8.3), ELK ajouterait une dépendance lourde sans gain mesuré. Ajouts : couches (hébergement, dépendances, réseau, sources de supervision), relation non confirmée en tirets clairs, pastilles de sources réelles (Prometheus, Proxmox, agent Docker), réinitialisation de la disposition mémorisée. Déjà présents : repli, recherche avec centrage, plein écran, filtres état et technologie, propagation des incidents, vue hiérarchique mobile, positions mémorisées. **Non fait** : relations « proposées » calculées automatiquement (aucune n'est inventée) ; sonde Uptime Kuma comme source affichée sur la carte.

### 8.3 Performance, avant (`e8a5127`) / après, même machine, même test (`tests/perf-b305e.test.ts`, `PERF=1`)
| Ressources | GET /api/infra médiane avant → après | Charge utile | Chaleur mémoire |
|---|---|---|---|
| 15 | 4,8 → 4,9 ms | 9,6 → 10,7 Ko | n.s. |
| 150 | 5,0 → 5,7 ms | 100 → 112 Ko | n.s. |
| 600 | 13,6 → 14,4 ms | 461 → 514 Ko | n.s. |

Lecture : +11 % de charge utile (champ `sources`), latence +4 à +14 % sur ce banc. Appels sortants : **1 lecture de `/api/v1/targets` pour 12 requêtes** (cache partagé 10 s ; 0 avant car la fonction n'existait pas). Disposition de la topologie (dagre, `tests/perf-layout-b305e.test.ts`) : 19 ressources 6 ms, 171 : 25 ms, 677 : 91 ms, 1 690 : 291 ms (2 à 19 ms avec les replis initiaux).
**Non mesuré** : chargement navigateur (Cockpit, fiche, graphiques), mémoire du navigateur, CPU/mémoire du backend en charge, comportement avec intégrations indisponibles chiffré. Les chiffres ci-dessus viennent de supertest sur Windows, pas du LXC de 6 Go.

### 8.4 Tests
- Vitest ajoutés : `capacity-b305e`, `merge-b305e`, `permissions-b305e`, extension `ha-entities` (diagnostic).
- Playwright dédiés (`tests/e2e/homelab-b305e.spec.ts`, API simulée) : capacité (rotation, historique daté, sans cible), diagnostic HA avant redémarrage, inventaire en français, aperçu de fusion, délai de reprise en fenêtre, compte restreint. **Pas encore couverts** : associations Prometheus ambiguës, topologie, deux instances Kuma en interface, profil opérateur complet.
- Échecs Windows préexistants (11, identiques sur `e8a5127`) : documentés § 2, non liés.

## 9. Audit des fonctionnalités B3-05 / B3-05e (état honnête)
Légende : **C** complète (code + interface + tests automatisés) · **P** partielle · **B** backend seul · **I** interface seule · **S** simulée seulement · **N** non implémentée. Aucune n'est « qualifiée sur infrastructure réelle ».

| Fonctionnalité | État | Remarque |
|---|---|---|
| Protections multi-signaux, refus si ambigu | C | cas de renommage et recréation testés ; changement d'hôte, perte temporaire d'intégration : non testés spécifiquement |
| Associations Prometheus (auto, proposition, ambiguïté, modale) | C | e2e dédié manquant pour l'ambiguïté |
| Historiques CPU/RAM/disque/réseau par instance résolue | P | E/S disque et axes/valeurs au survol non revus ; sélection de ressources comparées non faite |
| Prévision de saturation | P | rotation, suppression, changement de capacité, historique, arrêt volontaire : faits ; volume logique vs physique : non |
| Cycle de vie, nettoyage, fusion, annulation | C | |
| Invités Proxmox proposés automatiquement | C | rattachement automatique conteneur → LXC : non (désignation manuelle) |
| Arrêt volontaire, disponibilité indéterminée, règle de reprise | C | |
| Deux instances Uptime Kuma, point de vue, groupement d'alertes | P | affichage de la source de chaque mesure partiel ; doublon Discord évité par construction, non vérifié en réel |
| Santé des entités HA, diagnostic, Zigbee via MQTT | P | historique HA non exploité ; format réel de l'API de gabarits jamais observé |
| Topologie par couches | P | voir § 8.2 |
| Unités, fraîcheur, états vides (lot 8) | P | corrections ciblées seulement |
| Archive de captures v2 | P | 5 résolutions et toutes les pages en après ; comparatifs avant/après non produits |
| Mesures de performance | P | § 8.3 |

## 10. Passe v3 (nuit du 21 au 22 décembre 2026) — synthétique uniquement
**Aucune validation sur l'infrastructure réelle.** Statuts : implémenté · testé localement · qualifié en CI · vérifié visuellement (captures) — la CI est indiquée dans `docs/SESSION-NUIT-HOMELAB.md`.

### Anomalies de l'archive v2 : cause et correction
| Écart observé | Cause exacte | Nature | Correction |
|---|---|---|---|
| Docker LXC 100 : alerte de saturation (Cockpit, événements) mais « Normal » dans Capacité | le niveau du badge ignorait la prévision que l'alerte utilisait | **application** (incohérence) | le niveau tient compte d'une prévision proche et fiable ; texte d'alerte « saturation estimée dans 20 à 26 jours » |
| PC de jeu « sans cible » (Prometheus) / « à confirmer » (Supervision) | `targetState` fusionnait « aucune cible » et « proposée / ambiguë » ; cache de capacité plus long que les associations | **application** | `resolutionStatusOf()` distingue les deux ; le cache est invalidé à chaque changement d'association ; **la Capacité charge d'abord les cibles** (bug trouvé en CI : résultat faux si la page était ouverte avant toute autre) |
| NAS : dernière remontée 20 déc. (Stockage) / dernière mesure disque 6 nov. (Supervision) | deux sources différentes (contact vs mesure) **et** simulateur incohérent (arrêt il y a 45 j côté Prometheus, 1 j côté Cockpit) | **simulateur** pour l'écart de dates ; **réel** pour la distinction contact / mesure | simulateur aligné (26 h) ; contrôle de recette : dernière mesure < 36 h ; la distinction est documentée dans la procédure de recette |
| LXC « docker » proposé alors que Docker LXC 100 existe | la découverte ne rapprochait pas un invité Proxmox d'un nœud portant le même `vmid` | **application** | rapprochement par `vmid` (`reconcileDiscovery`), test dédié |

### Autres changements
- Topologie du quotidien : propositions, anciennes et archivées masquées par défaut (boutons avec compteurs), cartes 252×70, piles Compose repliées, couches de relations, ouverture sur le haut de la carte.
- Graphiques : `MetricChart` bâti sur **Recharts** (déjà livré) ; réseau, disques, stockage, comparaison jusqu'à 4 machines ; téléphone : onglets Historique / Capacité / Sondes.
- Stockage : couche physique / volume logique / système de fichiers, sans double comptage (`storageLayers.ts`).
- Aide ⓘ pour toutes les procédures `.env`.
- Correction : la page Supervision plantait sur un Kuma à deux instances (forme de réponse mal supposée) ; garde sur une réponse Capacité inutilisable.

### Mesures (même machine, builds de production, API simulée, médianes de 2 passes)
Voir `performance/perf-browser-table.md` : chargement prêt Cockpit 223→214 / 175→173 / 181→186 ms (15 / 150 / 600 ressources) ; Infrastructure 195→193 / 211→202 / 249→277 ms ; mémoire JS 5,6–13,5 Mo, inchangée ; nœuds DOM de l'Infrastructure à 15 ressources 867→515 (replis). Backend : `/api/infra` 4,9 / 5,7 / 14,4 ms (15 / 150 / 600), RSS 109–132 Mo, 600 ressources avec toutes les intégrations en 502 : réponse 200 en ~47 ms. Limites : machine de développement, pas le LXC de 6 Go ; mesures séquentielles volontairement légères.

### Tests ajoutés
Playwright : associations Prometheus (ambiguïté, saisie manuelle, illisible), deux Kuma, profil opérateur, couches de topologie, carte du quotidien, taille des cartes, comparaison de graphiques, onglets téléphone. Vitest : jours de prévision, invité Proxmox, couches de stockage, protections (changement d'hôte, recréation, perte d'inventaire), lignes de graphique, performances.
