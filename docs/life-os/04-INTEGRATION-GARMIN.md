# 04 — Intégration Garmin (réutilisation prioritaire)

## 1. Ce qui a pu être vérifié
- **MCP `Garmin_homelab` (LXC Docker)** — **[M] non étudiable depuis cette session.** Tentatives de connexion : erreur 502 (passerelle MCP) puis délai dépassé. Je n'ai donc **aucune liste d'outils, aucun transport, aucun jeton** : tout ce qui suit sur ce service est une hypothèse. Aucune donnée personnelle n'a été lue.
- **Garminia** (`Mattrix2211/GarminIA-` @ 98a2055, 2026-04-30) — [F] lu en lecture seule :
  - Service `garmin-sync/` (Flask + APScheduler + `garminconnect>=0.2.19`) : routes `/login/start`, `/login/mfa`, `/sync/<user>`, `/sync-activities/<user>`, `/health`. Jetons par utilisateur dans `/tokens/<user_id>` (volume Docker). Mapping des sports (`SPORT_MAP`) vers Course/Cyclisme/Natation/Musculation/CrossFit/Triathlon/Trail.
  - **Point de vigilance [F]** : `/login/start` reçoit **e-mail + mot de passe Garmin** en JSON et gère le MFA en mémoire → à ne pas reproduire dans Squale (ne conserver que les jetons ; le mot de passe ne doit jamais transiter par Squale).
  - Backend Express/Supabase puis `postgres:16` : tables `garmin_data_daily` (HRV, Body Battery, sommeil par phases, FC repos, stress, charge aiguë 7 j/chronique 28 j, temps de récupération), `synced_activities` (déduplication `sport|date|round(durée/5)*5`), plans/séances, `ai_recommendations`.
  - Règles de coaching déjà codées [F, CLAUDE.md/ProactiveCoachService] : HRV basse 3 jours → décharge ; ratio charge aiguë/chronique > 1,5 → alerte blessure ; 5 jours sans repos → recommandation ; FTP ↑ → recalcul des zones.
  - Composants candidats : `ActivityDeduplicator.ts`, règles du coach, `SportWidget`, `CalendarPage` (drag & drop), `lib/sports.ts`. À adapter au design system B3-02 et au contrat de widgets B3-03 (pas de copie brute : CSS Modules ≠ tokens Squale).
  - API officielle Garmin (`GarminOAuthService`, OAuth 1.0a, `apis.garmin.com`) : exige l'approbation du programme développeur Garmin **[M : obtenue ou non ?]** ; sinon, la voie réaliste est non officielle (`python-garminconnect`).
- **python-garminconnect** v0.3.22 (MIT) : 445 méthodes ; jetons dans `garmin_tokens.json`.

## 2. Informations à fournir par le PO (aucun mot de passe ni jeton)
1. Nom/dépôt de l'implémentation du serveur MCP (ex. lien GitHub) et sa version.
2. **Transport** (HTTP streamable / SSE / stdio via proxy) et URL **interne** du LXC (sans secret).
3. Liste des outils : résultat de `tools/list` (noms + descriptions), ou capture de l'écran de l'application cliente.
4. Mode d'authentification **côté MCP** (aucun / en-tête / OAuth) — seulement le *type*.
5. Où et sous quelle forme sont stockés les jetons Garmin (volume, chemin, droits) et fréquence de rafraîchissement.
6. Date/heure de dernière synchro visible, et nombre de jours d'historique accessibles.
7. Y a-t-il un compte Garmin partagé, ou un par personne (Carla) ?
8. Le MCP est-il atteignable depuis le conteneur `backend` Squale (réseau Docker commun) ?

> **Complément 2026-12-19 (revue PO)** : les **deux options d'intégration sont conservées** — (A) client MCP vers le serveur existant, (B) appel HTTP du service `garmin-sync`. Le **MCP existant sera qualifié ultérieurement avec le PO** (aucune information demandée ici ; aucun mot de passe ni jeton). Le choix entre A et B n'est pas fait.

## 3. Architecture proposée [R]
```mermaid
flowchart LR
  G[(Garmin Connect)] --> MCP[MCP Garmin existant, LXC]
  MCP -->|outils MCP lecture seule| AD[Adaptateur d'ingestion Squale<br/>integrations/garmin.ts]
  AD -->|upsert idempotent, horodaté| DB[(SQLite: sport_activities, wellness_daily,<br/>sync_state)]
  DB --> SVC[engines/sport.ts + wellness.ts<br/>canAccessSpace]
  SVC --> UI[Module Sport : widgets B3-03, calendrier, stats]
  SVC --> GWAY[Agent Gateway : outils sport.read]
  GWAY --> COACH[Coach sportif IA]
  AD -. repli .-> IMP[Import FIT/CSV manuel]
```
Principes :
1. **Le module Sport fonctionne sans IA** : il lit uniquement `sport_*`/`wellness_*`. Le coach appelle **les mêmes services** (`sport.read`), jamais Garmin directement.
2. **Un seul connecteur** : l'adaptateur est une *interface* (`GarminSource`) avec deux implémentations possibles : (a) client MCP vers le serveur existant, (b) appel HTTP du service `garmin-sync` de Garminia. Choix selon la réponse à la section 2. Pas de seconde instance de `python-garminconnect`.
3. **Intégration configurée par l'UI** comme les autres (entrée `garmin` dans `integrations/catalog.ts`, URL du MCP + secret éventuel dans le coffre, écriture seule).
4. **Synchronisation** : tâche planifiée (ex. toutes les 30–60 min + à la demande), fenêtre glissante de 7 jours pour le bien-être et 30 jours pour les activités (comme Garminia), `upsert` par clé naturelle `(user_space, date)` / `(source, activity_id)`, déduplication multi-sources conservée.
5. **Fraîcheur** : champ `fetched_at` et `source_date` par jeu ; l'UI affiche « non confirmé » si > N heures (même logique que B3-01b « freshness not confirmed »). État de ressource `unknown` ≠ `offline` (règle Squale).
6. **Résilience** : intégration en échec = module Sport en lecture du dernier état connu + bandeau, jamais d'erreur bloquante ; backoff exponentiel ; plafond de requêtes pour ne pas déclencher les protections Garmin.
7. **Données de santé** : espace **privé** par défaut (propriétaire seul) ; partage au foyer = décision explicite de la personne (D-10). Chiffrement au repos à arbitrer (08).
8. **Restrictions/risques [H]** : API non officielle, pas de garantie ; conditions de service Garmin à relire (je n'ai pas pu établir si l'usage viole leurs CGU) ; risque de blocage anti-bot ; usage strictement personnel, pas de redistribution.

## 4. Coach sportif — contrat de données
Outils exposés à l'agent (lecture seule en V1) : `sport.recent_activities(days)`, `wellness.daily(from,to)`, `sport.load_ratio()`, `calendar.upcoming(sport)`. **Écriture** (plan d'entraînement) = *proposition* que l'humain valide ; seule la création d'événements calendrier (niveau 1/2) est envisageable en V2.
