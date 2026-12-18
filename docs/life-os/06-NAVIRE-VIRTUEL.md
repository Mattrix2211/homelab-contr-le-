# 06 — Navire virtuel 3D

## 1. Modèle FREMM du projet Stability — **non trouvé**
- [F] Dépôt `Mattrix2211/Stability` @ 4cf0b81 (2026-12-14) : **8 fichiers** (`AGENTS.md`, `README.md`, 4 documents `docs/`, `external-sources.json`, `.gitignore`). Aucun fichier 3D (.glb/.gltf/.obj/.fbx/.blend…). Le README indique que les clones tiers vont dans `external/` (non suivi) et qu'aucune licence globale n'est choisie.
- [M] Où est le modèle ? Origine (achat, scan, modélisation, ressource publique), licence, format, polygones, autorisation de diffusion.
- [R] **Ne pas réutiliser un modèle de FREMM réel** pour un produit personnel hébergé : (1) la contrainte du PO interdit d'y reproduire des aménagements militaires ; (2) provenance/licence inconnues ; (3) l'exposition d'une silhouette exacte ne sert pas le besoin. Adopter une **coque fictive civile/stylisée** (type navire de recherche) modélisée pour Squale, ou un asset sous licence claire (CC0/CC-BY). Si le PO tient à une coque militaire réelle, fournir preuve de licence et valider qu'aucune donnée Marine n'y est attachée (**séparation stricte Matrix/Stability ↔ Squale**).

## 2. Technologies web (compatibles React 18 / Vite)
| Option | Atouts | Limites | Verdict |
|---|---|---|---|
| **three.js + React Three Fiber + drei** | déclaratif en React, écosystème (Draco/meshopt/KTX2, caméras, pick), `React.lazy` | courbe d'apprentissage ; dépendances (three ≈ 150 Ko gz [H]) | **Recommandé** |
| three.js « brut » (agent-office) | zéro dépendance supplémentaire, contrôle total | intégration React manuelle | acceptable pour le prototype |
| Babylon.js | outillage riche, GUI 3D | plus lourd, hors écosystème React | non |
| PlayCanvas | éditeur web | dépendance à un éditeur/outil | non |
| `<model-viewer>` | simple | visualisation seule, pas de scène interactive | non |

## 3. Performances et chargement
- **Chargement à la demande** : route `/navire` en `React.lazy` + `import()` ; le bundle 3D n'est jamais dans le chunk d'entrée ; assets chargés par pont (streaming).
- Budgets cibles [H, à mesurer] : ≤ 10 Mo de transfert initial, ≤ 150 k triangles visibles, ≤ 50 draw calls, 30 fps sur iPhone récent, mémoire GPU raisonnable.
- Pipeline d'asset : glTF 2.0 / GLB, compression **meshopt ou Draco**, textures **KTX2/Basis**, instanciation du mobilier, LOD, ciel/eau procéduraux. Simplification : Blender (decimate) ou `gltf-transform` (outils open source, non exécutés ici).
- Respect de `prefers-reduced-motion`, `prefers-reduced-data` ; pause du rendu onglet masqué ; arrêt du rendu hors vue.

## 4. Navigation et interaction
Ponts/locaux = scènes ou zones d'une même scène avec **points d'intérêt** cliquables ; sélection d'un agent → panneau latéral **identique à la fiche agent classique** (même composant). Caméra : orbite limitée + téléportation par local (menu des ponts). Clavier : liste des locaux et des agents navigable (a11y).

## 5. Locaux ↔ modules ↔ agents
| Local | Domaine | Agent |
|---|---|---|
| Passerelle | coordination, alertes | dot |
| PC machines | homelab, domotique | Admin homelab, Domotique |
| Atelier | projets informatiques | Chef de projet, Développeur |
| Bureau finances | finances | Assistant financier |
| Bureau administratif | administratif | Assistant administratif |
| Cuisine | alimentation | Assistant alimentation |
| Salle de sport | sport | Coach sportif |
| Salle de formation | carrière/OSM | Coach carrière |
| Carré | famille/loisirs/voyages | Assistant voyages |
| Salle de réunion | collaboration entre agents | tous (runs avec `with`) |
| Archives | documents | Documentaliste |
Aménagements **fictifs**, noms génériques, aucun plan ni équipement réel de bâtiment militaire.

## 6. Animations = états réels
```mermaid
stateDiagram-v2
  [*] --> idle: agent défini
  idle --> working: run démarré
  working --> searching: outil lecture/web
  working --> collaborating: sous-run / message
  working --> waiting_approval: action niveau ≥ 2
  waiting_approval --> working: approuvé
  working --> error: échec / budget / refus
  working --> done: run terminé
  done --> idle
  error --> idle: acquitté
```
Règle : l'animation est **dérivée du journal des runs** (`agent_runs`, événements Gateway) via le canal WS filtré par utilisateur (`filterSnapshot` étendu). Pas de simulation affichée comme réelle ; un mode « démo » est signalé. Un agent « au repos » est affiché au repos sans processus réel.

## 7. Alternative classique obligatoire
Page « Équipage » (liste/cartes d'agents, état, dernier run, approbations en attente) = **fonctionnalité de référence** ; le navire n'est qu'une vue. Sur mobile : plan 2D en SVG des ponts (même données), 3D facultative derrière un bouton ; désactivation automatique sur appareil faible / économie de données.

## 8. Réutilisation
`agent-office` (MIT) : états, protocole, pathfinding, thème « Starship bridge » comme **référence de comportement** ; port vers R3F plutôt que fork. `my-virtual-office` (AGPL) : inspiration d'UX seulement. Les assets sonores IA de tiers : exclus.
