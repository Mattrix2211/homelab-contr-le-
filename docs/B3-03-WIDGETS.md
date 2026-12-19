# B3-03 — Widgets : composants disponibles, limites, modèles, compatibilité B3-05

Document de référence du moteur de tableaux de bord après B3-03c (revue graphique) et B3-03d (Cockpit sur le moteur).
Les affirmations ci-dessous sont reliées à un test ou à une capture ; ce qui n'existe pas est écrit comme tel.

## 1. Ce que le moteur permet réellement (demande PO du 2026-12-19, §6)

| Capacité demandée | État | Où / preuve |
|---|---|---|
| Indicateurs numériques | **Disponible** | `Kpi`/`KpiGrid` : Finances (variante « Chiffres »), Homelab, Tâches, État global du Cockpit |
| Jauges | **Disponible** | `Gauge` : Machine (variante « Jauges »), Finances (« Jauge »), Ressources globales |
| Barres de progression | **Disponible** | `MetricBar`/`ProgressBar` : Machine, Finances (« Barres »), conteneurs les plus gourmands |
| Mini-graphiques | **Partiel** | `Sparkline` existe dans le design system ; seule la tuile « Machine » du Cockpit l'utilise (CPU 24 h) et **seulement si Prometheus répond**. Pas de widget « mini-graphique » configurable : il faut choisir une série, ce qui est le métier de B3-05 |
| Courbes historiques | **Non disponible comme widget** | `useMetricRange` (Prometheus) existe ; aucun widget ne permet de choisir une métrique et une durée. **B3-05** (ne pas inventer de métriques) |
| Listes interactives | **Disponible** | Tâches (cases à cocher), Alertes, Services critiques, Conteneurs Docker, Échéances ; ligne cliquable → tiroir pour les machines |
| Boutons de commande | **Disponible** | Actions rapides (`ActionButton`, niveaux de confirmation 1–3 du moteur d'actions ; aucune action de niveau 3 n'y est branchée) |
| Cartes illustrées | **Non disponible** | Aucun widget image/illustration. À prévoir avec le composant de pièces jointes (B3-08) ou un widget « note/image » dédié |
| Chronologies | **Disponible** | `Timeline` : Activité récente (Cockpit) |
| Affichages conditionnels | **Disponible (3 formes)** | politique « si vide » (afficher / réduire / masquer, par widget), interrupteurs « seulement les services/conteneurs en difficulté », carte « Premiers pas » qui disparaît d'elle-même. **Pas** de règle libre du type « afficher si CPU > 80 % » : ce serait inventer des seuils |
| Plusieurs instances du même widget, réglages différents | **Disponible** | test E2E « several instances … different settings » (2 machines, jauges/barres) ; recette « richesse » : 3 Machines différentes, 3 variantes de Finances |

## 2. Catalogue (état au point de contrôle B3-03d)

**Accueil (12)** : Alertes · Tâches · Calendrier · Finances · Échéances à venir · Machine · Services critiques · Actions rapides · Homelab · Foyer · Raccourcis · **Premiers pas**.

**Cockpit Homelab (7 propres + 3 partagés)** : État global · Machines · Conteneurs Docker · Services critiques · Ressources globales · Activité récente · Actions rapides (Cockpit) ; partagés avec l'Accueil : Alertes, Machine, Services critiques/Actions rapides (version Accueil).
Les widgets `cockpit-*` ne se placent que sur un tableau Cockpit (HTTP 400 sinon, test `dashboards-profiles`).

Chaque type porte : un schéma de réglages (zod côté serveur, champs déclaratifs côté interface), trois formats (compact, standard, détaillé), une politique « si vide » par défaut, le droit requis (module + niveau, et/ou périmètre technique).

### Droits requis (refus par défaut)
- **Alertes, Activité récente, Actions rapides** : périmètre technique complet. Les événements ne sont servis qu'aux comptes à périmètre complet (`routes/events.ts`) : proposer ce widget à un compte restreint ne pourrait que montrer une carte vide qui laisserait croire « aucune alerte ». *Changement de B3-03d : `alerts` passe de « au moins une ressource accordée » à « périmètre complet ».*
- **Machines, Conteneurs, Services, Ressources, État global, Machine, Homelab, Services critiques** : périmètre complet ou au moins une ressource accordée ; les données sont déjà filtrées par `filterSnapshot`.
- **Tâches/Calendrier** : module Organisation ; **Finances/Échéances** : module Finances (au moins un espace accessible, espace privé compris) ; **Foyer, Raccourcis, Premiers pas** : aucun droit particulier.

