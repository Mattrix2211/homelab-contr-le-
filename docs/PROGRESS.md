# Master Dashboard — suivi d'avancement

Unique fichier de suivi (état réel, pas d'estimation en %). Dernière mise à jour : 2026-11-27.

## Terminé
- L0, L0-B (documentation), L1-A (baseline Git/tests/CI) — acceptés.
- **L1-B (partie 1)** — autorisation technique par ressource : migration `004_authz.sql`
  (`users.tech_scope`, `resource_grants`), `engines/authz.ts`, filtrage hosts/services/containers/recherche,
  routeurs techniques sans modèle par ressource fermés aux comptes « restreints », événements/alertes/actions
  rapides fermés aux restreints.
- WebSocket : snapshot filtré **par utilisateur**, session revalidée à chaque envoi, fermeture immédiate sur
  logout / révocation / changement de rôle ou de périmètre / suppression.
- Admin : édition du périmètre (UI « Accès »), déconnexion forcée d'un compte, création de comptes restreints par défaut,
  actions auditées (`user.create|role|scope|delete|revoke-sessions`).
- Suppression d'utilisateur corrigée (préférences, grants ; règles d'automatisation de l'auteur désactivées).
- Automatisations : identité fixe `operator` (plus jamais `admin`).
- Notifications : un test/envoi Discord non-2xx est une erreur (plus de faux succès).
- Frontend : cache TanStack vidé à login/logout/401 (plus de données d'un autre compte).

## Qualification (réellement exécutée, environnement Linux cloud)
- `npm run qualify` : lint, typecheck, build OK ; vitest 32/32 (dont `tests/authz.test.ts` : 11 cas
  périmètres, IDs devinés, WS multi-utilisateurs, révocation, FK, notifications, automation).
- E2E Chromium 2/2 (avec `executablePath` Chromium du conteneur).
- Tout est testé sur connecteurs simulés ; aucune intégration réelle requalifiée.

## En cours / Prochaines tâches (ordre)
1. L1-B partie 2 : « états d'intégration potentiellement trompeurs » (distinguer erreur connecteur vs panne
   confirmée avant déclenchement d'automatisation — recoupe L1-G) ; périmètre par ressource pour Proxmox/TrueNAS/HA.
2. L1-C : coffre de secrets chiffré (clés versionnées), politique réseau sortante (SSRF, redirects, TLS), config des
   intégrations depuis l'UI avec test réel.
3. L1-D : agent technique isolé, backend sans socket Docker.
4. Incrément 1 : navigation modulaire, thème clair/sombre/système + accent, accueil à widgets, plusieurs foyers.
5. Incrément 2 : qualification ciblée Actual Budget, puis finances.

## Blocages
Aucun.

## Risques résiduels
- Backend toujours monté sur `/var/run/docker.sock` en lecture/écriture (L1-D).
- Secrets encore en variables d'environnement, non chiffrés (L1-C).
- `users.tech_scope='all'` conservé pour les comptes existants (compat) : à réviser par le PO.
- Un admin serveur reste tout-puissant (limite inhérente, à documenter dans `docs/v2/13-Menaces.md`).
- Version déployée inconnue ; migration 004 additive, sauvegarder la base avant déploiement.

## Derniers commits significatifs
- `b9df4a8` feat(L1-B): per-resource technical scopes, session revocation, scoped WebSocket
