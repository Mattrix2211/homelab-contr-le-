# B3-03 — Moteur de tableaux de bord : architecture proposée (à valider avant implémentation)

**Statut (2026-12-19) : B3-03a, B3-03b, B3-03c et B3-03d implémentés** (migration 024, API `/api/dashboards`, moteur + registre de widgets, éditeur, plusieurs tableaux, aperçu téléphone, annuler/rétablir, résolution de conflit). **B3-03d** : le Cockpit Homelab est porté sur le même moteur (`pages/Cockpit.tsx` n'est plus qu'un `<DashboardPage target="homelab">`) ; sept widgets propres au Cockpit (`cockpit-*`), dispositions historiques conservées par migration paresseuse (colonne `cockpit_layout` jamais modifiée). Corrections B3-03c de la revue graphique : hauteurs automatiques réellement suivies sur le contenu, carte « Premiers pas » (widget `setup-checklist`), disposition par défaut limitée aux widgets utilisables, six motifs de blocage distingués, modèles de tableaux, barre d'édition mobile. Détail des composants, limites et widgets futurs : `docs/B3-03-WIDGETS.md`. **Arrêt obligatoire : revue du Cockpit par le PO avant tout démarrage de B3-05.** Aucun widget Sport / Objectifs / Documents / Équipage n'est implémenté : l'extension se fait par ajout d'une entrée au catalogue backend (`catalog.ts`), à `meta.ts` et au registre frontend, sans modifier le moteur ni le schéma (`schema:1`, types inconnus refusés à l'écriture, conservés en `blocked: type_unavailable` à la lecture).

*Texte d'origine (proposition) conservé ci-dessous.*
Le moteur est **commun à l'Accueil et au Cockpit Homelab**, sans YAML ni code, avec une expérience de personnalisation proche de Home Assistant.

## 1. Exigences retenues (cahier des charges + arbitrages du PO)
Cartes compactes, plusieurs formats (compact / standard / détaillé), icônes, graphiques, **jauges et barres au choix quand c'est pertinent**, commandes rapides, widgets configurables, plusieurs tableaux de bord, hauteur adaptative par défaut, redimensionnement manuel, dimensions minimales adaptées au contenu, **disposition mobile indépendante**, cartes vides masquables ou réduites, « Premiers pas » qui disparaît, préservation des dispositions déjà personnalisées, unités toujours affichées, aucune donnée inventée, autorisations strictes.

## 2. Vue d'ensemble
```
frontend/src/dashboard/
  registry.ts        catalogue des types de widgets (contrat § 3) ─ chargement paresseux (React.lazy)
  engine/            Grid (react-grid-layout, 12 colonnes, existant) · MobileList · AutoHeight · états (WidgetFrame, déjà prêt)
  editor/            mode édition : catalogue, panneau de réglages généré depuis le schéma, annuler/rétablir, aperçu mobile/bureau
  widgets/           un fichier par type (tasks, calendar, finance-summary, host-metrics, alerts, …)
  useDashboards.ts   hooks react-query (liste, lecture, enregistrement avec contrôle de version)
backend/src/engines/dashboards/
  catalog.ts         types connus + schéma zod des réglages + accès requis (module / périmètre technique)
  model.ts, migrate.ts, validate.ts
backend/src/routes/dashboards.ts   /api/dashboards (par utilisateur)
```
Le moteur **ne crée aucun nouveau canal de données** : chaque widget appelle les hooks/endpoints existants, déjà filtrés par utilisateur (`canAccessSpace`, `filterSnapshot`, topologie filtrée).

## 3. Registre de widgets (contrat d'un type)
```ts
interface WidgetType<S> {
  type: string;                       // identifiant stable, ex. "host-metrics"
  title: string; icon: string; category: "foyer" | "finances" | "homelab" | "organisation" | "outils";
  requires: { module?: ModuleId; level?: "read" | "write"; tech?: "full" | "granted-resource" };   // visibilité dans le catalogue ET au rendu
  formats: Partial<Record<"compact" | "standard" | "detail", { w: number; h: number | "auto"; minW: number; minH: number }>>;
  variants?: ("number" | "gauge" | "bars" | "sparkline" | "list" | "table" | "chart")[];   // choix du format d'affichage quand pertinent
  settings: ZodSchema<S>;             // réglages déclaratifs → formulaire généré (segments, interrupteurs, sélecteurs de ressources autorisées)
  emptyPolicy: "show" | "reduce" | "hide";            // carte vide : affichée, réduite à une ligne, ou masquée
  Component: React.LazyExoticComponent<(p: { settings: S; format: Format; size: Size }) => JSX.Element>;
  preview: () => S;                   // réglages de l'aperçu du catalogue (données SYNTHÉTIQUES, signalées)
}
```
**Types prévus pour le point de contrôle (8)** : Alertes (triées, compactes) · Tâches · Calendrier (enveloppe `ProCalendar`, intact) · Finances (solde/mois, jauge ou barre d'objectif) · Échéances · Machine (jauges **ou** barres : CPU %, RAM % + capacité si disponible, température °C, uptime) · Services critiques · Actions rapides. Les autres (Foyer, Raccourcis, Énergie, Alimentation, Véhicules…) s'ajoutent ensuite sans toucher au moteur.

## 4. Modèle de configuration (côté serveur, par utilisateur)
Nouvelle table (migration additive `024_dashboards.sql`) :
`dashboards(id, user_id, target ('home'|'homelab'), name, position, is_default, schema_version, version, config JSON, created_at, updated_at)`.
```jsonc
{
  "schema": 1,
  "items": [ { "id": "uuid", "type": "host-metrics", "format": "standard", "settings": { "hostId": "…", "variant": "bars" },
               "empty": "reduce" } ],
  "layouts": {
    "desktop": [ { "i": "uuid", "x": 0, "y": 0, "w": 4, "h": "auto", "hidden": false } ],
    "mobile":  [ { "i": "uuid", "order": 0, "format": "compact", "hidden": false } ]       // indépendante : ordre + format propre au téléphone
  }
}
```
- **Hauteur automatique** (`h: "auto"`) : le widget mesure son contenu (ResizeObserver) et la grille s'y adapte ; un redimensionnement manuel passe l'élément à une hauteur fixe ; `minW/minH` viennent du type et du format.
- **Mobile indépendant** : par défaut dérivé de l'ordre de lecture du bureau (comme aujourd'hui), puis modifiable sans toucher au bureau.
- **Plusieurs tableaux de bord** : onglets Accueil (créer, renommer, dupliquer, supprimer, défaut). Limites : 20 par utilisateur, 40 widgets par tableau.
- **Aucune donnée ni nom de ressource n'est stocké** dans la configuration : seulement des identifiants de ressource, résolus au rendu par les API filtrées.

## 5. Migration des dispositions existantes (aucune perte)
| Source actuelle | Cible | Règle |
|---|---|---|
| `user_preferences.home_layout` (`widgets` : id, visible, size, x, y, w, h ; `mobileOrder`) | tableau « Accueil » (`target = home`) | créé **paresseusement** à la première lecture, idempotent ; ids hérités `tasks→tasks`, `calendar→calendar`, `finance→finance-summary`, `upcoming→finance-upcoming`, `alerts→alerts`, `homelab→homelab-summary`, `household→household`, `shortcuts→shortcuts` ; positions, tailles, masquages et `mobileOrder` repris tels quels |
| `user_preferences.cockpit_layout` (sections `quickActions / machines / services / resources`, ordre + visibilité) | tableau « Cockpit » (`target = homelab`) | une section = un widget composite de même nom, ordre et visibilité repris |
| Réglages d'affichage du Cockpit (`display_settings` : services critiques, machines masquées, seuils) | réglages des widgets correspondants | les seuils restent dans `display_settings` (lus par les widgets) ; rien n'est supprimé |
- Les colonnes d'origine **ne sont ni supprimées ni modifiées** (retour arrière = ignorer la nouvelle table ; la sauvegarde `update.sh` couvre le reste).
- Test de migration : une disposition avant/après produit les mêmes positions (tests unitaires + cas « disposition personnalisée », « widget masqué », « ordre mobile propre »).

## 6. Contrôle des autorisations (refus par défaut)
1. **Catalogue** : un type n'est proposé que si l'utilisateur a l'accès requis (module ≥ niveau, périmètre technique). Un profil technique restreint ne voit que les widgets Homelab applicables à ses ressources accordées.
2. **Enregistrement** : le serveur valide le type, le schéma des réglages et, pour tout identifiant de ressource (machine, service, compte, espace…), **vérifie l'accès actuel** de l'utilisateur ; sinon 403 sans révéler l'existence de la ressource.
3. **Rendu** : chaque widget récupère ses données par les endpoints existants (déjà filtrés). Si l'accès a été retiré depuis, le widget affiche « Ressource non accessible » **sans nom, adresse ni métadonnée**, et propose de le retirer.
4. **Isolation** : un tableau de bord n'est lisible/modifiable que par son propriétaire (autre utilisateur = 404). Les futurs tableaux partagés d'un foyer n'embarquent que des widgets évalués **par spectateur** ; aucune donnée d'un espace privé n'y transite.
5. **Automatisations / actions rapides** : un widget de commande n'exécute rien lui-même ; il appelle les routes existantes (`runAction`, `canAccessSpace`) avec l'identité de l'utilisateur.
6. **Tests** : propriétaire/non-propriétaire, injection d'un identifiant de ressource non accordé, retrait d'accès après enregistrement, profil restreint, espaces privé/commun.

## 7. Éditeur (sans YAML ni code)
Mode « Personnaliser » : catalogue (recherche, catégories, aperçu en données synthétiques signalées) · glisser, redimensionner, ajouter, dupliquer, retirer · panneau de réglages généré depuis le schéma (segments, interrupteurs, sélecteurs limités aux ressources autorisées) · formats compact / standard / détaillé · choix jauge ou barres · aperçu bureau / mobile · annuler / rétablir · réinitialiser · enregistrement automatique avec **contrôle de version** (conflit entre deux appareils : proposition de recharger, jamais d'écrasement silencieux) · alternative clavier à chaque geste (monter/descendre, tailles) · annonces pour lecteurs d'écran · mouvement réduit respecté.

## 8. Lots et points de contrôle
| Lot | Contenu | Contrôle |
|---|---|---|
| B3-03a | migration 024, modèle, validation, API, migration paresseuse, tests (authz, migration) | revue ChatGPT du modèle et des tests |
| B3-03b | moteur (grille, liste mobile, hauteur auto, états), registre, 8 premiers widgets, Accueil porté sur le moteur | — |
| B3-03c | éditeur, plusieurs tableaux, aperçu mobile, annuler/rétablir | **point de contrôle PO : éditeur + premiers widgets représentatifs** (archive visuelle, parcours de personnalisation) |
| B3-03d | Cockpit porté sur le même moteur (widgets Homelab), préservation des dispositions | qualification complète (a11y, clavier, mobile 320/390, régressions) — **livré, point de contrôle PO avant B3-05** |
Le métier des lots suivants (vraies métriques Homelab, B3-05 ; widgets Finances avancés, B3-04) **n'est pas anticipé**.

## 9. Risques et réponses
| Risque | Réponse |
|---|---|
| Perte de dispositions existantes | migration paresseuse, colonnes conservées, tests avant/après |
| Fuite via un identifiant stocké | aucune donnée stockée, validation d'accès à l'enregistrement **et** au rendu |
| Performance (beaucoup de widgets) | chargement paresseux par type, interrogations seulement pour les widgets visibles, plafonds 40/20 |
| Complexité de l'éditeur sur mobile | éditeur mobile limité à ordre / format / retrait ; mise en page fine sur bureau |
| Conflits multi-appareils | version optimiste, jamais d'écrasement silencieux |

## 10. Décisions demandées au PO
1. Valider le modèle (table `dashboards`, deux dispositions bureau/mobile, hauteur automatique par défaut).
2. Valider la migration paresseuse sans suppression des colonnes d'origine.
3. Valider les 8 widgets du point de contrôle.
4. Tableaux **personnels** d'abord ; tableaux partagés d'un foyer = lot ultérieur (évalués par spectateur).
5. Plafonds (20 tableaux, 40 widgets) acceptables ?
