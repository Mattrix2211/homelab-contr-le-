# Master Dashboard — baseline et qualification L0-B

État documentaire au 26 novembre 2026. Dépôt privé audité en lecture : `Mattrix2211/homelab-contr-le-`. Source locale de travail : snapshot isolé, **pas checkout Git** ; aucune affirmation d'état clean/dirty d'un checkout utilisateur. Aucun secret ni donnée de production utilisés. Documentation existante README, CLAUDE, docs/SPEC et docs/ARCHITECTURE et les neuf Markdown du ZIP lus ; docs/v2 absent des références distantes observées. Les liens vers conversations de la SPEC ne remplacent pas un contenu accessible.

## Références et consolidation

| Référence | Commit |
|---|---|
| main | e748195bc9c2ead2a0041ed8457d94668df99dfd |
| claude/homelab-control-center-fmz01l | a1a9ae87c689ee7fd372c90b2542006665bca77e |
| Ancêtre commun | 52ff85dcfec84f0a30712822b2568bd2919041c1 |

Développement : 6 commits en avance et 1 en retard. Arbres de main et de l'ancêtre commun identiques : `0c588a95ddbc7eaead15e3f33d51ae36e8f69b6f` ; le commit main divergent ne porte pas de contenu exclusif à ces références. Cela autorise une proposition de consolidation sans abandon fonctionnel, pas une fusion déjà faite.

| Commit développement | Apport à préserver |
|---|---|
| 55206374a2e9954effc06d52f07640bccbe371d4 | Détection statistique d'anomalies |
| 5053c369466140878fcd529c0a9157d4d0e1a2e5 | Docker/LF, cookieSecure false et trust proxy ; sécurité à réexaminer |
| 0e32670cf368352deb9cacb9863e4b759ab52f65 | Labels Prometheus configurables |
| 6dd6ddc35d84774238836e234ce0e7666cd94de9 | Cockpit et fallback Prometheus |
| 397db6d95df1e8fb38ad5360112da3837f47d5ce | Motifs d'indisponibilité |
| a1a9ae87c689ee7fd372c90b2542006665bca77e | Français, Settings et migration 003 |

Proposition après PO : vérifier à nouveau refs et version déployée ; créer develop/master-dashboard à partir de la baseline retenue ; intégrer l'historique de main sans réécriture si nécessaire ; vérifier diff et suites puis PR revue. Aucune création, fusion, push, suppression ou renommage exécuté. Renommer le dépôt existant, jamais recréer/importer un nouveau dépôt ; relever IDs, tags, branches et consommateurs avant/après. Redirections GitHub ne dispensent pas de vérifier remotes, badges, CI, webhooks et chemins images.

## Structure et routes

Backend Express/TypeScript : routes, middleware auth, db/repo et migrations SQL, engines monitoring/actions/anomaly/automation/backups/updates, integrations et WebSocket. Frontend React/TypeScript/Vite : AppShell et pages Cockpit, Infrastructure, Services, Network, Storage, Monitoring, HomeAssistant, Events, Administration, Settings et Login. CSS/tokens internes ; TanStack Query et Router 6. Inventaire exact des fichiers et blob IDs dans [manifeste](preuves/source-manifest.json).

