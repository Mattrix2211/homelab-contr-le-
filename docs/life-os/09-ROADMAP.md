# 09 — Roadmap proposée (estimations non engageantes)

**Contrainte** : la roadmap B3 ne change pas. **B3-02 est terminé** (confirmé par le PO, revue du 2026-12-19) ; **B3-03 est la prochaine priorité applicative**. Ordre PO : ~~B3-02~~ → B3-03 → B3-05 → B3-04 → B3-06 → B3-07 → B3-08 → B3-09. Le Life OS s'insère **sans retarder** B3 : seuls les lots indépendants démarrent en parallèle, après décision D-01.

```mermaid
gantt
  dateFormat  YYYY-MM-DD
  title Séquencement indicatif (fenêtres, pas de dates engagées)
  section B3 (inchangé)
  B3-02 design system (terminé) :done, a1, 2026-11-01, 2026-12-18
  B3-03 moteur de widgets (prochaine priorité) :active, a2, 2026-12-19, 28d
  B3-05 Homelab / B3-04 Finances :a3, after a2, 42d
  section Life OS
  SLO-00 dossier (ce lot) :done, b0, 2026-12-18, 1d
  SLO-01 Fondations sécurité (design + tests, sans UI) :b1, after b0, 14d
  SLO-02 Module Sport sans IA + ingestion Garmin :b2, after b1, 28d
  SLO-03 Benchmark comparatif des moteurs d'agents (isolé, après validation) :b3, after b1, 14d
  SLO-04 Agent Gateway + dot + 2 agents :b4, after b3, 35d
  SLO-05 Approbations, budgets, Équipage UI :b5, after b4, 21d
  SLO-06 Navire prototype 2D→3D :b6, after b5, 28d
  SLO-07 Agents supplémentaires par module :b7, after b6, 42d
```
| Lot | Contenu | Entrée | Sortie / critères | Dépend de B3 |
|---|---|---|---|---|
| SLO-01 | Tables `agents/grants/runs/approvals` (migration additive), principal de service, tests S-01..S-04, S-10 ; **aucun appel LLM** | D-01, D-08 | tests négatifs verts, CI inchangée verte | Non |
| SLO-02 | Module Sport (tables, services, pages), adaptateur Garmin (04), notifications, sans IA | D-02, D-05 | parcours Sport utilisable sans IA, qualifié sur données réelles du PO | Widgets : après B3-03 |
| SLO-03 | Benchmark Paperclip/Plurality/OpenClaw/interne (11) en environnement jetable ; **aucun moteur présélectionné** | D-06 | rapport chiffré (effort, coûts, sécurité) + proposition au PO | Non |
| SLO-04 | Gateway + runner isolé + routeur de modèles + dot + Coach sportif + Admin homelab (lecture) | SLO-01, 02, 03 | S-01..S-12 qualifiés ; arrêt immédiat testé | B3-05 pour Homelab |
| SLO-05 | Approbations UI, budgets, page « Équipage », Assistant financier lecture seule | SLO-04, B3-04 | écriture sensible = approbation | B3-04 |
| SLO-06 | Navire : plan 2D, puis vue 3D lazy (modules Stability extraits), états réels | SLO-05, D-03, D-17 | alternative classique mobile ; budget perf tenu | B3-03 (widgets/états) ; B3-02 terminé |
| SLO-07 | Autres agents, un par un | module métier en place | chacun : grants + tests Carla | selon module |
Chaque lot : incrément vertical livrable (règle CLAUDE.md « fonctionnalité livrée quand son parcours est réellement utilisable »), `npm run qualify` vert, docs/PROGRESS.md mis à jour. Aucun pourcentage d'avancement inventé.
