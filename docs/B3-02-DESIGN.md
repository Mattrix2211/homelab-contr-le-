# B3-02 — Système de design : analyse du Calendrier, composants, prototypes (point de contrôle graphique)

Référentiel unique du lot B3-02. **Statut : prototypes validés par le PO (revue ChatGPT de l'archive `c3177f3`), ajustements pris en compte, design system généralisé (§ 4) ; qualification et archive de clôture (§ 5, § 8).**
Données de toutes les captures : **synthétiques** (graine de démonstration ; données Homelab injectées au niveau réseau du navigateur par `scripts/recette/fixtures-homelab.mjs`). Elles illustrent le rendu ; elles ne qualifient aucune infrastructure réelle.

## 0. Décisions du PO intégrées (revue du point de contrôle graphique)
| Décision | Mise en œuvre |
|---|---|
| **Sélecteur d'espace unique** : plus de liste déroulante ni de badge redondant | `ds/SpaceSwitch` : bouton segmenté **Personnel / Commun** (ordre fixe, icônes), hook `useSpacePick`, **mémorisé par utilisateur et par module** (`/api/preferences/space-choice`, migration 023) ; plus de deux espaces de même nature → sélecteur compact explicite ; position « **Global** » de Finances anticipée dans le type (`SpaceChoiceValue`), **non rendue** tant que la vue consolidée n'existe pas. Préférence d'interface uniquement : `canAccessSpace` inchangé (testé : autre utilisateur non affecté, accès à un espace privé étranger toujours refusé) |
| Jauges **et** barres | jauges (indicateurs principaux, synthèse) et `MetricBar` (cartes compactes à plusieurs métriques) ; **unités toujours affichées** (CPU %, RAM %, température **°C — jamais en pourcentage**, uptime) ; RAM : capacité non affichée tant que l'API ne la fournit pas (rien d'inventé) ; aucun seuil de température inventé |
| Modales | création/modification en modale ; actions instantanées (terminer une tâche, interrupteur, filtre) restent dans la page ; mobile : plein écran, **barre d'action suivant le clavier** (visual viewport), zones de sécurité iOS, ordre Annuler → Valider identique partout |
| Menus « ⋯ » | actions secondaires ; actions destructives en rouge **avec confirmation** (`ConfirmModal`) ; clavier, tactile, lecteurs d'écran |
| Hauteur adaptative | cartes sans grands vides ; **Accueil** : hauteurs par défaut recomposées, dispositions déjà personnalisées conservées ; formats compact / standard / détaillé, hauteur automatique, redimensionnement, mobile indépendant → B3-03 |
| Couleurs | vert favorable, orange avertissement, rouge incident/destructif, gris neutre/indisponible, accent = navigation/sélection ; rouge plus clair en sombre ; **la couleur n'est jamais seule** (libellés, icônes, pastilles de texte) |
| Cockpit plus dense | synthèse compacte ; alertes **critiques avant avertissements**, une ligne par alerte (5 + repli) ; noms lisibles à la place des identifiants techniques ; « Actions rapides » **masquée quand vide** ; dernière mesure et unités sur les cartes machines |
| Calendrier | référence conservée ; réglages en modale ; contraste des bandeaux passés corrigé **dans l'adaptation d'ombre existante** (voir § 6) |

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

