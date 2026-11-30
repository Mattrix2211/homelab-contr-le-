# B3-02 — Système de design : analyse du Calendrier, composants, prototypes (point de contrôle graphique)

Référentiel unique du lot B3-02. **Statut : prototypes sur six pages, à valider par le PO avant généralisation.** Rien n'est généralisé au-delà des pages listées (§ 4).
Données de toutes les captures : **synthétiques** (graine de démonstration ; données Homelab injectées au niveau réseau du navigateur par `scripts/recette/fixtures-homelab.mjs`). Elles illustrent le rendu ; elles ne qualifient aucune infrastructure réelle.

## 1. Analyse de la page Calendrier (référence officielle)
| Axe | Constat sur la page de référence | Principe retenu |
|---|---|---|
| Typographie | titre de page sobre, titre de mois grand et calme, jours en chiffres légers, évènements en petit (11–12 px) | une échelle courte (11,5 / 13 / 14,5 / 17 / 26 / 28 px), chiffres tabulaires, police d'affichage réservée aux titres et chiffres clés |
| Espacement | carte unique, respiration large (≈ 24 px de marge interne), cellules aérées | cartes à rayon 16 px, marge interne 16–24 px, 12–16 px entre cartes (tokens `--space-*`, densité conservée) |
| Hiérarchie | une zone principale ; commandes en barre : bouton rond à gauche, **segments en pilule** au centre, boutons ronds à droite ; actions secondaires hors carte, discrètes | un titre + une action primaire par page ; actions secondaires en boutons ronds ou menu « ⋯ » |
| Densité | faible : on révèle par l'interaction (clic = détail) | pas de paragraphes sous les titres ; l'aide va dans `InfoButton` ; pas de formulaire permanent |
| Sélecteurs | segments en pilule, état actif = pastille plus sombre, sans couleur vive | composant `Segmented` (tablist ou radiogroup, flèches clavier) |
| Boutons | icônes rondes 32–36 px, contour fin, survol teinté ; un seul bouton plein (accent) | `IconButton`, `btn--primary` unique par zone |
| Couleurs | surfaces neutres, un accent (« aujourd'hui »), couleurs de sources en teintes douces | `--accent` unique ; états = teintes douces (`--tint-*`) ; **aucune couleur en dur** |
| Bordures | 1 px discrètes, grands rayons extérieurs, pas de grille lourde | `--color-border`, rayon `--radius-lg` ; séparateurs 1 px entre lignes |
| Interactions | survol léger, pas d'ombre marquée, focus visible | focus 2 px accent, survol `--color-hover`, mouvement réduit respecté |
| Mobile | commutateur de vue conservé, barre qui se replie | cibles ≥ 44 px, modales plein écran, feuille d'actions en bas, aucun défilement horizontal de page |
| Gestion de l'information | libellés tronqués avec points de suspension, détail au clic | « — » plutôt que 0 sans mesure ; raisons d'état toujours visibles |

**Le Calendrier n'est pas dégradé** : le composant `ProCalendar` (Calendar Card Pro) est intact ; seuls l'en-tête (sélecteur d'espace sur une ligne, « Calendriers connectés » et « Personnaliser » dans l'en-tête) et les réglages (modale à segments et interrupteurs au lieu d'une carte à listes déroulantes) changent.

## 2. Composants du système (`frontend/src/ds/`, `styles/ds.css`)
| Famille | Composants | Remplace |
|---|---|---|
| Structure | `PageHeader`, `Card`, `WidgetFrame` (tailles s/m/l, actions, états chargement/vide/erreur) | titres + cartes ad hoc |
| Contrôles | `Segmented` (onglets/choix, clavier), `Switch`, `Chips`, `IconButton`, `MenuButton` « ⋯ » (clavier, retour du focus, feuille en bas sur téléphone), `DateQuick` | listes déroulantes à peu de choix, cases à cocher isolées, rangées de boutons permanents |
| Formulaires | `FormDialog` (focus sur le premier champ, **anti double envoi**, plein écran sur téléphone, actions fixes), `Field` (libellé natif ou groupe nommé) | formulaires permanents en tête de page |
| Données | `Kpi`/`KpiGrid`, `Gauge` (anneau, « — » sans mesure), `ProgressBar`, `Sparkline`, `Timeline`, `ResourceCard` | blocs de chiffres, listes d'activité |
| États | `ds-empty`, `ds-note`, `ds-calm`, squelettes, erreurs visibles | textes de remplissage |

**Préparation du moteur de widgets (B3-03), sans le construire** : `WidgetFrame` fixe le contrat (taille, en-tête/actions, états, densité) ; la grille d'accueil existante (`react-grid-layout`, 12 colonnes, positions enregistrées) est conservée, avec des hauteurs par défaut recomposées (`lib/homeGrid.ts`) pour supprimer les vides. Restent pour B3-03 : formats supplémentaires, cartes conditionnelles, réglages par widget, plusieurs tableaux de bord, graphiques partagés Accueil/Cockpit.

## 3. Défauts corrigés grâce à la revue des prototypes
- **Accessibilité** : les libellés des champs de formulaire n'étaient pas associés aux champs (détecté par le test e2e) → `Field` rend un `<label>` natif ou un groupe nommé.
- **Contraste** : texte rouge sur teinte rouge insuffisant en sombre → variable `--crit-text` (axe : 0 écart `color-contrast` sur les pages migrées).
- **Débordement horizontal à 320 px** (Organisation) : sélecteur d'espace et badges de tâche → repli de ligne.
- **Mesure du débordement** : en émulation mobile, la largeur de la fenêtre grandit avec le contenu ; la mesure compare désormais au **gabarit de l'appareil** (la version précédente pouvait masquer un débordement).
- **Orphelins de recette** : `run-local.sh` lance chaque service dans sa propre session et la termine proprement (des serveurs résiduels faussaient des captures).

## 4. Périmètre des six prototypes (et ce qui n'est PAS généralisé)
| Page | Ce qui change | Fonctions conservées |
|---|---|---|
| Calendrier | en-tête, réglages en modale (segments, interrupteurs), calendriers connectés en modale | `ProCalendar` intact, préférences, comptes CalDAV |
| Finances (vue d'ensemble, comptes) | KPI, cartes, comptes sélectionnables, **transaction/virement en modale**, actions « ⋯ », export CSV en menu, **gestion des comptes + revue de suppression (A-20)** | création/édition/suppression de transaction, virement, doublons, clôture |
| Véhicules (et Animaux, Immobilier : même composant) | en-tête avec « Ajouter », cartes à chiffre principal + grille, échéance en pastille | toutes les fiches, relevés, archivés |
| Organisation | création de tâche/projet en **modale**, tâches avec « ⋯ », KPI | récurrence, priorité, projet, jalons, confirmation de suppression |
| Cockpit Homelab | synthèse, cartes machines à **jauges** + mini-graphe 24 h, services en cartes, activité en chronologie, conteneurs les plus gourmands | états, raisons visibles, « — » sans mesure (A-19), tiroir de détail |
| Accueil | widgets compacts (KPI, listes, calme), « premiers pas » en barre de progression | personnalisation (glisser/redimensionner, ajouter/retirer, mobile), préférences |

**Pas encore migré** (liste prioritaire de la généralisation, après validation) : Alimentation, Maison & énergie, Animaux/Immobilier (détail), Foyer, Administration, Paramètres, Automatisations, pages Homelab secondaires (Infrastructure, Services, Stockage, Réseau, Supervision, Événements). Formulaires permanents restants et listes déroulantes à peu de choix : à traiter dans cet ordre (Finances onglets Budget/Récurrents/Crédits/Règles, Animaux, Immobilier, Alimentation, Maison, Administration).

## 5. Qualification de ce point de contrôle (réellement exécutée)
- `npm run qualify` (lint, typecheck, build, vitest) ; e2e Playwright dont **design-system.spec.ts** (modale à la place du formulaire, focus, un seul envoi sur double clic, menu « ⋯ » au clavier, segments aux flèches, plein écran mobile).
- Balayage axe + débordement sur 192 contrôles (routes et onglets, clair/sombre, 320/390/1280 px) : **1 écart restant**, composant tiers `calendar-card-pro` (contraste du titre d'un évènement en thème clair) ; **le même écart existe à l'identique avant la refonte** (balayage rejoué sur `3ae104c`) — voir § 6.
- Captures avant/après : desktop 1440×900, mobile 390×844 @2x, sombre et clair, pages, modales, menus, états vides/erreur/chargement ; mesure de débordement par capture (0 px partout).

## 6. Limites et réserves
- Les données sont synthétiques ; le rendu Homelab avec mesures réelles reste à voir sur l'infrastructure du PO.
- Le contraste du titre d'évènement du Calendrier (thème clair, couleur de source par défaut) est un composant tiers, **antérieur à B3-02** (présent à l'identique sur `3ae104c`) : à traiter avec les couleurs de sources en B3-07 (ne pas dégrader la référence).
- Les jauges d'anneau ne montrent que des mesures instantanées ; le mini-graphe 24 h n'apparaît que si Prometheus répond (sinon rien n'est dessiné).
- Les e2e n'ont pas de capture de référence visuelle automatique pour ces pages : la comparaison est relue par l'humain (archive).

## 7. Questions pour le point de contrôle (ChatGPT / PO)
1. Les jauges en anneau pour CPU/RAM/température vous conviennent-elles, ou préférez-vous des barres (plus denses) pour Homelab ?
2. Valider le principe « une action primaire en en-tête + création en modale » pour tous les modules.
3. Valider « ⋯ » à la place des boutons de ligne (Supprimer, Modifier, Renommer…) y compris sur la gestion des comptes.
4. Densité par défaut de l'accueil (hauteurs des widgets) et ordre par défaut.
5. Contraste : accepter la teinte rouge plus claire en thème sombre.
