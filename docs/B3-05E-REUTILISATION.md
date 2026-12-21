# B3-05e — Réutilisation de l'open source pour le Homelab (étude et décisions)

Doctrine : rechercher, comparer, réutiliser. Contraintes : 8 Go de RAM physique, **aucun nouveau service permanent**, coût 0 €, expérience unifiée dans Squale (les outils existants restent accessibles en « interface native »).
Statut des informations : les **licences et versions des bibliothèques adoptées** ont été lues sur le registre npm le 2026-12-20 ; celles des **services** sont issues de la connaissance de leurs dépôts (à reconfirmer avant toute adoption : aucune n'est adoptée ici).

## 1. Décisions (composants effectivement réutilisés)
| Besoin | Réutilisé | Licence | Pourquoi / ce qu'on évite de développer |
|---|---|---|---|
| Moteur de graphe interactif | **@xyflow/react 13** (React Flow) | MIT | glisser-déposer, zoom, minimap, plein écran, sélection, accessibilité clavier : évite de prolonger notre moteur SVG |
| Placement automatique | **@dagrejs/dagre 3** | MIT | layout hiérarchique en couches ; ELK écarté (EPL-2.0/GPL-3, 8 Mo) |
| Logos de technologies | **simple-icons 16** (icônes importées une à une, sous-ensemble tree-shaké) | CC0-1.0 | ~3 000 logos de marques, aucun fichier à maintenir ; marques déposées : usage d'identification |
| Icônes d'équipements | **@mdi/js** (déjà présent) | Apache-2.0 | routeur, commutateur, serveur, stockage, caméra… |
| Courbes (vue Supervision) | **Recharts 2** (MIT, déjà livré pour Finance, Assets et Énergie) — v3 : `MetricChart` n'est plus un moteur SVG maison mais une couche mince (unités, min/moy./max, fraîcheur, trous conservés) au-dessus de Recharts | MIT | un seul moteur de courbes pour l'application ; ~150 lignes de dessin SVG supprimées ; coût navigateur nul (bibliothèque déjà dans le lot partagé). `SeriesChart` (fiches ressource) conservé : compact, lecture clavier, testé — voir DECISIONS-EN-ATTENTE |
| Mesures machines / conteneurs | **Prometheus + node_exporter + cAdvisor** (déjà chez le PO) | Apache-2.0 | aucune collecte nouvelle |
| Prévision de saturation | **`predict_linear` de PromQL** | — | calcul fait par Prometheus, pas dans Squale |
| Sondes d'indisponibilité | **Uptime Kuma** (2 instances du PO, API `/metrics`) | MIT | historique, durée des incidents, disponibilité mensuelle viennent de Kuma |
| Regroupement / inhibition / silences | **concepts d'Alertmanager** (group_by, inhibit_rules, silences) | Apache-2.0 | repris comme modèle (corrélation par dépendance, maintenance = silence), sans déployer Alertmanager |
| Certificats | **Nginx Proxy Manager API** (déjà intégrée) + métrique `probe_ssl_earliest_cert_expiry` si un blackbox_exporter existe | MIT / Apache-2.0 | aucun service ajouté |
| Sauvegardes | **API Proxmox (vzdump, déjà lue)** | AGPL (côté Proxmox, non redistribué) | aucun agent ajouté |
| Mises à jour d'images | **vérification de digest existante** (`engines/updates.ts`) | — | inchangé |
| Découverte réseau | **clients d'AdGuard Home** (API déjà intégrée) comme source de propositions | GPL-3 (service, non embarqué) | aucun scanner |
| Interfaces natives | liens existants (`env.links`) | — | Proxmox, Portainer, Grafana, Uptime Kuma, NPM, AdGuard |

## 2. Projets étudiés et non adoptés
| Domaine | Projet | Licence (à reconfirmer) | Raison du non-usage |
|---|---|---|---|
| Supervision machines | Netdata | GPL-3 (agent) | second agent permanent, ~200 Mo ; double emploi avec node_exporter |
| | Beszel | MIT | hub + agents supplémentaires ; Prometheus déjà là |
| | Glances | LGPL-3 | processus Python de plus ; intéressant en secours (API REST) |
| | Grafana | AGPL-3 | lien natif conservé, non intégré (licence + poids) |
| Docker | Portainer / Dockge | zlib / MIT | administration complète = surface d'attaque ; Squale expose un jeu fermé d'opérations via son agent |
| | Dozzle | MIT | journaux : couvert par l'agent (lecture masquée) |
| | diun / What's Up Docker / Watchtower | MIT / MIT / Apache-2.0 | doublon du contrôle de digest ; Watchtower met à jour automatiquement (interdit ici) |
| Topologie | Cytoscape.js | MIT | très complet, moins naturel en React ; réserve si > 2 000 nœuds |
| | vis-network | Apache-2.0 / MIT | 83 Mo de paquet, rendu canvas non accessible |
| | D3 (brut) | ISC | trop bas niveau |
| | NetBox | Apache-2.0 | CMDB : service lourd (PostgreSQL + Redis) |
| Incidents | Grafana OnCall / Keep | AGPL / MIT | services lourds ; modèle d'incident repris, pas le produit |
| | Gatus | Apache-2.0 | doublon d'Uptime Kuma |
| | Healthchecks.io | BSD-3 | principe « dead man's switch » obtenu avec un moniteur *push* d'Uptime Kuma |
| Notifications | Apprise, ntfy | BSD-2, Apache-2.0/GPL | canaux Squale existants (dont Home Assistant) ; un service de plus sans besoin |
| Découverte réseau | nmap, arp-scan, NetAlertX | NPSL / GPL-2 / GPL-3 | scanner actif sur le réseau du PO : interdit sans accord, service de plus |
| Stockage / SMART | Scrutiny | MIT | utile si déjà déployé (métriques Prometheus) ; non requis |
| Sauvegardes | Backrest / Kopia / Borgmatic | GPL / Apache-2.0 / GPL | non présents chez le PO ; lecture Proxmox suffisante |
| Home Assistant / HACS | intégrations cœur AdGuard, Uptime Kuma, Glances, System Monitor ; HACS « Proxmox VE », « Portainer » | — | HA est une machine séparée : un saut de plus et une dépendance ; Squale lit les sources directement. HA reste canal de notification |

## 3. Développements spécifiques évités
Moteur de glisser-déposer et de zoom du graphe ; algorithme de placement ; collection de logos ; moteur de séries temporelles (Prometheus) ; calcul de prévision linéaire (PromQL) ; historique de disponibilité et durée d'incident (Uptime Kuma) ; scanner réseau ; agent de supervision supplémentaire.

## 4. Développements spécifiques conservés (et pourquoi)
- Modèle d'incident et corrélation par dépendance : propre à la topologie de Squale (aucun outil ne connaît nos relations d'hébergement).
- Filtrage par permission de toute donnée, y compris textes d'alertes : exigence propre à Squale.
- Protections contre l'arrêt de Squale lui-même : propres à notre architecture.