## 4. Périmètre : prototypes et généralisation
| Page | Ce qui change | Fonctions conservées |
|---|---|---|
| Calendrier | en-tête, réglages en modale (segments, interrupteurs), calendriers connectés en modale | `ProCalendar` intact, préférences, comptes CalDAV |
| Finances : vue d'ensemble, comptes, budget, récurrents, objectifs/crédits, règles | KPI, cartes ; **transaction, virement, récurrent, objectif, crédit, règle, catégorie en modale** ; actions « ⋯ » ; **gestion des comptes + revue de suppression (A-20)** | CRUD complet, doublons, clôture, export CSV, idempotence |
| Véhicules, Animaux, Immobilier | en-tête avec « Ajouter » (modale), cartes à chiffre principal + grille | fiches, relevés, archivés |
| Organisation | création de tâche/projet en modale, « ⋯ », KPI compacts (3 sur une ligne sur mobile) | récurrence, priorité, projet, jalons, confirmations |
| Cockpit Homelab | synthèse, cartes machines à **barres** + mini-graphe, services, chronologie, jauges de synthèse | états, raisons, « — » sans mesure, tiroir de détail |
| Accueil | widgets compacts, « premiers pas » en barre de progression | personnalisation (glisser/redimensionner, mobile), préférences |
| Foyer | modules par interrupteurs, accès par segments Aucun / Lecture / Écriture, membres en modale, « ⋯ », confirmations | permissions, copropriété, transfert, renommage, suppression |
| Administration | règles d'automatisation, canaux, actions rapides, utilisateurs : **modales étiquetées** + interrupteurs + confirmation ; intégrations : configuration en modale | secrets en écriture seule, tests, diagnostic |
| Stockage, Alimentation (courses, stock), en-têtes de toutes les pages | sauvegardes en modale, réception des courses en **modale native** (fin de l'ancienne surcouche), filtres segmentés, onglets segmentés | idempotence des réceptions, filtres |
| Toutes les autres pages | **couche commune** (`ds.css`) : titres, cartes, segments, boutons, champs, lignes | inchangées |

**Exceptions assumées (à valider)** : ajout rapide mono-champ de la liste de courses (reste en ligne : action instantanée) ; formulaires de scanner, batch cooking, planning et énergie (configuration/saisie propres au module, à reprendre avec les lots B3-06 / B3-07 pour ne pas anticiper leurs évolutions métier).

## 5. Qualification de la clôture (réellement exécutée)
- `npm run qualify` (lint, typecheck, build, vitest : 308 tests dont préférence d'espace) ; e2e Playwright **34 tests** dont `design-system.spec.ts` : modale au lieu du formulaire, focus, **un seul envoi sur double clic**, menu « ⋯ » au clavier, segments aux flèches, plein écran mobile, **sélecteur d'espace** (segments, pas de liste ni badge, mémorisation par module, 320 px), **modale avec clavier mobile émulé**.
- Balayage axe + débordement sur **192 combinaisons** (routes et onglets, clair/sombre, 320/390/1280 px) : **0 écart** sur la révision archivée (le seul écart restant avant cette passe, le contraste des bandeaux passés du Calendrier, est corrigé — § 6).
- Archive de clôture : toutes les pages de la matrice de recette (profils, onglets, modales, états) + parcours avant/après, desktop 1440×900 et mobile 390×844 @2x, sombre et clair ; débordement mesuré **par rapport au gabarit de l'appareil**.

## 6. Limites et réserves
- Les données sont synthétiques ; le rendu Homelab avec mesures réelles reste à voir sur l'infrastructure du PO.
- **Contraste du Calendrier (écart préexistant, présent à l'identique sur `3ae104c`) : corrigé.** Cause : le composant tiers atténue les bandeaux d'évènements passés à 60 % (≈ 3:1 sur la teinte en thème clair). L'adaptation d'ombre déjà en place (`CalendarCardPro.tsx`, sans fork du composant) les ramène à 82 % (≥ 4,5:1) ; `ProCalendar` et son fonctionnement ne sont pas modifiés. À rouvrir si le composant est mis à jour.
- Les jauges d'anneau ne montrent que des mesures instantanées ; le mini-graphe 24 h n'apparaît que si Prometheus répond (sinon rien n'est dessiné).
- Les e2e n'ont pas de capture de référence visuelle automatique pour ces pages : la comparaison est relue par l'humain (archive).

## 7. Questions du point de contrôle précédent (arbitrées)
1. Les jauges en anneau pour CPU/RAM/température vous conviennent-elles, ou préférez-vous des barres (plus denses) pour Homelab ?
2. Valider le principe « une action primaire en en-tête + création en modale » pour tous les modules.
3. Valider « ⋯ » à la place des boutons de ligne (Supprimer, Modifier, Renommer…) y compris sur la gestion des comptes.
4. Densité par défaut de l'accueil (hauteurs des widgets) et ordre par défaut.
5. Contraste : accepter la teinte rouge plus claire en thème sombre.

## 8. Clavier mobile : ce que l'émulation prouve… et ne prouve pas
**Vérifié (e2e + capture « clavier-mobile »)** : quand la fenêtre visible se réduit (≈ 430 px de haut sur 390 px de large, Chromium), la modale suit la zone visible (`--vvh` / `--vvt` posées par `Modal.tsx` d'après `visualViewport`), la barre Annuler / Valider reste dans la zone visible, le champ ciblé est visible et aucun défilement horizontal n'apparaît.
**Non vérifié — à contrôler sur un vrai iPhone** :
- le comportement du clavier **iOS Safari** (le visual viewport se décale et ne redimensionne pas toujours le layout viewport, barre d'outils du clavier « Précédent / Suivant », zoom automatique des champs < 16 px) ;
- les **zones de sécurité** réelles (encoche, indicateur d'accueil) : les marges `env(safe-area-inset-*)` sont en place mais l'émulation renvoie 0 ;
- le clavier **Android** (Chrome redimensionne parfois le layout viewport), les claviers tiers et le mode paysage ;
- l'inertie/rebond de défilement iOS dans la modale (`overscroll-behavior: contain` posé).
Procédure de contrôle manuel recommandée : ouvrir « Nouvelle tâche » (Organisation), toucher « Titre », vérifier que Annuler / Ajouter restent visibles au-dessus du clavier, saisir, valider ; répéter dans « Nouvelle transaction » (Finances › Comptes) et « Nouvel utilisateur » (Administration).
