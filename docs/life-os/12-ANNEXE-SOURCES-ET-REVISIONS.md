# 12 — Annexe : sources, révisions et méthode

## Révisions étudiées (SHA complets)
| Projet | Révision | Date | Mode de lecture |
|---|---|---|---|
| Squale (`develop/master-dashboard`) | 4ff93c83479782d5aed06870f6eaf813cd3526fc | 2026-11-30 | worktree lecture seule |
| homelab-contr-le- `main` | e748195bc9c2ead2a0041ed8457d94668df99dfd | 2026-09-19 | clone de session |
| GarminIA- | 98a20556e9a241a55f4514420b728cf0b00d1ee4 | 2026-04-30 | clone shallow |
| Stability (branche par défaut, **première analyse, révision erronée**) | 4cf0b8184d863662a5fbed17f7426fda5e24fdec | 2026-12-14 | clone sans blobs (8 fichiers) |
| **Stability `evaluation/lot-6`** (révision à examiner, indiquée par le PO) | **e58fc132957c8ac94f5e4e3270d70db355a6b772** | 2026-12-18 | worktree lecture seule (757 fichiers) ; seuls code 3D, démonstration fictive et documents de provenance lus |
| LOTUSim-Unity-modules (source du maillage, d'après Stability) | 8d8d87890ed5f8a4b8f3bcba3b6750c397162101 | n/a | **non cloné** ; SHA-256 du `frigate.dae` : 8d178343bb8f952c24bbe40e3f7cb04a0421194b92be3ab6ce25f6532fed4300 |
| Squale `develop/master-dashboard` (dépôt du dossier) | 7770ec82eaec4f2562ce8a93fa609d2fbae54ba7 | 2026-12-18 | 1ᵉʳ commit documentaire |
| design-system (MK) | 78060c534802ae4b4995da38533f0efefee58509 | 2026-07-05 | clone sans blobs |
| Matrix | 5fa381c864b5529a8b6d3607fd4add4738923675 | 2026-12-16 | **liste racine uniquement** ; contenu professionnel non lu (séparation Marine) |
| openclaw/openclaw | 790330522ba3b315d68422b6f4fc753774551b19 | 2026-12-19 | clone shallow |
| paperclipai/paperclip | a0097ad84bdc4b253a6da83603151ca5745113ba | 2026-12-18 | clone shallow |
| eliautobot/my-virtual-office | 247e6b8d2efcb058c01211f453fb5285f8cdce66 | 2026-12-17 | clone shallow |
| IVibeStuff/agent-office | 60ebc8258b5ae7f782d667ffe3aad128fdcffe85 | 2026-10-30 | clone shallow |
| azukaar/plurality | 4d3a3bd0170e9926e7e266747740d9dd3422e92a | 2026-07-01 | clone shallow |
| iNATS/tiny-office | 932c0cd1d3e2a6aad8b558ee2a359c10d532f7ad | 2026-11-10 | clone shallow |
| cyberjunky/python-garminconnect | 453af06231796c7b8c170a34d85a36e5d77f6b14 | 2026-12-06 | clone shallow |
| n8n-io/n8n | fbaff53dde9abbe6711bcdebb6207b5065e2082a | 2026-12-18 | clone sans blobs (arborescence, LICENSE, README) |
Dates = date du dernier commit du clone (la date de OpenClaw dépasse le jour de rédaction : fuseau horaire de l'auteur du commit).

## Sources web officielles Anthropic (lues le 2026-12-19, HTTP 200)
- https://code.claude.com/docs/en/legal-and-compliance (non datée)
- https://support.claude.com/ — article 15036540 « Use the Claude Agent SDK with your Claude plan » (en-tête 30 oct. 2026 ; notes du 7 oct. 2026 et du 15 juin 2026)
- https://code.claude.com/docs/en/headless · /github-actions · /authentication (non datées)
- Conditions grand public (en vigueur 8 oct. 2025)
## OpenAI (pages officielles **inaccessibles** depuis la session : ENOTFOUND)
Extraits de recherche web uniquement (Codex auth, CI/CD auth, CLI reference, centre d'aide) → **[H]**, à relire (D-18).
## Plurality — cadence
Dernier commit 2026-07-01 ; 243 commits depuis 2025-03 (historique approfondi à 300).
## Sources web (consultées 2026-12-18)
- Anthropic, restrictions d'usage des jetons d'abonnement (sources secondaires) : [The Register](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access/), [AI Hackers](https://aihackers.net/posts/anthropic-claude-code-oauth-policy-feb-2026/), [Zylos](https://zylos.ai/research/2026-07-13-subscription-auth-boundaries-official-cli-agent-automation/). Page officielle à relire : `code.claude.com/docs/en/legal-and-compliance`.
- OpenAI, authentification Codex : [Authentication](https://developers.openai.com/codex/auth), [CI/CD](https://developers.openai.com/codex/auth/ci-cd-auth).
- Garmin non officiel : [python-garminconnect](https://github.com/cyberjunky/python-garminconnect).

## Ce qui n'a PAS été fait
Complément du 2026-12-19 : pages OpenAI officielles non lues ; performances 3D GPU/mobile non mesurées (seules mesures de Stability : rendu logiciel) ; archive `Fregate-LOTUSim.zip` du PO non disponible ; le maillage n'a pas été ouvert ni comparé ; aucun code de Stability exécuté ; MCP Garmin toujours injoignable depuis la session.

Aucun projet externe exécuté ou installé ; aucun `npm install`/test de Squale lancé ; MCP Garmin non joignable ; advisories/CVE non consultés ; texte intégral de la Sustainable Use License non relu ; sandbox de Plurality non vérifiée ; modèle FREMM introuvable ; aucune consommation mesurée ; aucun outil Strava/Garmin appelé (aucune donnée personnelle lue).

## Comptages (reproductibles)
`git ls-files | wc -l`, `find . -name '*.test.ts' | wc -l`, `grep -c "^  (it|test)(" tests/*.test.ts` (≈283 pour Squale), `du -sh` sur clones shallow.
