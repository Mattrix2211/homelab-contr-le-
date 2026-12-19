#!/usr/bin/env node
// Packs the B3-03 recette: before|after comparisons of the Home, acceptance scenes, the full page matrix, index, coverage report, SHA-256.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, relative, resolve } from "node:path";
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? resolve(process.argv[i + 1]) : undefined; };
const [BEFORE, AFTER, SCENES, PAGES, OUT] = ["--before", "--after", "--scenes", "--pages", "--out"].map(arg);
const BREV = process.argv[process.argv.indexOf("--before-rev") + 1];
const git = (a) => { try { return execFileSync("git", a, { encoding: "utf8" }).trim(); } catch { return "unknown"; } };
const rev = git(["rev-parse", "--short", "HEAD"]); const dirty = git(["status", "--porcelain"]) ? " (+ modifications non commitées)" : "";
const NAME = "Squale-B3-03c-recette-visuelle-v2"; const ROOT = join(OUT, NAME);
rmSync(ROOT, { recursive: true, force: true }); mkdirSync(join(ROOT, "comparatifs"), { recursive: true });
cpSync(BEFORE, join(ROOT, "avant"), { recursive: true }); cpSync(AFTER, join(ROOT, "apres"), { recursive: true });
cpSync(join(SCENES, "scenes"), join(ROOT, "scenes-b303"), { recursive: true }); cpSync(join(SCENES, "b303-report.json"), join(ROOT, "scenes-b303", "b303-report.json")); cpSync(PAGES, join(ROOT, "captures-pages-et-etats"), { recursive: true });
// before | after, side by side, labelled
const pngs = readdirSync(BEFORE).filter((f) => f.endsWith(".png")).sort(); const pairs = [];
for (const f of pngs) {
  if (!existsSync(join(AFTER, f))) continue;
  const out = join(ROOT, "comparatifs", f);
  execFileSync("convert", [join(BEFORE, f), "-resize", "1200x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", `AVANT (${BREV})`,
    "(", join(AFTER, f), "-resize", "1200x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", `APRÈS (${rev})`, ")", "-background", "#999", "-gravity", "north", "+append", out]);
  pairs.push(f);
}
const walk = (d, base = d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p)]; });
const rep = JSON.parse(readFileSync(join(SCENES, "b303-report.json"), "utf8"));
const ovA = JSON.parse(readFileSync(join(AFTER, "overflow.json"), "utf8")); const ovB = JSON.parse(readFileSync(join(BEFORE, "overflow.json"), "utf8"));
const pagesManifest = JSON.parse(readFileSync(join(PAGES, "MANIFEST.json"), "utf8"));
const bad = (o) => o.filter((x) => x.overflowPx > 0 || x.px > 0 || x.error);
const sceneFiles = walk(join(ROOT, "scenes-b303")).filter((f) => f.endsWith(".png"));
const groups = {}; for (const f of sceneFiles) (groups[f.split("/")[0]] ??= []).push(f);
const dirs = readdirSync(join(ROOT, "scenes-b303"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
writeFileSync(join(ROOT, "INDEX.md"), `# Squale — recette visuelle B3-03c (v2)

Commit \`${rev}\`${dirty} · référence « avant » : \`${BREV}\` (Accueil historique, avant le moteur de widgets) · données **synthétiques**, aucune infrastructure réelle (les mesures Homelab sont injectées au niveau réseau pour illustrer le rendu).

- \`comparatifs/\` (${pairs.length}) : AVANT | APRÈS, Accueil par défaut et disposition personnalisée migrée, 5 largeurs (320, 390, 768, 1280, 1440) × thèmes sombre/clair.
- \`avant/\`, \`apres/\` : les mêmes captures séparées. \`apres/overflow.json\`, \`avant/overflow.json\` : débordement horizontal mesuré.
- \`scenes-b303/\` : ${sceneFiles.length} captures de scénarios, + \`b303-report.json\` (contrôles automatiques).
${dirs.map((d) => `  - \`${d}/\` (${(groups[d] ?? []).length})`).join("\n")}
- \`captures-pages-et-etats/\` : matrice complète (${pagesManifest.count} captures : toutes pages/onglets, modales, états vide/erreur/chargement, 4 profils, desktop/mobile, sombre/clair, section \`tableaux-de-bord/\`) avec son INDEX.md et MANIFEST.json.
`);
const ck = rep.checks.map((c) => `| ${c.ok ? "✅" : "❌"} | ${c.name} | ${c.detail ?? ""} |`).join("\n");
writeFileSync(join(ROOT, "RAPPORT-RECETTE.md"), `# Rapport de couverture — B3-03c (v2)

Commit \`${rev}\`${dirty} · « avant » \`${BREV}\` · ${new Date().toISOString()}

## Contrôles automatiques des scénarios (${rep.checks.filter((c) => c.ok).length}/${rep.checks.length})
| | Contrôle | Détail |
|---|---|---|
${ck}

Scénarios non exécutés : ${rep.missing.length ? rep.missing.map((m) => `${m.what} (${m.why})`).join(" ; ") : "aucun"}.

## Débordement horizontal
- Accueil avant : ${bad(ovB).length} cas en défaut sur ${ovB.length} ; Accueil après : ${bad(ovA).length} sur ${ovA.length}.
- Scènes du moteur (types, 40 widgets, édition, catalogue, largeurs) : ${bad(rep.overflow).length} en défaut sur ${rep.overflow.length} mesures.

## Performance indicative (40 widgets ; durées incluant ~4 s d'attentes fixes du script de capture : ce n'est PAS une mesure de performance de référence)
${rep.timings.map((t) => `- ${t.width}px ${t.theme} : ${t.regions} régions, ${t.ms} ms jusqu'à l'affichage stabilisé`).join("\n")}

## Couverture demandée → où la voir
| Exigence | Preuve |
|---|---|
| Types de widgets | \`scenes-b303/types/\` : 11 types affichables × (configurés, 3 formats) × 2 largeurs × 2 thèmes. **Les 4 types composites du Cockpit (\`cockpit-*\`) ne sont pas affichables : leur portage est B3-03d, non autorisé** ; ils sont exclus du catalogue de l'Accueil et refusés à l'enregistrement (contrôle ci-dessus) |
| Widgets non configurés | \`scenes-b303/widgets-non-configures/\` |
| Dispositions personnalisées après migration | \`comparatifs/accueil-disposition-personnalisee__*\` (même couche historique, avant/après) |
| Déplacement / redimensionnement | \`scenes-b303/deplacer-redimensionner/\` (avant, après déplacement, après redimensionnement, après rechargement) |
| Indépendance bureau / mobile | \`scenes-b303/independance-bureau-mobile/\` + contrôles d'égalité stricte des dispositions |
| Création / duplication / suppression | \`scenes-b303/tableaux-creation-duplication-suppression/\` |
| Gestion des conflits | \`captures-pages-et-etats/tableaux-de-bord/*/*/08-conflit-deux-appareils.png\` |
| Profils restreints | \`captures-pages-et-etats/tableaux-de-bord/*/*/20-profil-*.png\`, \`scenes-b303/droits-retires/\` |
| Droits retirés après création d'un widget | \`scenes-b303/droits-retires/\` (avant, après retrait, catalogue du compte restreint) |
| 40 widgets | \`scenes-b303/quarante-widgets/\` (vue, édition, catalogue « limite atteinte ») ; le 41ᵉ est refusé |
| Largeurs 320 / 390 / 768 / 1280 / 1440 | \`scenes-b303/largeurs/\`, \`comparatifs/\`, \`scenes-b303/**/__*\` |
| Thèmes sombre et clair | partout |
| États vide / chargement / erreur | \`captures-pages-et-etats/tableaux-de-bord/\` (02, 11, 12) et \`etats-*\` |

## Limites
- Chromium (Playwright) uniquement ; pas d'iOS/Safari réel ; le clavier mobile n'est pas émulé ici.
- Données et mesures Homelab synthétiques : aucune qualification de l'infrastructure réelle.
- « Avant » capturé sur une instance de la révision de référence avec le même jeu de données et la même disposition historique.
`);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ name: NAME, commit: rev, beforeRev: BREV, generatedAt: new Date().toISOString(), comparatifs: pairs.length, scenes: sceneFiles.length, pagesCaptures: pagesManifest.count, checks: { ok: rep.checks.filter((c) => c.ok).length, total: rep.checks.length } }, null, 1));
writeFileSync(join(ROOT, "SHA256SUMS"), walk(ROOT).filter((f) => f !== "SHA256SUMS").map((f) => `${createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex")}  ${f}`).join("\n") + "\n");
const zip = join(OUT, `${NAME}.zip`); rmSync(zip, { force: true }); execFileSync("zip", ["-qr", zip, NAME], { cwd: OUT });
const z = createHash("sha256").update(readFileSync(zip)).digest("hex"); writeFileSync(`${zip}.sha256`, `${z}  ${NAME}.zip\n`);
console.log(JSON.stringify({ zip, bytes: statSync(zip).size, sha256: z, comparatifs: pairs.length, scenes: sceneFiles.length }, null, 1));
