# Performances V3 → V4.1 (mesures locales, données synthétiques, même machine, mêmes entrées)
| Mesure | V3 (7494959) | V4.1 | Lecture |
|---|---|---|---|
| Mise en page topologie, 47 ressources, tout ouvert | 8,3 ms | 2,0 ms | ×4 |
| 171 ressources | 22,3 ms | 4,3 ms | ×5 |
| 677 ressources | 97,9 ms | 18,6 ms | ×5 |
| 1 690 ressources | 304,7 ms | 45,9 ms | ×6,6 |
| 1 690 ressources, replié par défaut | 24,8 ms | 1,6 ms | ×15 |
| Mode « Par machine » 1 690 | — | 56,1 ms | — |
| JS total livré | 1 985 Ko | 2 006 Ko | +1 % (navigation, planification) |
| Entrée principale | 417 Ko | 420 Ko | +3 Ko |
| CSS | 90 Ko | 92 Ko | |
| `isExpectedStopped` (ressource sans planning) | — | 0,03 ms | négligeable |
| idem avec planning | — | 0,86 ms (5,1 ms avant mise en cache des formateurs de fuseau) | |
| `periodsFor` 400 j avec planning | — | 14,7 ms (144 ms avant cache) | n'est appelé que sur les ressources planifiées, sur la durée demandée (7–90 j) |
Gain concret : l'optimisation des feuilles en bloc de grille divise par 4 à 15 le travail de mise en page ; le cache des formateurs Intl a divisé par 10 le coût des plannings.
**Non mesuré** (aucun environnement Docker/Prometheus disponible pour le faire honnêtement) : coût de l'`inspect` par conteneur ajouté à l'agent Docker, CPU et mémoire du backend en charge, comportement chronométré d'une intégration indisponible (couvert seulement par les tests fonctionnels existants).