## 5. Mémoire et CPU
Aucun conteneur ajouté. Le surcoût est côté navigateur (React Flow ≈ 150 Ko compressés, dagre ≈ 30 Ko, icônes ≈ 1 Ko l'unité). Les nouvelles lectures serveur passent par des caches partagés avec déduplication.

## 6. Audit des développements maison (v3)
| Développement | Verdict | Raison |
|---|---|---|
| `MetricChart` (Supervision) | **remplacé par Recharts** | deuxième moteur de courbes sans bénéfice ; gain démontré : cohérence visuelle et moins de code |
| `SeriesChart` (fiches, widgets) | conservé | fonctionne, 60 lignes, lecture clavier testée ; remplacement = risque de régression sans gain mesuré |
| Mise en page de la topologie | conservé (dagre) | ELK mesuré inutile : 1 690 ressources en 291 ms |
| Icônes de technologies | simple-icons + MDI (déjà réutilisés) | rien à changer |
| Classement de la couche de stockage | développé | aucun projet ne connaît notre modèle hôte → disque → volume → système de fichiers |
| Prévision de saturation | `predict_linear` PromQL + règles maison (rotation, historique minimal) | le calcul est délégué ; la prudence (fourchette, confiance) est propre à Squale |
| Fusion de doublons avec annulation | développé | spécifique au modèle de ressources de Squale |
| Alertes Prometheus natives | non intégré | aucune règle sur l'installation décrite |
