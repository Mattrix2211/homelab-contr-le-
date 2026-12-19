#!/usr/bin/env node
// Packs the B3-03c/d recette (v3): before|after comparisons (Home, Cockpit), density numbers, profile/mobile/template/first-steps scenes,
// the page matrix, index, coverage report, SHA-256. Inputs are the directories produced by build-archive-b303d.sh under --out.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, relative, resolve } from "node:path";
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? resolve(process.argv[i + 1]) : undefined; };
const OUT = arg("--out"); const BREV = process.argv[process.argv.indexOf("--before-rev") + 1];
const D = (n) => join(OUT, n);
const git = (a) => { try { return execFileSync("git", a, { encoding: "utf8" }).trim(); } catch { return "unknown"; } };
const rev = git(["rev-parse", "--short", "HEAD"]); const dirty = git(["status", "--porcelain"]) ? " (+ modifications non commitées)" : "";
const NAME = "Squale-B3-03c-d-recette-visuelle-v3"; const ROOT = join(OUT, NAME);
rmSync(ROOT, { recursive: true, force: true }); mkdirSync(join(ROOT, "comparatifs"), { recursive: true });
const pagesDir = readdirSync(D("pages"), { withFileTypes: true }).find((d) => d.isDirectory())?.name;
for (const [src, dst] of [["home-before", "avant-accueil"], ["home-after", "apres-accueil"], ["cockpit-before", "avant-cockpit"], ["cockpit-after", "apres-cockpit"]]) cpSync(D(src), join(ROOT, dst), { recursive: true });
cpSync(join(D("b303"), "scenes"), join(ROOT, "scenes-b303c"), { recursive: true }); cpSync(join(D("b303"), "b303-report.json"), join(ROOT, "scenes-b303c", "b303-report.json"));
cpSync(join(D("b303d"), "scenes"), join(ROOT, "scenes-b303d"), { recursive: true }); cpSync(join(D("b303d"), "b303d-report.json"), join(ROOT, "scenes-b303d", "b303d-report.json"));
cpSync(join(D("pages"), pagesDir), join(ROOT, "captures-pages-et-etats"), { recursive: true });
for (const f of ["densite-avant.txt", "densite-apres.txt"]) if (existsSync(D(f))) cpSync(D(f), join(ROOT, f));
const pairs = [];
const pair = (bdir, adir, prefix) => {
  for (const f of readdirSync(D(bdir)).filter((x) => x.endsWith(".png")).sort()) {
    if (!existsSync(join(D(adir), f))) continue;
    const out = join(ROOT, "comparatifs", `${prefix}-${f}`);
    execFileSync("convert", [join(D(bdir), f), "-resize", "1200x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", `AVANT (${BREV})`,
      "(", join(D(adir), f), "-resize", "1200x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", `APRÈS (${rev})`, ")", "-background", "#999", "-gravity", "north", "+append", out]);
    pairs.push(`${prefix}-${f}`);
  }
};
pair("home-before", "home-after", "accueil"); pair("cockpit-before", "cockpit-after", "cockpit");
const walk = (d, base = d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p)]; });
const rd = JSON.parse(readFileSync(D("b303d/b303d-report.json"), "utf8")), rc = JSON.parse(readFileSync(D("b303/b303-report.json"), "utf8"));
const ov = (n) => JSON.parse(readFileSync(D(`${n}/overflow.json`), "utf8"));
const bad = (o) => o.filter((x) => x.overflowPx > 0 || x.px > 0 || x.error);
const manifest = JSON.parse(readFileSync(join(D("pages"), pagesDir, "MANIFEST.json"), "utf8"));
const sd = walk(join(ROOT, "scenes-b303d")).filter((f) => f.endsWith(".png")), sc = walk(join(ROOT, "scenes-b303c")).filter((f) => f.endsWith(".png"));
const group = (files) => { const g = {}; for (const f of files) (g[f.split("/")[0]] ??= []).push(f); return g; };
const gd = group(sd);
const dens = (f) => { try { const t = readFileSync(join(ROOT, f), "utf8"); const m = t.match(/TOTAL_WASTE_PX\s+(\d+)\s+AVG\s+(\d+)/); return m ? `${m[1]} px au total, ${m[2]} px par carte` : "n/d"; } catch { return "n/d"; } };
const table = (r) => r.checks.map((c) => `| ${c.ok ? "✅" : "❌"} | ${c.name} | ${c.detail ?? ""} |`).join("\n");
writeFileSync(join(ROOT, "INDEX.md"), `# Squale — recette visuelle B3-03c (corrections) + B3-03d (Cockpit) — v3

Commit \`${rev}\`${dirty} · référence « avant » : \`${BREV}\` (état livré lors du point de contrôle précédent) · données **synthétiques**, aucune infrastructure réelle (les mesures Homelab sont injectées au niveau réseau dans le navigateur de recette).

- \`comparatifs/\` (${pairs.length}) : AVANT | APRÈS — \`accueil-*\` (Accueil par défaut et disposition personnalisée migrée) et \`cockpit-*\` (Cockpit à sections fixes → Cockpit sur le moteur), 5 largeurs × 2 thèmes.
- \`avant-accueil/\`, \`apres-accueil/\`, \`avant-cockpit/\`, \`apres-cockpit/\` : les mêmes captures séparées + \`overflow.json\` (débordement horizontal et nombre de blocs au-dessus de 900 px).
- \`densite-avant.txt\` / \`densite-apres.txt\` : espace inutilisé mesuré dans chaque carte de l'Accueil à 1440 px (avant : ${dens("densite-avant.txt")} ; après : ${dens("densite-apres.txt")}).
- \`scenes-b303d/\` (${sd.length} captures + \`b303d-report.json\`) :
${Object.entries(gd).map(([d, f]) => `  - \`${d}/\` (${f.length})`).join("\n")}
- \`scenes-b303c/\` (${sc.length} captures + \`b303-report.json\`) : scénarios du moteur (types, 40 widgets, édition, déplacement, conflits, droits retirés, largeurs) rejoués sur la version corrigée.
- \`captures-pages-et-etats/\` : matrice complète (${manifest.count} captures : toutes pages/onglets, modales, états vide/erreur/chargement, profils, desktop/mobile, sombre/clair) avec INDEX.md et MANIFEST.json.
`);
writeFileSync(join(ROOT, "RAPPORT-RECETTE.md"), `# Rapport de couverture — B3-03c corrections + B3-03d

Commit \`${rev}\`${dirty} · « avant » \`${BREV}\` · ${new Date().toISOString()}

## Contrôles automatiques B3-03c/d (${rd.checks.filter((c) => c.ok).length}/${rd.checks.length})
| | Contrôle | Détail |
|---|---|---|
${table(rd)}

Scénarios non exécutés : ${rd.missing.length ? rd.missing.map((m) => `${m.what} (${m.why})`).join(" ; ") : "aucun"}.

## Contrôles automatiques du moteur — scénarios B3-03c rejoués (${rc.checks.filter((c) => c.ok).length}/${rc.checks.length})
| | Contrôle | Détail |
|---|---|---|
${table(rc)}

## Débordement horizontal
- Accueil avant : ${bad(ov("home-before")).length} cas en défaut sur ${ov("home-before").length} ; après : ${bad(ov("home-after")).length} sur ${ov("home-after").length}.
- Cockpit avant : ${bad(ov("cockpit-before")).length} sur ${ov("cockpit-before").length} ; après : ${bad(ov("cockpit-after")).length} sur ${ov("cockpit-after").length}.
- Scènes B3-03d : ${bad(rd.overflow).length} en défaut sur ${rd.overflow.length} mesures ; scènes B3-03c : ${bad(rc.overflow).length} sur ${rc.overflow.length}.

## Densité du Cockpit (blocs au-dessus de 900 px, pleine largeur)
${["cockpit-before", "cockpit-after"].map((n) => `- ${n.endsWith("before") ? "avant" : "après"} : ${ov(n).filter((r) => r.theme === "dark").map((r) => `${r.width}px → ${r.blocks ?? "?"} blocs, page ${r.pageHeight ?? "?"} px`).join(" ; ")}`).join("\n")}

## Limites
- Chromium (Playwright) uniquement ; pas d'iOS/Safari réel : les zones de sécurité iOS et le clavier virtuel ne sont qu'émulés (hauteur de fenêtre réduite, \`env(safe-area-inset-*)\`) et **non validés sur appareil**.
- Données et mesures Homelab **synthétiques** : aucune qualification de l'infrastructure réelle (rien n'a été branché sur le Homelab du PO).
- **Profils restreints (Carla, lecteur) : les mesures Homelab des captures sont injectées dans le navigateur sans filtrage par profil** — un compte à une seule machine accordée peut donc y voir des compteurs « 2 / 4 machines ». C'est un artefact de recette, pas le comportement du produit : le filtrage serveur (machines, services, conteneurs, alertes) est vérifié par les tests \`tests/dashboards-profiles.test.ts\` et \`tests/authz.test.ts\`, pas par ces captures.
- « Avant » capturé sur une instance de la révision de référence avec le même jeu de données.
- Le bandeau « Dernière collecte il y a N s / DONNÉES ANCIENNES » visible sur certaines captures du Cockpit est un artefact de recette (horodatage figé au lancement du script) ; il existe aussi sur l'ancien Cockpit.
`);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ name: NAME, commit: rev, beforeRev: BREV, generatedAt: new Date().toISOString(), comparatifs: pairs.length, scenesB303d: sd.length, scenesB303c: sc.length, pagesCaptures: manifest.count, checks: { b303d: { ok: rd.checks.filter((c) => c.ok).length, total: rd.checks.length }, b303c: { ok: rc.checks.filter((c) => c.ok).length, total: rc.checks.length } } }, null, 1));
writeFileSync(join(ROOT, "SHA256SUMS"), walk(ROOT).filter((f) => f !== "SHA256SUMS").map((f) => `${createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex")}  ${f}`).join("\n") + "\n");
const zip = join(OUT, `${NAME}.zip`); rmSync(zip, { force: true }); execFileSync("zip", ["-qr", zip, NAME], { cwd: OUT });
const z = createHash("sha256").update(readFileSync(zip)).digest("hex"); writeFileSync(`${zip}.sha256`, `${z}  ${NAME}.zip\n`);
console.log(JSON.stringify({ zip, bytes: statSync(zip).size, sha256: z, comparatifs: pairs.length, scenes: sd.length + sc.length }, null, 1));
