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
const NAME = "Squale-B3-05-recette-visuelle-v2"; const ROOT = join(OUT, NAME);
rmSync(ROOT, { recursive: true, force: true }); mkdirSync(join(ROOT, "comparatifs"), { recursive: true });
const pagesDir = readdirSync(D("pages"), { withFileTypes: true }).find((d) => d.isDirectory())?.name;
for (const [src, dst] of [["home-before", "avant-accueil"], ["home-after", "apres-accueil"], ["cockpit-before", "avant-cockpit"], ["cockpit-after", "apres-cockpit"], ["infra-before", "avant-infrastructure"], ["infra-after", "apres-infrastructure"]]) cpSync(D(src), join(ROOT, dst), { recursive: true });
cpSync(join(D("b305"), "scenes"), join(ROOT, "infrastructure-realiste"), { recursive: true });
cpSync(join(D("b305-vide"), "scenes"), join(ROOT, "installation-vide"), { recursive: true });
cpSync(join(D("b305-ext"), "scenes"), join(ROOT, "lots-L1-a-L5"), { recursive: true });
if (existsSync(D("b305-large"))) cpSync(D("b305-large"), join(ROOT, "grande-infrastructure"), { recursive: true });
if (existsSync(D("perf-b305-before.json"))) cpSync(D("perf-b305-before.json"), join(ROOT, "mesures-performance-avant.json"));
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
const ext = JSON.parse(readFileSync(D("b305-ext/b305-report.json"), "utf8")); const extSc = walk(join(ROOT, "lots-L1-a-L5")).filter((f) => f.endsWith(".png")); const extGrp = {}; for (const f of extSc) (extGrp[f.split("/")[0]] ??= []).push(f);
const large = existsSync(D("b305-large/large.json")) ? JSON.parse(readFileSync(D("b305-large/large.json"), "utf8")) : null;
const perfB = existsSync(D("perf-b305-before.json")) ? JSON.parse(readFileSync(D("perf-b305-before.json"), "utf8")) : null;
const perfCmp = perf && perfB ? `| Mesure (rafale de ${perf.burst.requests} requêtes, 4 lecteurs simultanés) | Avant (archive v1) | Après |
|---|---|---|
| Requêtes réellement émises vers l’agent Docker | ${perfB.collectorRequests.duringBurst.agent} | ${perf.collectorRequests.duringBurst.agent} |
| … vers Proxmox | ${perfB.collectorRequests.duringBurst.proxmox} | ${perf.collectorRequests.duringBurst.proxmox} |
| … vers Prometheus | ${perfB.collectorRequests.duringBurst.prometheus} | ${perf.collectorRequests.duringBurst.prometheus} |
| CPU backend pendant la rafale (% d’un cœur) | ${perfB.burst.cpuPercentOfOneCore} | ${perf.burst.cpuPercentOfOneCore} |
| RAM backend (Mo), repos / rafale | ${perfB.idle.rssMb} / ${perfB.burst.rssMb} | ${perf.idle.rssMb} / ${perf.burst.rssMb} |
| \`/containers/usage\` p50 / p95 (ms) | ${perfB.latency["/containers/usage"].p50} / ${perfB.latency["/containers/usage"].p95} | ${perf.latency["/containers/usage"].p50} / ${perf.latency["/containers/usage"].p95} |
| \`/containers/:id/detail\` p50 / p95 (ms) | ${perfB.latency["/containers/c-frigate/detail"].p50} / ${perfB.latency["/containers/c-frigate/detail"].p95} | ${perf.latency["/containers/c-frigate/detail"].p50} / ${perf.latency["/containers/c-frigate/detail"].p95} |

« Avant » = les mêmes 1 200 requêtes sur l’état livré dans l’archive v1 (sans cache partagé pour l’usage Docker et le détail de conteneur). Conteneur de recette partagé, proxy de développement : ordre de grandeur, pas une mesure du serveur réel.` : "Comparaison avant / après non disponible.";
const largeTxt = large ? `Infrastructure synthétique de **${large.nodes} ressources** (${large.accepted} acceptées : 6 machines supplémentaires, 40 piles, 480 conteneurs) : premier affichage du graphe **${large.firstPaintMs} ms**, ${large.cardsInDom} cartes dans le DOM à l’ouverture (piles et machines saines repliées), tas JavaScript ${large.jsHeapMB} Mo, recherche + centrage ${large.searchMs} ms, téléphone ${large.phoneMs} ms, débordement horizontal ${large.phoneOverflowPx} px. Lisibilité : voir \`grande-infrastructure/\` (limite notée plus bas).` : "Non mesurée.";
writeFileSync(join(ROOT, "INDEX.md"), `# Squale — recette visuelle B3-05 (Homelab) — v2 : topologie moderne, incidents, administration

Commit \`${rev}\`${dirty} · données **synthétiques** servies par le vrai backend (routes, authentification, filtrage des droits, WebSocket, événements) ; Proxmox, agent Docker, Prometheus et **deux instances Uptime Kuma** sont des simulateurs locaux répondant aux vraies intégrations. Les actions d’administration n’ont été exercées que sur des ressources synthétiques jetables de cette instance de recette.

- \`lots-L1-a-L5/\` (${extSc.length} captures) — **nouveau** : ${Object.entries(extGrp).map(([d, f]) => `\`${d}/\` (${f.length})`).join(", ")}.
- \`grande-infrastructure/\` — ~570 ressources synthétiques (lisibilité et performance de la topologie).
- \`comparatifs/\` (${pairs.length}) : AVANT | APRÈS sur le jeu historique de l’archive v1.
- \`infrastructure-realiste/\` (${sc.length} captures) — scènes de l’archive v1 rejouées sur le code actuel : ${Object.entries(grp).map(([d, f]) => `${d} (${f.length})`).join(", ")}.
- \`installation-vide/\`, \`captures-pages-et-etats/\` (${manifest.count} captures : pages, modales, états, profils, bureau/téléphone, sombre/clair), \`mesures-performance.json\`, \`mesures-performance-avant.json\`, \`RAPPORT-RECETTE.md\`, \`SHA256SUMS\`.
`);
const status = `| Fonctionnalité | Implémentée | Testée en local | Qualifiée en CI | Validée sur l’infrastructure réelle |
|---|---|---|---|---|
| Métriques : unités IEC, simulateur Prometheus crédible, tests de cohérence | oui | oui | voir « CI » | **non** |
| Cache partagé \`/containers/usage\` et \`/:id/detail\` (sans fuite entre comptes) | oui | oui (tests de routes, mesure avant/après) | voir « CI » | **non** |
| Cockpit : arrêt volontaire séparé, jamais de « 0/12 » inconnu, bande compacte | oui | oui | voir « CI » | **non** |
| Topologie interactive (React Flow), filtres, propagation, recherche, plein écran, repli, positions mémorisées | oui | oui | voir « CI » | **non** |
| Fiche pleine page par nature de ressource | oui | oui | voir « CI » | **non** |
| Incidents groupés, cause probable (hypothèse), ressources impactées non mesurables, acquittement, une notification par incident | oui | oui (unitaires, E2E, recette synthétique) | voir « CI » | **non** |
| Uptime Kuma à plusieurs instances, vue interne / indépendante, désaccord de sondes, disponibilité | oui | oui (2 instances simulées) | voir « CI » | **non** — la lecture HTTP réelle de \`/metrics\` n’a été exercée que contre le simulateur |
| Centre d’administration, protections obligatoires/personnalisées, permissions dédiées, actions Proxmox désactivées par défaut, historique des changements | oui | oui | voir « CI » | **non** |
| Widgets incidents, sources de mesure, services favoris | oui | oui | voir « CI » | **non** |
| Prévision de saturation disque, classement des consommateurs, découverte réseau active | non (étudiés, voir \`docs/B3-05D-ADMINISTRATION.md\`) | — | — | — |`;
writeFileSync(join(ROOT, "RAPPORT-RECETTE.md"), `# Rapport de recette — B3-05 (L1 → L5), point de contrôle Homelab

Commit \`${rev}\`${dirty} · ${new Date().toISOString()}

## Contrôles automatiques — lots L1 à L5 (${ext.checks.filter((c) => c.ok).length}/${ext.checks.length})
| | Contrôle | Détail |
|---|---|---|
${table(ext)}

Scénarios non exécutés : ${ext.missing.length ? ext.missing.map((m) => `${m.what} (${m.why})`).join(" ; ") : "aucun"}.

## Contrôles — scènes de l’archive v1 rejouées (${rep.checks.filter((c) => c.ok).length}/${rep.checks.length})
${table(rep)}

Scénarios non exécutés : ${rep.missing.length ? rep.missing.map((m) => `${m.what} (${m.why})`).join(" ; ") : "aucun"}.

## Contrôles — installation vide (${repE.checks.filter((c) => c.ok).length}/${repE.checks.length})
${table(repE)}

## Débordement horizontal
- Lots L1–L5 : ${bad(ext.overflow).length} en défaut sur ${ext.overflow.length} mesures ; scènes v1 : ${bad(rep.overflow).length}/${rep.overflow.length} ; installation vide : ${bad(repE.overflow).length}/${repE.overflow.length}.

## Résultats des tests
${txt(arg("--tests-file"), "Non renseigné.")}

## CI distante sur le commit final
${txt(arg("--ci-file"), "Non renseignée.")}

## Niveaux de qualification
${status}

Rien de ce qui touche l’infrastructure réelle (noms, adresses, ressources, sources Proxmox / Docker / Prometheus / Uptime Kuma / AdGuard) n’est qualifié : les anomalies dépendantes de l’infrastructure ne sont **pas** considérées comme résolues.

## Performance — avant / après
${perfCmp}

Latences de la rafale « après » :

${perfTxt}

### Grande infrastructure
${largeTxt}

## Projets étudiés, composants réutilisés, licences, développements évités
Détail complet : \`docs/B3-05E-REUTILISATION.md\` (étude du 2026-12-20).
- **Réutilisés** : @xyflow/react (MIT), @dagrejs/dagre (MIT), simple-icons (CC0-1.0), @mdi/js (Apache-2.0), Prometheus / node_exporter / cAdvisor et \`predict_linear\` (Apache-2.0, déjà chez le PO), Uptime Kuma (MIT, instances du PO), concepts d’Alertmanager (regroupement, inhibition, silences — modèle repris, produit non déployé).
- **Étudiés, non adoptés** : Netdata, Beszel, Glances, Grafana, Portainer/Dockge, Dozzle, diun/What’s Up Docker/Watchtower, Cytoscape.js, vis-network, D3, NetBox, Grafana OnCall/Keep, Gatus, Healthchecks.io, Apprise/ntfy, nmap/arp-scan/NetAlertX, Scrutiny, Backrest/Kopia/Borgmatic, intégrations Home Assistant/HACS (raison par projet dans le document). Les licences des **services** sont à reconfirmer avant toute adoption (aucune n’est adoptée) ; celles des bibliothèques adoptées ont été lues sur npm.
- **Développements évités** : moteur de glisser-déposer/zoom du graphe, placement automatique, collection de logos, moteur de séries temporelles, calcul de prévision, historique de disponibilité (Kuma), scanner réseau, agent de supervision supplémentaire. **Aucun conteneur ajouté** ; surcoût côté navigateur seulement.
- **Conservés en propre** : corrélation d’incidents par dépendance (nos relations d’hébergement), filtrage par permission de tout texte, protections contre l’arrêt de Squale.

## Limites restantes
- Chromium (Playwright) uniquement ; pas de Safari/iOS réel. Données synthétiques ; les simulateurs suivent la documentation des API, pas une instance testée (TrueNAS, wg-easy, Zigbee2MQTT, lecture Kuma réelle).
- Positions libres du graphe : enregistrées pour les administrateurs ; les autres comptes ne les modifient que le temps de la session.
- Très grande infrastructure : le graphe s’ouvre replié (piles, puis machines saines au-delà de 150 ressources) ; une branche en problème reste dépliée et ses cartes deviennent petites : utiliser les filtres « Problèmes » et la recherche.
- Les incidents sont des **hypothèses** tant que la racine n’est pas mesurée en panne ; les ressources impactées mais non mesurables sont listées à part et jamais déclarées en panne.
- Sans instance Uptime Kuma indépendante, la perte du LXC qui héberge Squale ne peut être signalée par personne (la page l’indique).
- Actions Proxmox : préparées, **désactivées par défaut** ; elles ne contournent jamais les droits du jeton Proxmox. Aucune suppression, purge, terminal ni accès Docker supplémentaire n’existe.
- Prévision de saturation, classement des consommateurs, découverte réseau active : non livrés (voir \`docs/B3-05D-ADMINISTRATION.md\` ; le scan actif demande un conteneur privilégié sur le réseau : coût et risque à valider avant).
- Les protections obligatoires sont calculées à partir des noms et de la topologie réels (conteneur de Squale et sa pile, proxy, DNS, LXC hébergeant Docker) : à vérifier en recette (onglet Protections).

## Mise à jour et retour arrière
1. Sauvegarder la base (Administration → Sauvegarde, ou copie du volume \`/data\`).
2. \`git fetch && git checkout develop/master-dashboard\` (jamais main), \`docker compose build && docker compose up -d\`. Les migrations 029, 030 et 031 s’appliquent seules au démarrage ; elles **ajoutent** des tables et une colonne, ne modifient aucune donnée existante.
3. Nouvelles variables facultatives (\`.env.example\`) : \`UPTIME_KUMA_LABEL/VANTAGE\`, \`UPTIME_KUMA_2_*\`, \`SQUALE_PROTECTED_CONTAINERS\`.
4. **Retour arrière** : arrêter Squale, restaurer la copie de la base de l’étape 1, \`git checkout\` du commit précédent, relancer. Les tables ajoutées sont ignorées par l’ancienne version ; la restauration de la base reste la voie sûre.
5. Comportements qui changent : la lecture des journaux devient une permission dédiée (conservée pour les comptes existants) ; les actions Proxmox sont désactivées jusqu’à activation par un administrateur.

## Procédure de recette sur l’infrastructure réelle (à exécuter avec le PO, sans rien provoquer)
1. Instance de recette séparée, sans toucher aux services existants ; Proxmox en lecture seule, agent Docker, Prometheus, les deux Uptime Kuma (interne, indépendante) et AdGuard renseignés.
2. Infrastructure → « Découvrir » : comparer avec l’existant, valider, renommer, regrouper ; ouvrir quelques fiches pleine page et comparer les mesures aux outils habituels (unités : Gio/Mio, cœurs, octets/s).
3. Incidents → Sources de mesure : les deux instances doivent apparaître avec la bonne vue (interne / indépendante). Sans provoquer de panne : planifier une maintenance sur une ressource non critique et constater l’absence d’incident.
4. Administration → Protections : vérifier que Squale, son agent Docker, le proxy, le DNS et le LXC hébergeant Docker sont listés comme obligatoires ; en ajouter une et vérifier le refus d’arrêt (409).
5. Permissions : créer un compte restreint et vérifier (interface ET routes) qu’il ne voit ni incidents détaillés, ni journaux sans permission, ni centre d’administration.
6. Ne tester une action d’administration (arrêt/redémarrage) que sur une ressource jetable créée pour l’occasion.
7. Mesurer CPU/RAM du backend sur 24 h (\`docker stats\`) et comparer au tableau de performance.
`);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ name: NAME, commit: rev, beforeRev: BREV, generatedAt: new Date().toISOString(), comparatifs: pairs.length, scenes: sc.length, pagesCaptures: manifest.count, checks: { realistic: { ok: rep.checks.filter((c) => c.ok).length, total: rep.checks.length }, empty: { ok: repE.checks.filter((c) => c.ok).length, total: repE.checks.length } } }, null, 1));
writeFileSync(join(ROOT, "SHA256SUMS"), walk(ROOT).filter((f) => f !== "SHA256SUMS").map((f) => `${createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex")}  ${f}`).join("\n") + "\n");
const zip = join(OUT, `${NAME}.zip`); rmSync(zip, { force: true }); execFileSync("zip", ["-qr", zip, NAME], { cwd: OUT });
const z = createHash("sha256").update(readFileSync(zip)).digest("hex"); writeFileSync(`${zip}.sha256`, `${z}  ${NAME}.zip\n`);
console.log(JSON.stringify({ zip, bytes: statSync(zip).size, sha256: z, comparatifs: pairs.length, scenes: sc.length }, null, 1));
