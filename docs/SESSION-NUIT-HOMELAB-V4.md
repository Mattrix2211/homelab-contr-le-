# Session de nuit Homelab V4 — journal

Branche `develop/master-dashboard`. Base : `7494959` (code installé par l'utilisateur : `3467598`).
Aucune action sur l'infrastructure réelle (lecture seule via GET et l'interface). Légende : **Dév** = implémenté · **Local** = testé localement · **CI** = qualifié en CI (Linux) · **Visuel** = vérifié sur capture · **Déployé** / **Réel** = jamais, pour la V4.

## Tâches
| # | Sujet | Dév | Local | CI | Visuel | Réel |
|---|---|---|---|---|---|---|
| 1 | Panneau latéral du Cockpit (cause : `transform` de react-grid-layout) ; `ModalLayer` pour les 5 calques `.overlay` | oui | 9 tests e2e + suite complète 130 verts | oui | avant/après (3 scènes) | non |
| 2 | Durées de fonctionnement depuis `State.StartedAt` (inconnue si non mesurable, jamais `Created`) | oui | 4 tests | oui | — | non |
| 3 | Recréation / `-old` : prédécesseur déduit des faits moteur (étiquettes compose, image, ordre de création), jamais du suffixe seul ; « Ancienne instance, remplacée par X » | oui | 10 tests | oui | — | non |
| 4 | Cockpit : « non suivi » hors dénominateur ; `replacedBy` hors compteurs | oui | tally 7 | oui | — | non |
| 5 | Disques : total / utilisé / libre / système de fichiers / source ; montages techniques nommés par partition ; fusion uniquement si type+taille+libre identiques | oui | 25 | oui | — | non |
| 6 | Arrêts volontaires : machine, service, maintenance déjà déclarables ; ressource retirée = archivage. **Service périodique : non fait** (voir décisions) | partiel | — | — | — | non |
| 7 | Propositions : pourquoi / ressemble à / action / certitude, groupées par hôte, validation et archivage par lot avec récapitulatif | oui | 6 + e2e | oui | — | non |
| 8 | Frigate : présence par la même règle que la supervision ; LXC découvert avant son hôte : parent rempli après coup | oui | 3 | oui | — | non |
| 9 | Topologie : ≥ 5 ressources sans enfant sous un même parent = bloc en grille (2–4 colonnes) | oui | 1 + 17 e2e | en cours | non (voir « Reste ») | non |
| 10 | Disponibilité sur la période réellement observée (premier vu → dernier vu) ; horodatages SQLite lus en UTC | oui | 5 | oui | — | non |
| 11 | Supervision s'ouvre sur une machine qui remonte une mesure | oui | e2e | oui | — | non |
| 12 | Libellés : « 1 service dépendant touché / 4 services touchés », ancienneté « il y a 5 h 12 » au lieu de secondes | oui | 1 | en cours | — | non |
| 13 | Recette visuelle : scénario « panneau Cockpit » (géométrie réelle, 4 contextes) | oui | — | tag `[recette-b305e]` sur `745e21b` | voir livraison | non |

## Audit de l'installation réelle (lecture seule, 22/12 au soir)
- Cockpit : Prometheus « actif 255 j » et Frigate « 43 j » = date de **création** (bug 2). Services 9/15, six inconnus : Glances et Homarr (conteneur introuvable : retirés), Matterbridge, Mosquitto, Zigbee2MQTT (aucune source associée), TrueNAS (intégration non configurée).
- `/api/capacity` Raspberry Pi : `/etc/hosts` = `/dev/mmcblk0p7` (ext4), `/tmp` = `/dev/zram2` (ext4), tous deux 87,4 %. **Correction (V4.1)** : la saturation de `mmcblk0p7` est réelle, mais l'idée de « deux partitions distinctes » n'est pas établie : pente, R² et prévision sont strictement identiques sur 30 j (même mesure vue deux fois, probablement). Voir `docs/STOCKAGE-RASPBERRY-PI.md`.
- `/api/infra` : 48 nœuds ; LXC « Docker » et piles seulement **proposés**, services acceptés rattachés directement au M83 ; Frigate, Glances, Homarr « temporairement absents » (Frigate à tort : `frigate-old-old` est le Frigate actif).
- Uptime Kuma : une seule instance lisible (8 up / 1 down) ; la seconde n'est pas raccordée. Disponibilité 30 j : Glances 99,99 %, Homarr 99,99 % alors que connus depuis ~2 jours.
- Détail et classement A–F / P0–P3 : livraison `01_AUDIT_REEL.md`, `02_ANOMALIES_ET_CAUSES.md`.

