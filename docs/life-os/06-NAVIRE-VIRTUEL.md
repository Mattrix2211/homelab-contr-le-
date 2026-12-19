# 06 — Navire virtuel 3D (révisé après analyse de Stability `evaluation/lot-6`)

> Révision précédente invalidée : l'analyse initiale portait sur la branche par défaut de Stability (8 fichiers, sans 3D). Cette version reprend **intégralement** la partie 3D sur **`Mattrix2211/Stability`, branche `evaluation/lot-6`, commit `e58fc132957c8ac94f5e4e3270d70db355a6b772` (2026-12-18, « Rapport 6.5.2 : état de la CI »)** — 757 fichiers. Lecture seule ; rien n'a été exécuté. Seuls le moteur 3D, la donnée de démonstration **fictive** et les documents de provenance ont été lus ; le noyau de calcul (stabilité, hydrostatique) et le cahier des charges professionnel n'ont pas été exploités.

## 1. Ce que Stability contient réellement pour la 3D [F]
| Composant | Fichier(s) | Rôle | Réutilisable pour Squale |
|---|---|---|---|
| Visionneuse 3D | `app/commun/vue3d.js` (351 lignes) | Three.js/WebGL 100 % local ; repère navire (x avant, y bâbord, z haut) ; caméra `OrbitControls` ; plans de coupe ; thèmes jour/nuit ; **3 niveaux de qualité** (économique / standard / élevée : ratio de pixels 1 / 1,5 / 2, ombres, antialias) ; `webglDisponible()` | **Adapter** : garder rendu, caméra, qualité, détection WebGL ; **retirer** gîte/assiette/flottaison/capacités/liquides (liés au noyau de calcul) |
| Locaux 3D | `app/commun/locaux3d.js` | Un volume par local (boîte ou prisme), coloré par catégorie ; rendu translucide / opaque / filaire ; masquage, **isolement**, filtre par catégorie / pont, sélection multiple, survol, picking, centre monde, **vue éclatée** (écartement vertical par pont) | **Oui (cœur)** |
| Formes | `app/commun/formes3d.js` | Triangulation de polygones (oreilles) et prismes à parois inclinées ; mêmes données que le Python | Oui |
| Compartimentage | `app/commun/cpt3d.js` (+ `compartiments.js`) | Volumes, cloisons, **ponts**, enveloppe filaire | Partiel (ponts, cloisons) |
| Apparence extérieure | `app/commun/apparence.js` | Charge un GLB **optionnel** (`GLTFLoader`) ; coque / superstructure par nom de matériau `zone\|r-g-b` ; absence = cas normal (coque neutre) | **Oui** (principe « modèle externe facultatif ») |
| Étiquettes de ponts | `app/poste/etiquettes_ponts.js`, `interieur.js`, `plan2d.js` | Étiquettes en vue éclatée (clic = isolement), vues intérieures, **plan 2D** | Oui (le plan 2D = alternative classique/mobile) |
| Import de modèle | `stabilite/modele_visuel.py` (287 l.), `outils/convertir_modele_visuel.py` | COLLADA `.dae` / glTF `.glb`/`.gltf` / `.zip` → GLB aligné au repère navire, **sans Blender ni trimesh** (stdlib + NumPy) ; refus explicites (NaN, > 3 M triangles, > 150 Mo, longueur hors 5–500 m, élancement hors 2–20) ; 17 tests Python | Oui en principe (à réécrire en TS/Node ou à garder en outil hors ligne) |
| Coque paramétrique | `stabilite/navire/coque_parametrique.py` (92 l.) | Générateur de coque **original du projet** | Oui (repli sans licence tierce) |
| Moteur graphique | `app/static/vendor/three/` | **Three.js r187**, MIT (`REVISION '187'`) + OrbitControls, GLTFLoader, BufferGeometryUtils, SkeletonUtils | Oui (MIT) |
| Tests | `tests/test_modele_visuel.py`, `tests/ui/*` | scénarios : réseau externe coupé (0 requête), avec/sans modèle, refus de fichier incompatible | Patrons à reprendre |
Style : modules ES **sans framework** (JS « vanilla »), imports absolus `/commun/…`, interface Windows locale (Python embarqué). Pas de React.

