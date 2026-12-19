#!/usr/bin/env node
// Packs the B3-05 recette: before|after comparisons, realistic-infrastructure scenes, empty installation, page matrix, performance, report, SHA-256.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, relative, resolve } from "node:path";
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const OUT = resolve(arg("--out")); const BREV = arg("--before-rev"); const D = (n) => join(OUT, n);
const txt = (f, d) => (f && existsSync(f) ? readFileSync(f, "utf8").trim() : d);
const git = (a) => { try { return execFileSync("git", a, { encoding: "utf8" }).trim(); } catch { return "unknown"; } };
const rev = git(["rev-parse", "--short", "HEAD"]); const dirty = git(["status", "--porcelain"]) ? " (+ modifications non commitées)" : "";
const NAME = "Squale-B3-05-recette-visuelle-v1"; const ROOT = join(OUT, NAME);
rmSync(ROOT, { recursive: true, force: true }); mkdirSync(join(ROOT, "comparatifs"), { recursive: true });
const pagesDir = readdirSync(D("pages"), { withFileTypes: true }).find((d) => d.isDirectory())?.name;
for (const [src, dst] of [["home-before", "avant-accueil"], ["home-after", "apres-accueil"], ["cockpit-before", "avant-cockpit"], ["cockpit-after", "apres-cockpit"], ["infra-before", "avant-infrastructure"], ["infra-after", "apres-infrastructure"]]) cpSync(D(src), join(ROOT, dst), { recursive: true });
cpSync(join(D("b305"), "scenes"), join(ROOT, "infrastructure-realiste"), { recursive: true });
cpSync(join(D("b305-vide"), "scenes"), join(ROOT, "installation-vide"), { recursive: true });
cpSync(join(D("pages"), pagesDir), join(ROOT, "captures-pages-et-etats"), { recursive: true });
if (existsSync(D("perf-b305.json"))) cpSync(D("perf-b305.json"), join(ROOT, "mesures-performance.json"));
const pairs = [];
const pair = (b, a, prefix) => { for (const f of readdirSync(D(b)).filter((x) => x.endsWith(".png")).sort()) { if (!existsSync(join(D(a), f))) continue; const o = join(ROOT, "comparatifs", `${prefix}-${f}`);
  execFileSync("convert", [join(D(b), f), "-resize", "1000x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", `AVANT (${BREV})`, "(", join(D(a), f), "-resize", "1000x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", `APRÈS (${rev})`, ")", "-background", "#999", "-gravity", "north", "+append", o]); pairs.push(`${prefix}-${f}`); } };
pair("home-before", "home-after", "accueil"); pair("cockpit-before", "cockpit-after", "cockpit"); pair("infra-before", "infra-after", "infra");
const walk = (d, base = d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p)]; });
const rep = JSON.parse(readFileSync(D("b305/b305-report.json"), "utf8")), repE = JSON.parse(readFileSync(D("b305-vide/b305-report.json"), "utf8"));
const bad = (o) => o.filter((x) => x.overflowPx > 0 || x.px > 0 || x.error);
const ov = (n) => JSON.parse(readFileSync(D(`${n}/overflow.json`), "utf8"));
const manifest = JSON.parse(readFileSync(join(D("pages"), pagesDir, "MANIFEST.json"), "utf8"));
const table = (r) => r.checks.map((c) => `| ${c.ok ? "✅" : "❌"} | ${c.name} | ${String(c.detail ?? "").replace(/\|/g, "/").slice(0, 160)} |`).join("\n");
const sc = walk(join(ROOT, "infrastructure-realiste")).filter((f) => f.endsWith(".png")); const grp = {}; for (const f of sc) (grp[f.split("/")[0]] ??= []).push(f);
const perf = existsSync(D("perf-b305.json")) ? JSON.parse(readFileSync(D("perf-b305.json"), "utf8")) : null;
const perfTxt = perf ? `Infrastructure synthétique réaliste (23 conteneurs, 5 machines, Proxmox + agent Docker + Prometheus simulés), conteneur de recette partagé : **ordre de grandeur, pas une mesure du serveur réel**.

- Repos 30 s : backend ${perf.idle.cpuPercentOfOneCore} % d’un cœur, ${perf.idle.rssMb} Mo de RAM.
- Rafale de ${perf.burst.requests} requêtes (4 lecteurs simultanés × ${perf.burst.requests / 4 / 12} tours × 12 routes de supervision, via le proxy Vite) en ${perf.burst.seconds} s : ${perf.burst.cpuPercentOfOneCore} % d’un cœur, ${perf.burst.rssMb} Mo de RAM.
- Requêtes réellement émises vers les sources pendant la rafale : ${JSON.stringify(perf.collectorRequests.duringBurst)} (caches partagés ; ${perf.collectorRequests.note}).

| Route | p50 (ms) | p95 (ms) |
|---|---|---|
${Object.entries(perf.latency).map(([r, v]) => `| \`${r}\` | ${v.p50} | ${v.p95} |`).join("\n")}` : "Mesures non disponibles.";
writeFileSync(join(ROOT, "INDEX.md"), `# Squale — recette visuelle B3-05 (Homelab : topologie, supervision approfondie) — v1

