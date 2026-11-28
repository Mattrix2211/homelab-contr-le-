# Recette bêta (PC + iPhone) et limites

Une case = un parcours à jouer **sur une installation réelle** (HTTPS pour l'iPhone). Cocher uniquement ce qui a été constaté.

## PC (Chrome / Firefox, 1280 px)
- [ ] Installation (`docs/INSTALL.md`) ; connexion ; changement du mot de passe (« Premiers pas » se met à jour).
- [ ] Accueil : personnaliser (déplacer, redimensionner, retirer/ajouter, réinitialiser), recharger : la disposition est conservée.
- [ ] Foyer : modules, membre invité, espace personnel invisible pour les autres.
- [ ] Finances : import CSV, budget, vue d'ensemble. Alimentation : stock, courses, réception, planning (Grocy/Mealie réels).
- [ ] Calendrier : quatre vues, couleurs, comptes CalDAV réels (iCloud : mot de passe spécifique).
- [ ] Administration : intégrations (test de connexion), sauvegarde planifiée + restauration sur copie.
- [ ] Clair / sombre / système ; accent personnalisé (texte des boutons lisible).

## iPhone (Safari, HTTPS de confiance)
- [ ] Barre du bas : 3 favoris personnalisables, « Plus » ouvre le menu ; aucun défilement horizontal.
- [ ] Ajout à l'écran d'accueil (PWA) ; reconnexion ; thème système.
- [ ] Scanner de codes-barres (caméra) ; saisie en une main des courses.
- [ ] Aide « i » : feuille basse, fermeture ; formulaires avec clavier virtuel.
- [ ] Calendrier : vues semaine/agenda, jours d'autres mois lisibles ; accueil en colonne.

## Limites connues de la bêta
- Qualifié sur **simulateurs** seulement : CalDAV/iCloud, Home Assistant (pas d'instance réelle sans identifiants personnels). Qualifié sur instances locales réelles (API) : Grocy 4.2.0, Mealie 2.x,
  Actual Budget. Non qualifié : images officielles Grocy/Mealie, agent Docker sur un vrai démon, Proxmox/TrueNAS/AdGuard/NPM.
- Pas d'essai WebKit/Safari automatisé (recette iPhone manuelle ci-dessus). Axe-core = contrôle partiel, pas une conformité WCAG.
- Calendar Card Pro : composant amont non modifié ; un défaut ARIA amont connu (lignes du mois) subsiste.
- Biens/véhicules/animaux : « Fait » garde l'échéance dans l'historique et renouvelle (période optionnelle, sans doublon) ; l'écriture vers
  Finances est idempotente et les écritures restées `finance:pending` après un plantage sont réconciliées automatiquement (avec les droits
  *actuels* de l'auteur, abandon audité sinon). Une écriture déjà publiée n'est plus modifiable en montant/date, et sa suppression exige une
  confirmation (la transaction Finances reste).
- Lighthouse (laboratoire, émulation mobile) : voir `docs/PROGRESS.md` ; ce n'est pas une mesure en conditions réelles.