## 2. Ponts et locaux : le système existant [F]
Format `stability.navire/1` (`docs/MODELE_NAVIRE.md`), donnée de démonstration **`donnees/navire_demo_fregate.stab.json`** (171 Ko, `DEMO-FREGATE`, `origine: fictif`) :
- **8 ponts** (`PT-F` double fond … `PT-7` plancher de passerelle ; champ `z`), **8 niveaux**, **6 cloisons**, **7 compartiments**, **253 locaux** (tous `origine: fictive`, `provenance: « Démonstrateur fictif (lot 6.3) »`, 221 « fictif, non validé »). Un local = `{id, nom, categorie, niveau(x), boite[x0,x1,y0,y1,z0,z1] ou forme prismatique, fonction, enveloppe}`.
- **13 catégories** : circulation (64), hébergement (48), non aménagé (35), technique (27), administration (21), hygiène (16), vie collective (12), restauration (7), rangement (7), escalier (6), extérieur (5), réunion (3), passerelle (2).
- Personnel embarqué fictif (120 personnes). Le dossier déclare : « ne représente ni les caractéristiques ni le compartimentage d'une FREMM ».
- Dérive documentaire [F] : `AGENTS.md` parle de 131 locaux, le JSON en contient 253 (lot 6.3).
**Modes de visualisation** : couches *ensemble / œuvres vives / œuvres mortes / intérieur / soutes* ; préréglages *compartimentage* et *éclatée par pont* ; calques (coque pleine ou filaire ou masquée, superstructures, locaux, ponts, cloisons, compartiments, masses…) ; rendu des locaux translucide/opaque/filaire ; coupes ; thème jour/nuit ; repli **2D** (`plan2d.js`, drapeau `sans3d`) si WebGL absent.

## 3. Le modèle « FREMM » : provenance, licence, statut [F]
Source : `docs/RESSOURCES_VISUELLES.md` (lot 6.1).
| Point | Constat |
|---|---|
| Origine | Dépôt public **`naval-group/LOTUSim-Unity-modules`**, `Assets/models/frigate/frigate.dae`, commit `8d8d87890ed5f8a4b8f3bcba3b6750c397162101` |
| Fichier | COLLADA 1.4.1, ≈ 7,5 Mo, SHA-256 `8d178343…4300`, exporté de Blender 4.1.1 (auteur déclaré « Blender User », 17/04/2024) ; 9 géométries ≈ **45 000 triangles** ; ≈ 142 m × 24 m × 49 m après conversion ; couleurs unies, aucune texture requise (un objet de 588 triangles référence `Texture.jpg` absente : écarté) |
| Licence | Le **dépôt** est sous **EPL-2.0** ; la **licence propre du maillage n'est pas établie** (aucun crédit ni licence distincts, auteur non traçable) |
| Redistribution | « **Non autorisée par défaut** » dans Stability tant que la licence du maillage n'est pas établie ; le GLB est **hors dépôt** (`.gitignore` : `ressources_tierces/`, `app/static/modeles/*.glb`) |
| Archive du PO | `Fregate-LOTUSim.zip` (frigate.dae, GLB, `fremmText.png`, `Apercu.html`, `LICENSE`) : **non disponible** pour l'analyse précédente ; le contenu n'a pas été comparé octet à octet |
| Est-ce une FREMM ? | **[M] Non démontré.** C'est une « frégate » générique d'un simulateur ; seul le nom d'une texture (`fremmText.png`) évoque la FREMM [H] |
| Silhouette de référence | image publique fournie par le PO, auteur/licence inconnus, **non copiée** dans le dépôt |
Conclusion : **la réutilisation technique est démontrée** (chaîne DAE → GLB → vue, validée par tests), **la réutilisation juridique ne l'est pas**.

## 4. Performances connues [F] et inconnues [M]
Seules mesures disponibles (`reports/lot-6/…`, **rendu logiciel SwiftShader, 4 cœurs, sans GPU**) : ≈ 7,3 images/s (navire complet, ≈ 40 k triangles), ≈ 12,4 images/s (compartimentage). **Aucune mesure avec GPU, aucune mesure mobile, aucune mesure mémoire** (« à mesurer sur poste Windows »). Conversion du `frigate.dae` en 0,4 s. Pour Squale : budget cible à mesurer sur iPhone/PC (voir 11).