Familles de routes relevées dans [index.ts](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/index.ts) : auth, hosts, containers, services, metrics, events, search, links, config, quickActions, backups, updates, anomalies, automation, notifications, preferences, proxmox, truenas, homeassistant, network, frigate, uptimeKuma. Lire les fichiers [routes](https://github.com/Mattrix2211/homelab-contr-le-/blob/a1a9ae87c689ee7fd372c90b2542006665bca77e/backend/src/routes) pour méthodes/contrats. Les routes techniques ne sont pas une API métier typée complète ; types TS backend/frontend existent mais validation et partage de schéma restent à unifier.

## Matrice runtime

| Runtime | better-sqlite3 11.10.0 | Résultat / décision |
|---|---|---|
| Node 20, image Docker actuelle | Compatibilité historique attendue, non testée ici | Node 20 hors maintenance au 26 novembre 2026 ; ne pas retenir comme cible familiale |
| Node 22.23.5 Windows x64 ABI 127 | Binaire natif chargé ; SQLite 3.49.2 | **11 contrôles réussis** ; candidat prioritaire conservant dépendance |
| Node 24.19.0 Windows ABI 137 | Pas de prébuild obtenu ; fallback compilateur C++ Visual Studio indisponible | Échec réel ; pas preuve d'incompatibilité universelle ni motif de migration SQLite |
| Node 22 Linux/Docker | À qualifier sur image exacte (libc, architecture, volumes) | Non exécuté dans cet environnement |

Sources de maintenance/compatibilité : [calendrier Node officiel](https://github.com/nodejs/Release#release-schedule), [better-sqlite3 11.10.0](https://github.com/WiseLibs/better-sqlite3/releases/tag/v11.10.0), [installation](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/troubleshooting.md). Node 22 en maintenance jusqu'au 30 avril 2027 selon calendrier ; prévoir qualification du successeur avant cette échéance. La plage package engines >=20 ne garantit ni maintenance ni disponibilité des binaires natifs. Archive Node 22 officielle contrôlée SHA-256 : `4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3`.

## Essais réellement exécutés

| Essai | Résultat | Limite |
|---|---|---|
| npm ci --ignore-scripts backend/frontend | Réussi dans copie isolée | Ne qualifie pas l'addon natif |
| npm run typecheck, npm run build backend/frontend | Réussis sous Node 24, le 25 novembre | Pas de serveur lancé, pas d'E2E |
| Bundle frontend Vite 5.4.21 | Réussi, 120 modules | Pas de preuve accessibilité/mobile |
| Chargement natif sous Node 22 | Réussi le 26 novembre | Windows x64 seulement |
| Migrations 001/002/003 et rejeu | Réussis sur base fictive vierge | Pas migration d'une copie de production |
| Utilisateur/préférences, FK et rollback transaction | Réussis | Périmètre DB, pas autorisation HTTP |
| Backup API en WAL et persistance nouveau processus | Réussis | Pas simulation crash/disque plein |
| Restauration autre fichier, integrity_check, FK, contenu | Réussis | Sauvegarde DB seule non chiffrée |

Preuve brute : [qualification-results.json](preuves/qualification-results.json). Harness : [qualify-sqlite.mjs](preuves/qualify-sqlite.mjs). Il charge le client DB compilé du commit audité et copie les migrations SQL comme le packaging Docker. Onze assertions réussies, sans modification du code métier. Aucun échec neutralisé pour obtenir ce résultat.

## Non exécuté et causes

- Linux/Docker : commande Docker et installation standard non détectées ; `wsl --list --quiet` renvoie Wsl/E_ACCESSDENIED. Accès WSL indisponible au processus ; cela ne prouve pas l'absence de toute installation Linux.
- Démarrage HTTP complet, intégrations réelles, WS/session et E2E : pas d'instance isolée complète configurée ; pas de contact production.
- Suites BonApp : sources/tests inspectés, dépendances et environnement non installés pour exécution ; couverture repérée non validée.
- Restauration complète chiffrée avec clés et moteurs, upgrade sur données historiques, crash/disque plein, charge cible, accessibilité et POC : dispositifs/instances non disponibles ou pas encore implémentés.
- CI Homelab : aucun workflow ni run relevé ; pas de script test applicatif dans les manifests audités. Typecheck/build ne remplacent pas des tests.

## Reproduction proposée

Prérequis : copie du commit a1a9ae8 dans work/l0b/baseline, aucun .env réel, Node 22 qualifié avec npm sur PATH, dépendances verrouillées, réseau de téléchargement seulement. Depuis chaque dossier backend/frontend : `npm ci --ignore-scripts`, `npm run typecheck`, `npm run build`. Dans backend : `npm rebuild better-sqlite3` avec le même Node 22 ; vérifier code retour et chargement. Depuis la racine de travail : `node work/l0b/qualify-sqlite.mjs`. Le harness livré doit être copié à ce chemin ; il écrit uniquement des fixtures sous work/l0b et son JSON de résultats. Les lockfiles du snapshot ont été re-sérialisés JSON ; comparer leur contenu au commit, pas leurs octets seuls.

Pour Linux, répéter dans un conteneur jetable Node 22 à digest fixé, sans socket hôte et sans volumes réels, avec volume fixture dédié. Ne pas réutiliser node_modules Windows. Conserver versions OS/libc/CPU, logs et résultats ; tester HTTP avec connecteurs simulés ensuite. Ces commandes sont un protocole proposé, non une exécution Linux déclarée.
