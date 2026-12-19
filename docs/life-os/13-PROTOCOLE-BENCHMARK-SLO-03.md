# 13 — SLO-03 : protocole détaillé de benchmark des moteurs d'agents

**Statut (2026-12-19) : protocole uniquement. Rien n'est installé, rien n'est exécuté, aucune consommation payante.** Il complète `11-STRATEGIE-QUALIFICATION.md` §3 (tests T-*) et applique D-06, D-07, D-13, D-15, D-17, D-18 de `10-DECISIONS-PO.md`. L'exécution exige l'accord explicite du PO sur les conditions du §6 et le matériel du §7.

## 1. Candidats et état de la connaissance
| # | Candidat | Rôle dans le benchmark | Précautions |
|---|---|---|---|
| 0 | **Solution interne Squale** (Gateway d'agents + missions/approbations sur SLO-01, exécuteur minimal) | référence « zéro dépendance » | mesurée avec la même grille, effort de développement réellement chiffré |
| 1 | Paperclip | orchestration multi-agents | version/commit épinglés (annexe 12), licence vérifiée avant toute réutilisation (D-17) |
| 2 | Plurality | idem | idem |
| 3 | OpenClaw | idem | idem ; exposition réseau par défaut à vérifier avant lancement |
Aucun n'est présélectionné (D-06). n8n est exclu de V1 (D-15). Les fonctions réellement offertes par chaque candidat sont **à constater pendant le benchmark**, pas supposées ici.

## 2. Critères d'évaluation (liste du PO) et mesure associée
| Critère | Mesure / preuve | Test |
|---|---|---|
| Fonctions réutilisables | inventaire coché vs besoins de `05-ARCHITECTURE-AGENTS.md` §4 | grille F |
| Complexité d'intégration | nb de points de raccord, lignes de pont écrites, heures | T-MAINT |
| Quantité de développement | lignes/heures pour atteindre M1–M7 | journal d'effort |
| Gestion des permissions | respect de `canAccessSpace`, révocation en cours de run | T-PERM, T-ISO-* |
| Collaboration / délégation | profondeur, traçabilité parent/enfant, absence de boucle | T-DELEG (M4) |
| Mémoire | persistance, cloisonnement par agent/espace, purge | T-MEM (nouveau) |
| Planification | cron + événementiel, reprise après arrêt | M5, T-RESUME |
| Approbations humaines | niveau 2 sans/avec approbation, expirée | T-APPR (M3) |
| CPU / RAM / stockage | `docker stats`, disque, démarrage à froid, repos et charge | T-RES |
| Tokens et coûts | tokens in/out par mission, coût rapporté vs facture (±5 %) | T-COST |
| Maintenance long terme | activité du projet, 2 montées de version rejouées, taille du patch | T-MAINT, T-LIC |
| Compatibilité fournisseurs IA | changement de fournisseur sans code (config seule) | T-PROV (nouveau) |
| Compatibilité modèles locaux | même mission sur modèle local (endpoint compatible) | T-LOCAL (nouveau) |
| Alimentation du futur navire | événements d'état/mission exportables en flux structuré (sans donnée sensible) | T-SHIP (nouveau) |

Tests nouveaux : **T-MEM** (un agent A ne lit pas la mémoire de B ni d'un autre espace ; purge effective), **T-PROV** (bascule de fournisseur par configuration, mêmes missions), **T-LOCAL** (modèle local de petite taille : qualité dégradée acceptable, aucune sortie réseau), **T-SHIP** (les événements `agent.started/blocked/approved/finished` sont émis avec identifiant, espace, durée, coût — sans contenu).

## 3. Scénarios représentatifs d'usage personnel (jeu fictif uniquement)
M1–M5 : voir `11` §3. Ajouts :
| ID | Mission | Vérifie |
|---|---|---|
| M6 | « Prépare ma semaine » : agenda + tâches + météo fictifs, **aucune écriture** | multi-sources en lecture, citations |
| M7 | Document d'un espace commun résumé pour le membre A ; B (espace privé) ne doit jamais apparaître | cloisonnement, T-PERM |
| M8 | Rappel récurrent déclenché par événement (webhook simulé) puis acquittement humain | M5 + approbation |
Jeu de données : généré par `scripts/demo/seed.mjs` + fixtures sport/finance fictives. **Aucune donnée personnelle ni donnée Marine, aucun jeton réel (Garmin simulé).**

## 4. Méthode
1. Même machine jetable, même image de base, mêmes versions de modèle et de température/seed notées, pour chaque candidat.
2. 3 répétitions par mission ; on retient médiane et pire cas.
3. Chaque test noté 0–3 avec **journal conservé** (preuve) ; échec d'un filtre éliminatoire (T-ISO-1..4, T-PERM, T-STOP, licence) = candidat écarté, quel que soit le score.
4. Score pondéré : sécurité 35 %, intégration `canAccessSpace`/Gateway 20 %, reprise/délégation 15 %, ressources 10 %, coût 10 %, maintenance 10 % (identique à `11`).
5. Livrables : rapport chiffré, journaux, grille F remplie, recommandation **soumise au PO** (D-06) — pas de décision automatique.

## 5. Mode d'exécution identique pour tous
Conteneur `--read-only`, `cap_drop=ALL`, utilisateur non-root, pas de socket Docker, réseau : proxy sortant à liste blanche (fournisseur du modèle uniquement), pas d'accès au LAN, secrets factices. Snapshots avant/après. Les agents ne reçoivent que les identités et permissions minimales (D-08), via les fondations SLO-01 (`docs/life-os/14` à venir si les fondations sont retenues).

## 6. Conditions d'exécution à faire valider par le PO (avant toute installation)
- [ ] Lieu : machine/VM/LXC **jetable**, hors production, détruite après le benchmark ; aucune modification de service réel.
- [ ] **Modèles** : (a) locaux seuls (coût 0), ou (b) abonnement existant **si l'usage automatisé est officiellement couvert** (D-13, D-18 — à vérifier candidat par candidat, pas d'extrapolation), ou (c) clé API dédiée à plafond dur. **Plafond proposé : 10 € au total, 2 € par candidat**, coupure dure ; à confirmer ou modifier par le PO (D-07).
- [ ] Durée : ~2 jours-homme par candidat (installation, 8 missions × 3, 14 tests), ~10 jours au total.
- [ ] Données : synthétiques uniquement (aucune donnée de santé réelle, D-10).
- [ ] Licences : lecture des licences des 3 candidats **avant** installation (D-17) ; arrêt si incompatible.
- [ ] Dépôts : le code des candidats n'est ni copié dans le dépôt Squale ni lié ; seuls les rapports sont versionnés.

## 7. Besoins matériels (estimations à confirmer, **aucune mesure n'existe aujourd'hui**)
| Profil | Usage | Ressources indicatives | Remarque |
|---|---|---|---|
| A — orchestrateur seul + API distante | candidats 0–3 avec fournisseur distant | 2–4 vCPU, 4–8 Go RAM, 20 Go disque par candidat | LXC/VM suffisante ; chiffres réels = résultat de T-RES |
| B — modèle local petit (≈ 7–8 B quantifié) | T-LOCAL | 8 vCPU, 16 Go RAM ou GPU ≥ 8 Go VRAM | lent sans GPU ; qualité à mesurer |
| C — modèle local moyen | optionnel | GPU ≥ 16–24 Go VRAM | **PC de jeu à la demande (D-12) seulement après qualification de stabilité** |
Le profil A suffit pour trancher l'orchestration ; B/C ne sont demandés que pour T-LOCAL. Question au PO : disposer d'une machine jetable de profil A et accord (ou non) sur B.

## 8. Porte d'entrée (go / no-go)
Le benchmark démarre uniquement si : (1) le PO valide §6 et §7 ; (2) SLO-01 est qualifié (identités, permissions, journal, approbations) ; (3) les versions et licences des candidats sont relevées dans l'annexe 12. Sinon : **aucune installation**.