## Décisions techniques
- Calque modal unique `components/ModalLayer.tsx` (portail + focus + inert + défilement verrouillé) plutôt qu'une bibliothèque : `InfoButton` utilise déjà `<dialog>` natif. Monté dans le `<dialog>` modal ouvert s'il y en a un (sinon la confirmation passait derrière).
- Une seule règle de correspondance conteneur ↔ ressource (`containerMatches`), partagée par supervision et découverte.
- Les recommandations d'inventaire sont **calculées, jamais appliquées**.
- Aucune migration nouvelle (dernière : 036).

## Reste (non fait, honnêtement)
- Topologie : pas de comparatif visuel de plusieurs dispositions, pas de recherche avec centrage ni de plein écran revus, pas de vue téléphone dédiée, pas de logos : seul le bloc en grille est livré.
- Second Uptime Kuma : procédure écrite (`RECETTE-REELLE.md`), rien de raccordé (lecture seule).
- Service périodique (arrêt récurrent déclaré) : demande un modèle de données (migration 037) : en attente de décision.
- Revue UX multi-résolutions complète (7 tailles) : non faite ; seuls les 3 contextes du panneau et les e2e existants.
- Autres calques (`NotificationCenter`, menus) : jugés non concernés par lecture du code, pas testés un par un.
- Performances : aucune mesure dédiée.

---
# V4.1 (mission de reprise, 23/12) — journal de progression
Contraintes : pilotage par téléphone, rien de physique ; opérations nécessitant une confirmation indisponible = consignées ici. Aucun déploiement réel, aucune modification de l'infrastructure.
Décisions validées : migration 037 (arrêts récurrents) autorisée ; M710q volontairement arrêté ; Glances/Homarr retirés ; Garmin MCP conservé ; `frigate-old-old` = Frigate actif. Les changements de configuration réelle se feront avec le PO plus tard.

| P | Sujet | État |
|---|---|---|
| 1 | Topologie : 3 dispositions, navigation « Naviguer » (défaut téléphone), recherche avec centrage, pleine largeur | développé, testé localement (8 e2e), vérifié visuellement (captures synthétiques) |
| 2 | Interactions de chaque page Homelab | testé localement (9 e2e) ; défaut réel corrigé : centre de notifications (Échap, clic extérieur) |
| 3 | Permissions / non-régression V4 | testé localement (7 tests). **Fuite réelle corrigée** : `replacedBy` révélait à un compte restreint le nom d'un conteneur successeur non autorisé |
| 4 | Stockage Raspberry Pi | documenté (`docs/STOCKAGE-RASPBERRY-PI.md`) : « deux vraies partitions » **non établi** ; saturation de `mmcblk0p7` réelle |
| 5 | Arrêts récurrents (migration 037) | développé, testé localement (14 tests, 3 fuseaux), interface dans le panneau ; non validé sur l'infrastructure réelle |
| 6 | Revue graphique 7 résolutions | faite (test `ux-review-v41`, 56 captures synthétiques) ; corrigés : pages tableau de bord et Supervision en pleine largeur, lignes de liste sur tablette, durées sans « 0 h » |
| 7 | Performance V3 vs V4.1 | mesurée (`docs/PERFORMANCE-V3-V41.md`) : mise en page topologie ×4 à ×15 ; cache des fuseaux ×10. Agent Docker/CPU/mémoire **non mesurés** |
| 8 | Réutilisation open source | aucune nouvelle dépendance ; dagre, React Flow, Recharts, simple-icons déjà utilisés |
| 9 | Qualification finale | test mise à jour depuis 3467598 + retour arrière avec 037 écrit (`tests/update-from-v3.test.ts`) ; **à qualifier en CI sur la révision finale** ; rollback réel non exécuté |