## 3. Pourquoi une carte peut être bloquée (et ce qu'elle dit)

| Situation | Indicateur serveur | Texte | Remarque |
|---|---|---|---|
| Module non accordé / plus de droit technique | `type_unavailable` | « Vous n'avez plus accès à ce widget. » | |
| Module désactivé pour tous les foyers du compte | `module_disabled` | « Le module de ce widget est désactivé. » | information déjà visible dans « Foyer » |
| Machine/service retiré **ou** jamais accordé | `resource_unavailable` | « Cette ressource n'est pas accessible (retirée ou non autorisée). » | **confusion volontaire** : distinguer les deux révélerait l'existence d'une ressource interdite |
| Machine injoignable pour un compte à périmètre complet | *pas bloqué* | « Machine indisponible pour le moment (retirée ou injoignable). » | une source qui tombe ne supprime jamais une configuration |
| Intégration non configurée | message du widget | ex. « Aucune machine remontée » | donnée absente ≠ 0, jamais inventée |
| Donnée momentanément indisponible | message du widget + « Réessayer » | ex. « Conteneurs indisponibles » | |

- Aucun nom, adresse ou identifiant n'est renvoyé pour une ressource bloquée (test `dashboards-profiles`).
- Une carte bloquée est **compacte** (3 lignes de grille) et porte un bouton **Retirer**, y compris hors mode édition (une seule sauvegarde, avec contrôle de version).
- À l'écriture, un élément **inchangé** peut rester même si le droit a disparu ; rien de **nouveau** ne peut être accordé par ce biais.

## 4. Disposition par défaut : seulement ce qui est utilisable
La migration paresseuse (`ensureMigrated`) reçoit désormais le compte : la disposition **jamais personnalisée** ne contient que des widgets que le compte peut utiliser, plus « Premiers pas » tant qu'il y a des étapes à faire. Exemples vérifiés (`tests/dashboards-profiles.test.ts`, recette `profils/`) :

| Profil | Accueil par défaut |
|---|---|
| Compte neuf, aucun module, aucun accès technique | Premiers pas · Foyer · Raccourcis |
| Carla (modules Finances en lecture + Organisation en écriture, **une** machine accordée) | Premiers pas · Tâches · Calendrier · Finances · Échéances · Homelab · Foyer · Raccourcis (ni Alertes ni Actions rapides) |
| Opérateur (périmètre technique complet, pas de module) | Alertes · Homelab · Foyer · Raccourcis (+ Premiers pas) |
| Administrateur | tous les widgets pertinents de l'Accueil |

Une disposition **personnalisée** (colonne historique non vide) garde chaque coordonnée telle quelle ; elle ne reçoit pas le widget « Premiers pas » (il aurait fallu décaler ses `y`) mais la même carte compacte au-dessus du tableau par défaut.
Limite assumée : un droit **accordé plus tard** n'ajoute pas automatiquement de widget (le catalogue le propose).

## 5. Hauteurs : comportement réel
- `h: "auto"` (valeur par défaut des nouvelles dispositions) : la carte prend la hauteur de son contenu mesurée en lignes de grille (40 px + 16 px d'écart), **sans minimum de format** (le minimum du format ne sert plus que de plancher au redimensionnement manuel et d'estimation avant la première mesure). Perte maximale : moins d'une ligne de grille.
- Cause de l'écart constaté : la migration écrivait des hauteurs numériques « par défaut » (5 à 8 lignes) alors que l'ancien Accueil n'en avait jamais enregistré, et le minimum du format (jusqu'à 5 lignes) s'appliquait même aux cartes automatiques. Mesure sur l'Accueil de l'administrateur de recette (1440 px, données synthétiques) : voir `densite.json` dans l'archive.
- Une hauteur **choisie** par l'utilisateur (redimensionnement ou ancienne disposition qui en stockait une) est conservée telle quelle. En édition : menu du widget « Hauteur selon le contenu » ; menu « Plus d'actions » : « Ajuster toutes les hauteurs au contenu ». Aucune coordonnée x/y n'est modifiée.
- Le calendrier garde une hauteur fixe (8 lignes) : son corps remplit sa boîte et ne peut pas être mesuré.