Commit \`${rev}\`${dirty} · référence « avant » : \`${BREV}\` (dernier état validé) · données **synthétiques** servies par le vrai backend (routes, authentification, filtrage des droits, WebSocket, événements) ; Proxmox, agent Docker et Prometheus sont des **simulateurs** locaux répondant aux vraies intégrations.

- \`comparatifs/\` (${pairs.length}) : AVANT | APRÈS sur le **même jeu de données historique** — \`accueil-*\`, \`cockpit-*\`, \`infra-*\` (Infrastructure et Services), 5 largeurs × 2 thèmes. Le jeu historique est petit (4 machines) : il montre l’évolution de l’interface, pas la nouvelle échelle.
- \`infrastructure-realiste/\` (${sc.length} captures) — infrastructure synthétique proche du volume réel (1 hyperviseur, 1 LXC Docker, 23 conteneurs en 7 piles Compose, domotique, PC, NAS arrêté volontairement) :
${Object.entries(grp).map(([d, f]) => `  - \`${d}/\` (${f.length})`).join("\n")}
- \`installation-vide/\` : installation neuve, aucune ressource découverte.
- \`captures-pages-et-etats/\` : matrice complète (${manifest.count} captures : toutes pages, modales, états, profils, bureau/téléphone, sombre/clair).
- \`mesures-performance.json\`, \`RAPPORT-RECETTE.md\`, \`SHA256SUMS\`.
`);
const status = `| Fonctionnalité | Implémentée | Testée en local | Qualifiée en CI | Validée sur l’infrastructure réelle |
|---|---|---|---|---|
| Topologie dynamique (hiérarchie, piles Compose, découverte avec validation, ajout/édition/masquage/archivage/groupe/maintenance/arrêt volontaire, doublons) | oui | oui (unitaires, E2E, recette) | voir « CI » | **non** |
| Graphe interactif + vue hiérarchique téléphone + fiche par ressource | oui | oui | voir « CI » | **non** |
| Historique Prometheus 1 h → 30 j, comparaison, fraîcheur réelle | oui | oui (simulateur Prometheus) | voir « CI » | **non** |
| Fiches Docker / Proxmox (détail conteneur, journaux masqués, espace récupérable, invités, stockages, sauvegardes, tâches) | oui | oui (simulateurs Proxmox et agent Docker) | voir « CI » | **non** |
| 9 widgets de supervision | oui | oui | voir « CI » | **non** |
| Permission « alertes des ressources autorisées » (désactivée par défaut), neutralité des textes | oui | oui | voir « CI » | **non** |
| Incidents généralisés, instances multiples de connecteurs, supervision indépendante | conception seule (\`docs/B3-05C-INCIDENTS.md\`) | — | — | — |
| Actions d’administration étendues, matrice de permissions | conception seule (\`docs/B3-05D-ADMINISTRATION.md\`) | — | — | — |`;
writeFileSync(join(ROOT, "RAPPORT-RECETTE.md"), `# Rapport de recette — B3-05 (point de contrôle B3-05b)

Commit \`${rev}\`${dirty} · « avant » \`${BREV}\` · ${new Date().toISOString()}

## Contrôles automatiques — infrastructure réaliste (${rep.checks.filter((c) => c.ok).length}/${rep.checks.length})
| | Contrôle | Détail |
|---|---|---|
${table(rep)}

Scénarios non exécutés : ${rep.missing.length ? rep.missing.map((m) => `${m.what} (${m.why})`).join(" ; ") : "aucun"}.

## Contrôles — installation vide (${repE.checks.filter((c) => c.ok).length}/${repE.checks.length})
${table(repE)}

## Débordement horizontal
- Infrastructure réaliste : ${bad(rep.overflow).length} en défaut sur ${rep.overflow.length} mesures ; installation vide : ${bad(repE.overflow).length} sur ${repE.overflow.length}.
- Comparatifs : accueil avant ${bad(ov("home-before")).length}/${ov("home-before").length}, après ${bad(ov("home-after")).length}/${ov("home-after").length} ; cockpit avant ${bad(ov("cockpit-before")).length}/${ov("cockpit-before").length}, après ${bad(ov("cockpit-after")).length}/${ov("cockpit-after").length} ; infrastructure/services avant ${bad(ov("infra-before")).length}/${ov("infra-before").length}, après ${bad(ov("infra-after")).length}/${ov("infra-after").length}.

## Résultats des tests
${txt(arg("--tests-file"), "Non renseigné.")}

## CI distante sur le commit final
${txt(arg("--ci-file"), "Non renseignée.")}

## Fonctionnalités réellement disponibles — distinction des niveaux de qualification
${status}

Rien de ce qui touche l’infrastructure réelle (noms, adresses, ressources, volumes, sources Proxmox/Docker/Prometheus) n’est qualifié : les anomalies dépendantes de l’infrastructure ne sont **pas** considérées comme définitivement résolues.

## Performance
${perfTxt}

## Limites connues
- Chromium (Playwright) uniquement ; pas de Safari/iOS réel.
- Données synthétiques ; Proxmox, agent Docker et Prometheus sont simulés : les formes de réponse suivent la documentation des API, pas une instance testée.
- Le glisser-déposer libre des nœuds du graphe n’est pas livré (le champ de placement existe) ; pas de widgets dédiés « services favoris » ni « incidents » (couverts par services critiques / alertes ; incidents = B3-05c, conception).
- AdGuard, Uptime Kuma, certificats : non simulés dans cette recette, les widgets correspondants montrent donc leur mode dégradé (« indisponible »).
- Le nombre de redémarrages d’un conteneur n’est lu qu’à l’ouverture de sa fiche.
- Performance : les routes \`/containers/usage\` (estimation d’espace Docker) et \`/containers/:id/detail\` ne sont pas mutualisées par un cache partagé — chaque ouverture de fiche interroge l’agent Docker (200 requêtes agent pour 200 lectures pendant la rafale) ; à corriger au prochain lot (cache court + déduplication des requêtes en vol), sans incidence tant que peu de fiches sont ouvertes en même temps.
- Mesures de performance : conteneur partagé, via le proxy de développement, indicatives.

## Procédure de recette sur l’infrastructure réelle (à exécuter par le PO, sans rien provoquer)
1. Démarrer l’instance de recette sans toucher aux services existants ; renseigner Proxmox en lecture seule, l’agent Docker et Prometheus.
2. Administration → Infrastructure → « Découvrir » : vérifier que les machines, le LXC, les piles et les conteneurs proposés correspondent à l’existant ; valider, renommer, regrouper ; traiter le doublon LXC/hôte Docker éventuel avec « Fusionner ».
3. Marquer le NAS « arrêté volontairement » : il ne doit produire aucune alerte ni apparaître comme panne.
4. Ouvrir chaque fiche (hyperviseur, hôte Docker, un conteneur) : comparer CPU/RAM/disque aux outils habituels (Proxmox, Portainer, Grafana) et noter tout écart.
5. Vérifier les historiques sur 1 h / 24 h / 7 j contre Grafana ; une courbe absente doit être marquée « sans donnée », jamais lissée.
6. Créer un compte restreint avec une seule ressource ; vérifier côté interface ET en appelant les routes (403/404) qu’aucune autre ressource n’apparaît, avec et sans la permission « alertes des ressources autorisées ».
7. Sans provoquer de panne : utiliser le mode maintenance planifiée sur une ressource non critique et constater l’absence d’alerte.
8. Mesurer la consommation CPU/RAM du backend (\`docker stats\`) sur 24 h et la comparer au tableau de performance.
`);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ name: NAME, commit: rev, beforeRev: BREV, generatedAt: new Date().toISOString(), comparatifs: pairs.length, scenes: sc.length, pagesCaptures: manifest.count, checks: { realistic: { ok: rep.checks.filter((c) => c.ok).length, total: rep.checks.length }, empty: { ok: repE.checks.filter((c) => c.ok).length, total: repE.checks.length } } }, null, 1));
writeFileSync(join(ROOT, "SHA256SUMS"), walk(ROOT).filter((f) => f !== "SHA256SUMS").map((f) => `${createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex")}  ${f}`).join("\n") + "\n");
const zip = join(OUT, `${NAME}.zip`); rmSync(zip, { force: true }); execFileSync("zip", ["-qr", zip, NAME], { cwd: OUT });
const z = createHash("sha256").update(readFileSync(zip)).digest("hex"); writeFileSync(`${zip}.sha256`, `${z}  ${NAME}.zip\n`);
console.log(JSON.stringify({ zip, bytes: statSync(zip).size, sha256: z, comparatifs: pairs.length, scenes: sc.length }, null, 1));