## 5. Réutilisation dans Squale [R]
```mermaid
flowchart LR
  subgraph STAB[Stability evaluation/lot-6 : extraction ciblée]
    F[formes3d.js] --> L[locaux3d.js]
    C[cpt3d.js ponts/cloisons] --> V
    A[apparence.js GLB optionnel] --> V
    L --> V[vue3d.js épurée : rendu, caméra, qualité, coupes]
    P[plan2d.js + sans3d] --> ALT
  end
  subgraph SQ[Squale frontend]
    LZ[React.lazy page /navire + wrapper useEffect]
    ALT[Page Équipage classique + plan 2D]
    WS[WS filtré : états réels des runs]
  end
  V --> LZ
  WS --> LZ
  DATA[(squale-ship.json : ponts, locaux, catégories, 100 % fictif)] --> LZ
  GLB[(modèle d'apparence local, non versionné)] -.optionnel.-> A
```
1. **Garder le moteur impératif** (Three.js brut) et l'envelopper dans un composant React chargé à la demande (`React.lazy`, montage en `useEffect`, `dispose()` au démontage) plutôt que réécrire en React Three Fiber : coût et risque moindres, code déjà testé. R3F reste une option si l'on veut des composants déclaratifs [H].
2. **Extraire** 5 modules (≈ 700 lignes utiles [H]) : `formes3d`, `locaux3d`, `cpt3d` (ponts), `apparence`, `vue3d` épuré + `etiquettes_ponts` ; remplacer les imports `/commun/…` par des modules Squale ; **ne pas importer** `flottaison.js`, `courbes.js`, `referentiel.js` de calcul, ni `stabilite/noyau/`.
3. **Nouvelle donnée** `squale-ship` (même schéma `ponts/niveaux/locaux`) : aménagements **fictifs adaptés à Squale** (Passerelle, PC machines, Atelier, Bureau finances, Bureau administratif, Cuisine, Salle de sport, Salle de formation, Carré, Salle de réunion, Archives). Table de correspondance vers les catégories existantes : Passerelle→`passerelle` · PC machines, Atelier→`technique` · Bureaux→`administration` · Cuisine→`restauration` · Sport, Carré→`vie_collective` · Formation, Réunion→`reunion` · Archives→`rangement`. **Ne pas réutiliser** les 253 locaux de la démonstration (aménagement de frégate) : les régénérer pour Squale.
4. **Animations = états réels** (voir §7) : les agents ne sont pas dans Stability ; on ajoute une couche « personnages » (inspirée d'`agent-office`, MIT) pilotée par le flux d'événements filtré de la Gateway.
5. **Alternative classique** : page « Équipage » (liste/cartes) + **plan 2D par pont** (adapté de `plan2d.js`) ; 3D désactivée automatiquement si `webglDisponible()` est faux, appareil faible ou économie de données.
6. **Chargement à la demande** : route `/navire` isolée, `import()` dynamique de Three.js et du GLB ; GLB servi seulement à l'utilisateur connecté.

## 6. Stratégies pour la coque (à décider : D-03)
| Option | Description | Licence/risque | Qualité |
|---|---|---|---|
| **A — Modèle FREMM/frégate local, non versionné** (préférence du PO) | GLB converti par la procédure de Stability, importé en local ; **absent du dépôt Squale** ; repli automatique B si absent | **Conditionnée** à la clarification de la licence du maillage (D-17) ; usage privé du foyer ≠ redistribution, mais l'appréciation juridique revient au PO | ≈ 45 k triangles, bonne silhouette |
| B — Coque paramétrique `coque_parametrique.py` | Générée, propriété du projet | Aucun tiers | Stylisée |
| C — Coque fictive modélisée pour Squale | À produire (outil libre) | Aucun tiers | Choix artistique |
Recommandation révisée [R] : **A avec repli B livré par défaut**, A n'étant activée qu'après preuve de licence (ou accord écrit des auteurs de LOTUSim). Les **aménagements intérieurs restent 100 % fictifs** dans tous les cas, et l'apparence n'est **jamais** reliée à des données de bâtiment réel.

## 7. Locaux ↔ modules ↔ agents et états
| Local | Domaine | Agent |
|---|---|---|
| Passerelle | coordination, alertes | dot |
| PC machines | homelab, domotique | Admin homelab, Domotique |
| Atelier | projets informatiques | Chef de projet, Développeur |
| Bureau finances / administratif | finances / administratif | Assistant financier / administratif |
| Cuisine | alimentation | Assistant alimentation |
| Salle de sport | sport | Coach sportif |
| Salle de formation | carrière/OSM | Coach carrière |
| Carré | famille/loisirs/voyages | Assistant voyages |
| Salle de réunion | collaboration entre agents | tous (runs avec `with`) |
| Archives | documents | Documentaliste |
```mermaid
stateDiagram-v2
  [*] --> idle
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
L'animation est **dérivée du journal des runs** (jamais déclarée par l'agent), via le canal WS filtré par utilisateur ; un agent au repos n'a aucun processus.

## 8. Garde-fous « Marine » [R]
Aucun import depuis `Matrix`, ni depuis `stabilite/noyau`, dossiers navires `Aurore`/`Borée` ou cahier des charges ; seule la **démonstration fictive** et le code de rendu sont des sources. Revue explicite avant tout copier-coller ; pas de nom, plan, compartimentage ou équipement d'un bâtiment réel dans `squale-ship` ; le modèle d'apparence ne porte aucune donnée opérationnelle. Stability ne choisit « aucune licence globale » et déclare « aucun code AGPL dans le dépôt » : **le PO étant propriétaire**, la réutilisation de son propre code est possible ; ne **jamais** copier de code de NavalToolbox (AGPL) évalué dans `external/`.

## 9. Comparatif des technologies (mis à jour)
| Option | Verdict |
|---|---|
| **Three.js brut déjà éprouvé dans Stability, encapsulé en composant lazy** | **Recommandé** (réutilisation maximale) |
| React Three Fiber + drei | option si refonte déclarative souhaitée |
| Babylon.js, PlayCanvas, `<model-viewer>` | non retenus (poids, outillage, périmètre) |
Budgets (à mesurer, **[M]** pour tout GPU/mobile) : ≤ 10 Mo de transfert initial hors GLB, ≤ 150 k triangles visibles, 30 images/s sur iPhone récent ; compression meshopt/Draco et KTX2 si besoin ; `prefers-reduced-motion` respecté.