## 6. Modèles de tableaux (étude + implémentation minimale)
**Décision** : proposés, jamais imposés ; construits côté serveur à partir du catalogue existant et des droits du compte ; un modèle réduit à moins de deux widgets utilisables n'est pas proposé ; une machine est choisie parmi celles que le compte peut voir (jamais une carte « non configurée »).

| Modèle | État | Contenu |
|---|---|---|
| Ma journée | **Livré** | Tâches · Calendrier · Échéances · Alertes |
| Finances | **Livré** | Finances (détaillé) · Échéances (détaillé) |
| Homelab | **Livré** | Homelab · Alertes · Services critiques · 2 Machines · Actions rapides |
| Foyer | **Livré** | Foyer · Raccourcis · Tâches · Calendrier |
| Maison | **Reporté** | aucun widget « Maison & énergie » implémenté |
| Sport | **Reporté** | aucun widget Sport |
| Objectifs | **Reporté** | aucun widget Objectifs |
| Équipage | **Reporté** | aucun widget (et séparation stricte des données professionnelles) |

Les modèles « reportés » ne créent **aucun widget fictif** : ils seront ajoutés dans les lots qui livrent les widgets correspondants.
Création : `Personnaliser → Plus d'actions → Mes tableaux… → Nouveau tableau → Contenu : Modèle` ; API `GET /api/dashboards/templates`, `POST /api/dashboards {template}`.

## 7. Widgets futurs (rattachés à leur lot)
- **B3-05 (Homelab)** : courbe historique d'une métrique choisie (Prometheus), mini-graphique par machine/service, état « périmé » par ressource, topologie (carte), seuils configurables. Le champ `variant` du schéma serveur réserve déjà `sparkline`, `list`, `table`, `chart` ; aucun widget ne les expose encore.
- **B3-04 (Finances)** : widgets avancés (budgets, objectifs d'épargne, répartition).
- **B3-08 (pièces jointes)** : cartes illustrées / documents.
- Modules Maison, Sport, Objectifs, Équipage : un widget + un modèle chacun, dans leur lot.

## 8. Compatibilité B3-05 (préparée, non commencée)
- Un widget ne stocke **que des identifiants** (jamais un nom ou une adresse). Les identifiants de machines/services sont ceux du registre actuel ; la topologie en base (`infra_nodes`, identifiants stables conservés depuis l'ancien registre) les reprend : un tableau n'a pas à être migré quand B3-05 déplacera la source.
- Ajouter un type = une entrée de catalogue (serveur) + une entrée `META` + un composant chargé à la demande ; ajouter un **type de ressource** (par ex. `node`) = une valeur de plus dans `resources[].kind` et dans `visibleResources` (`access.ts`).
- Les widgets Cockpit lisent les mêmes hooks (`useHosts`, `useServices`, `useContainers`, `useEvents`) : quand B3-05 enrichira ces API (états « périmé », séries), les widgets suivent sans changement de schéma.
- Rien de B3-05 n'est développé : pas de nouvelle métrique, pas de seuil, pas de nouvel état.

## 8 bis. Disposition par défaut du Cockpit (1440 px)
État global (7) | Alertes (5) · Actions rapides (12, masquées si aucune action épinglée) · Machines (12) · Services critiques (6) | Ressources globales (6) · Conteneurs Docker (6, 5 lignes, problèmes d'abord) | Activité récente (6, 6 événements). Une carte prend toute la largeur quand sa voisine n'existe pas pour le compte (par ex. pas d'alertes pour un compte restreint). Une ancienne disposition personnalisée garde l'ordre et la visibilité de ses sections ; Activité passe en dernier.

## 9. Limites connues
- Pas de widget « série temporelle » ni « image » (voir §1).
- Une disposition personnalisée n'est pas « compactée » à la migration (ses coordonnées sont sacrées) ; la grille remonte visuellement les cartes mais les `y` stockés restent ceux de l'utilisateur.
- Les cartes d'une même rangée de hauteurs très différentes laissent un vide sous la plus courte (propriété d'une grille à cases : `react-grid-layout` ne remplit que par le haut).
- Le Cockpit migré garde les anciennes sections ; « Conteneurs Docker » y est ajouté **masqué** si l'utilisateur avait personnalisé l'ancien Cockpit (réaffichable depuis « Masqués ici »).
