# 04 — UX, design system et no-code

## Direction
Une application unique, sobre, premium, française par défaut. Réutiliser les tokens MK existants et les consolider selon 18-Reutilisation.md ; thèmes clair, sombre et système ; accent configurable parmi des palettes accessibles. Aucun code couleur seul pour indiquer un état. Pas de page métier qui imite visuellement l'application sous-jacente.

## Shell commun
PC : menu latéral repliable, recherche globale, notifications, profil, fil d'Ariane lorsque pertinent. Mobile : barre basse avec Accueil, Finances, Alimentation, Agenda, Plus (ordre configurable), actions principales accessibles au pouce. Le module Homelab est visible uniquement aux comptes autorisés. Les éléments de menu n'apparaissent que si le module est actif ET autorisé.

## Navigation cible
- Accueil : journée, actions urgentes, budget, repas, stocks, maison ; widgets configurables.
- Finances : synthèse, transactions, budgets, prévisions, abonnements, comptes.
- Alimentation : stocks, recettes, menus, courses ; bouton scanner.
- Organisation : agenda, tâches, projets.
- Maison : équipements, énergie, scénarios autorisés.
- Patrimoine : immobilier, véhicules.
- Animaux : profils, soins et rappels.
- Homelab : conserver la profondeur des écrans existants.
- Paramètres : modules, intégrations, accès, apparence, notifications, sauvegarde, automatisations.

## Composants communs
AppShell, PageHeader, Section, Card, StatCard, DataTable, FilterBar, Search, FormField, Modal, Drawer, Toast, Status, EmptyState, ErrorState, Chart, DatePicker, ConfirmAction, WidgetGrid. Tokens : couleurs sémantiques, typographie, échelle d'espacement, rayon, ombre, focus, animation. Les modules consomment les composants ; les exceptions sont documentées et revues. Prévoir tests visuels clair/sombre/mobile.

## Parcours de configuration graphique
1. Créer le foyer et le compte administrateur au premier lancement.
2. Choisir les modules ; sélectionner un modèle d'accueil.
3. Choisir une intégration du catalogue ; saisir URL et secret avec champ protégé.
4. Tester la connexion ; afficher version, capacités, état et erreur actionnable.
5. Choisir données, espace autorisé, fréquence et mode lecture/écriture.
6. Enregistrer ; synchroniser ; afficher résultat et dernière synchronisation.
7. Modifier, suspendre, reconnecter ou supprimer la configuration ; distinguer suppression du lien et suppression des données.

## Automatisation visuelle
Éditeur Quand / Si / Alors. Les conditions dépendent du type de déclencheur ; les actions dépendent des droits et des capacités des connecteurs. Exemple : stock de croquettes inférieur au seuil → créer une ligne de courses si absente. Aperçu, simulation sans effets, activation, historique et arrêt d'urgence.

## Critères UX
Cible WCAG 2.2 AA ; contraste, focus, navigation clavier, labels accessibles, zoom, zone tactile suffisante (viser 44 px), réduction des animations. Sur iPhone, tester caméra, clavier, safe areas, installation PWA, reprise de session ; ne pas promettre un fonctionnement hors ligne complet sans preuve. Les états vides expliquent la prochaine action. Pas de confirmation pour une simple consultation ; confirmation adaptée au risque.


> Édition consolidée du 26 novembre 2026. Spécification cible, non déclaration de fonctionnalités livrées. Statut des décisions : [07-Decisions.md](07-Decisions.md). Preuves et limites : [20-Baseline-Branches.md](20-Baseline-Branches.md).

## Consolidation L0-B

Catalogue des composants réellement réutilisables : 18-Reutilisation.md. Toute vue externe est portée dans le shell commun ; configuration complète des connecteurs via formulaires de même design, secrets masqués, tests réels et erreurs explicites. Les exigences normatives sont NFR-01/02 dans 02-Exigences.md.

## Aide contextuelle (règle permanente, Master Design System)

- Pas de texte introductif sous les titres de page, pas de descriptions redondantes sous cartes/widgets/sections.
- Explications, exemples, méthodes de calcul : composant partagé `InfoButton` (`frontend/src/components/InfoButton.tsx`),
  uniquement quand l'aide apporte une valeur réelle. `<dialog>` natif (focus, Échap, retour du focus) : popover ancré sur
  ordinateur, feuille modale basse sur iPhone (≤ 640 px) ; tokens clair/sombre, pas de dépassement horizontal.
- Toujours visibles : erreurs, avertissements, confirmations sensibles, contraintes de saisie, états vides utiles.
- Critère d'acceptation UX permanent pour tout module, existant ou futur.
