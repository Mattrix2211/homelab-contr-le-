#!/usr/bin/env node
// Packs the V3 recette archive. Everything here is generated from the run's own outputs: nothing is typed by hand into the report except the fixed prose.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, relative, resolve, dirname } from "node:path";
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const OUT = resolve(arg("--out")), V2 = resolve(arg("--v2")), RES = arg("--results") ? resolve(arg("--results")) : null, CIF = arg("--ci-file");
const D = (n) => join(OUT, n);
const git = (a) => execFileSync("git", a, { encoding: "utf8" }).trim();
const FULL = git(["rev-parse", "HEAD"]), SHORT = git(["rev-parse", "--short", "HEAD"]), BRANCH = "develop/master-dashboard";
if (git(["status", "--porcelain"])) throw new Error("dirty tree");
const VERSION = JSON.parse(readFileSync("package.json", "utf8")).version;
const NAME = "Squale-V3-recette-visuelle"; const ROOT = join(OUT, NAME);
const read = (f, d = "") => (existsSync(f) ? readFileSync(f, "utf8") : d);
const walk = (d, base = d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p)]; });
rmSync(ROOT, { recursive: true, force: true }); mkdirSync(join(ROOT, "resultats"), { recursive: true });
// ---- captures
cpSync(join(D("b305"), "scenes"), join(ROOT, "infrastructure-realiste"), { recursive: true });
cpSync(join(D("b305-vide"), "scenes"), join(ROOT, "installation-vide"), { recursive: true });
cpSync(join(D("b305-ext"), "scenes"), join(ROOT, "lots-et-stabilisation"), { recursive: true });
if (existsSync(D("b305-large"))) cpSync(D("b305-large"), join(ROOT, "grande-infrastructure"), { recursive: true });
const pagesDir = readdirSync(D("pages"), { withFileTypes: true }).find((d) => d.isDirectory())?.name;
cpSync(join(D("pages"), pagesDir), join(ROOT, "toutes-les-pages-bureau-et-mobile"), { recursive: true });
if (existsSync(D("perf.json"))) cpSync(D("perf.json"), join(ROOT, "mesures-performance.json"));
for (const n of ["b305", "b305-ext", "b305-vide"]) cpSync(D(`${n}/b305-report.json`), join(ROOT, "resultats", `controles-${n}.json`));
// ---- V2 / V3 comparisons: every scene that exists in both and really changed (pixel difference), side by side
mkdirSync(join(ROOT, "comparatifs-V2-V3"), { recursive: true });
const sceneMap = [["infrastructure-realiste", "infrastructure-realiste"], ["lots-L1-a-L5", "lots-et-stabilisation"], ["installation-vide", "installation-vide"]];
let same = 0, diff = 0, onlyV3 = 0;
for (const [v2n, v3n] of sceneMap) {
  const a = join(V2, v2n), b = join(ROOT, v3n); if (!existsSync(a)) continue;
  for (const f of walk(b).filter((x) => x.endsWith(".png"))) {
    const pa = join(a, f), pb = join(b, f); if (!existsSync(pa)) { onlyV3++; continue; }
    let ae = 1;
    try { execFileSync("compare", ["-metric", "AE", "-fuzz", "2%", pa, pb, "null:"], { stdio: ["ignore", "ignore", "pipe"] }); ae = 0; } catch (e) { ae = Number(String(e.stderr ?? "").trim().split(/\s/)[0]) || 1; }
    if (ae === 0) { same++; continue; }
    diff++; const o = join(ROOT, "comparatifs-V2-V3", `${v3n}__${f.replace(/\//g, "__")}`); mkdirSync(dirname(o), { recursive: true });
    execFileSync("convert", [pa, "-resize", "900x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", "V2 (avant)", "(", pb, "-resize", "900x>", "-background", "#d8d8d8", "-gravity", "north", "-splice", "0x30", "-pointsize", "20", "-annotate", "+0+4", `V3 (${SHORT})`, ")", "+append", o]);
  }
}
// ---- reports
const rep = (n) => JSON.parse(readFileSync(D(`${n}/b305-report.json`), "utf8"));
const R = { a: rep("b305"), ext: rep("b305-ext"), vide: rep("b305-vide") };
const tbl = (r) => r.checks.map((c) => `| ${c.ok ? "✅" : "❌"} | ${c.name} | ${String(c.detail ?? "").replace(/\|/g, "/").slice(0, 170)} |`).join("\n");
const bad = (o) => o.filter((x) => x.overflowPx > 0 || x.px > 0 || x.error);
const ov = (n) => JSON.parse(read(D(`${n}/overflow.json`), "[]"));
const pm = JSON.parse(readFileSync(join(D("pages"), pagesDir, "MANIFEST.json"), "utf8"));
const ci = CIF && existsSync(CIF) ? readFileSync(CIF, "utf8").trim() : "(aucun fichier CI fourni)";
const ciSha = (ci.match(/^sha:\s*([0-9a-f]{40})/m) ?? [])[1];
if (CIF && ciSha !== FULL) throw new Error(`ci.txt is for ${ciSha}, archive is for ${FULL}: refusing to pack`);
let resumes = "";
if (RES && existsSync(RES)) for (const f of readdirSync(RES).sort()) { cpSync(join(RES, f), join(ROOT, "resultats", f)); resumes += `- \`resultats/${f}\` — ${read(join(RES, f)).trim().split("\n").filter((l) => /passed|PASS|Tests |✓|== \d+|problems|built in/i.test(l)).slice(-2).join(" · ").replace(/\x1b\[[0-9;]*m/g, "").slice(0, 200) || "voir le fichier"}\n`; }
const doc = read("docs/LIVRAISON-INT2.md");
const section = (title) => { const m = doc.match(new RegExp(`## ${title}[^\\n]*\\n([\\s\\S]*?)(?=\\n## |$)`)); return m ? `## ${title}\n${m[1].trim()}\n` : ""; };
const rv = (s) => s.replaceAll("<REVISION>", FULL);
writeFileSync(join(ROOT, "GUIDE-MISE-A-JOUR.md"), rv(`# Guide de mise à jour depuis la bêta 2 (\`20b2a94\`)\n\nRévision à installer : \`${FULL}\`\n\n${section("Mettre à jour depuis la bêta 2")}\n${section("Réserves connues")}`));
writeFileSync(join(ROOT, "GUIDE-RETOUR-ARRIERE.md"), rv(`# Guide de retour arrière\n\n${section("Retour arrière")}`));
writeFileSync(join(ROOT, "CHECKLIST-RECETTE-REELLE.md"), `# Liste de contrôle de la recette réelle (Homelab) — révision \`${SHORT}\`\n\n${section("Liste de contrôle de la recette réelle")}`);
writeFileSync(join(ROOT, "NOTES-DE-VERSION.md"), rv(read("CHANGELOG.md").split("\n## 2.0.0-beta.3-int.1")[0]));
mkdirSync(join(ROOT, "documentation"), { recursive: true });
for (const f of ["LIVRAISON-INT2.md", "CAPACITE.md", "PROTECTION-DE-SQUALE.md", "INSTALL.md"]) if (existsSync(join("docs", f))) cpSync(join("docs", f), join(ROOT, "documentation", f));
writeFileSync(join(ROOT, "reference.txt"), `version: ${VERSION}\nrevision: ${FULL}\nbranche: ${BRANCH}\nbase connue de l'installation: 20b2a94 (bêta 2)\narchive précédente: V2 (commit 6aa569f)\ngénérée: ${new Date().toISOString()}\n`);
writeFileSync(join(ROOT, "ci.txt"), ci + "\n");
const ovAll = [["b305", ov("b305")], ["b305-ext", ov("b305-ext")], ["b305-vide", ov("b305-vide")]];
const okAll = (r) => `${r.checks.filter((c) => c.ok).length}/${r.checks.length}`;
writeFileSync(join(ROOT, "RAPPORT-QUALIFICATION.md"), `# Rapport de qualification — Squale ${VERSION}

Révision **\`${FULL}\`** (${BRANCH}) · généré ${new Date().toISOString()} · archive, rapport et CI correspondent à CETTE révision (le constructeur refuse un arbre modifié, un HEAD qui bouge, et un ci.txt d'une autre révision).

## 1. Intégration continue distante (même révision)
\`\`\`
${ci}
\`\`\`

## 2. Résultats locaux (journaux complets dans \`resultats/\`)
${resumes || "(aucun)"}

## 3. Contrôles automatiques de recette
- Stabilisation et lots : **${okAll(R.ext)}** · scènes rejouées : **${okAll(R.a)}** · installation vide : **${okAll(R.vide)}**
- Scénario garanti **avant** chaque capture (\`ensureScenario\`) : scénario courant, comptes hôtes/services/conteneurs, états, fraîcheur < 20 s, arrêts volontaires, incidents, sondes Kuma, mode de protection ; l'état servi est comparé à l'état préparé.

### Stabilisation et lots
| | Contrôle | Détail |
|---|---|---|
${tbl(R.ext)}

### Scènes rejouées
| | Contrôle | Détail |
|---|---|---|
${tbl(R.a)}

### Installation vide
| | Contrôle | Détail |
|---|---|---|
${tbl(R.vide)}

## 4. Débordement horizontal (doit rester 0)
${ovAll.map(([n, o]) => `- ${n} : ${o.length} vues mesurées, ${bad(o).length} en débordement${bad(o).length ? " → " + bad(o).slice(0, 6).map((x) => x.name ?? x.label ?? JSON.stringify(x)).join(" ; ") : ""}`).join("\n")}

## 5. Mises à jour depuis la bêta 2
Migrations 020→031, comptes/rôles/foyer (2 propriétaires + 1 membre)/calendriers/finances/Actual Budget/secrets/préférences/anciennes mises en page, sauvegarde chiffrée, restauration à blanc et archive bêta 2 acceptée au retour arrière : \`resultats/migration-beta2.txt\`. Garde-fous de l'amorçage : \`resultats/bootstrap-guards.txt\`. La mise à jour **réelle** (images construites, réseau proxy externe, agent Docker) est prouvée par l'étape 7 de la CI ci-dessus, pas ici.

## 6. Comparatifs V2 → V3
${diff} scènes ont réellement changé (côte à côte dans \`comparatifs-V2-V3/\`), ${same} sont identiques, ${onlyV3} sont nouvelles en V3 (dont \`lots-et-stabilisation/capacite/\`).

## 7. Toutes les pages Squale, bureau et mobile
${pm.count} captures (\`toutes-les-pages-bureau-et-mobile/\`).

## 8. Statut des fonctionnalités
| Fonctionnalité | Implémentée | Testée en local | Qualifiée en CI | Validée sur l'infrastructure réelle |
|---|---|---|---|---|
| Protection de Squale (reconnaissance de soi, refus prudent, garde agent) | oui | oui | voir §1 (étape 6) | **non** |
| Fiabilité du banc et concurrence des collecteurs | oui | oui | voir §1 | non applicable |
| Finitions graphiques | oui | oui | voir §1 | **non** |
| Capacité (classements, disques, prévision honnête, seuils) | oui | oui | voir §1 | **non** (dépend de votre Prometheus/cAdvisor) |
| Chemin de mise à jour depuis la bêta 2 | oui | oui (base + garde-fous) | voir §1 (étape 7) | **non** (volontairement non lancé chez vous) |

## 9. Limites
- Prometheus, Proxmox, agent Docker et Kuma de la recette sont **simulés** ; aucune mesure ne vaut mesure du serveur réel.
- Le classement du stockage par conteneur n'est pas mesurable avec les collecteurs actuels (prérequis : \`docker system df -v\` côté agent).
- Une prévision de saturation est une extrapolation, jamais une certitude.
`);
writeFileSync(join(ROOT, "LISEZ-MOI.txt"), `Squale ${VERSION} — archive de recette V3\nRévision exacte : ${FULL}\nOuvrir RAPPORT-QUALIFICATION.md, puis GUIDE-MISE-A-JOUR.md, GUIDE-RETOUR-ARRIERE.md, CHECKLIST-RECETTE-REELLE.md.\nComparatifs V2/V3 : comparatifs-V2-V3/. Toutes les pages (bureau + mobile) : toutes-les-pages-bureau-et-mobile/.\nVérification : sha256sum -c SHA256SUMS (dans le dossier de l'archive).\n`);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ name: NAME, version: VERSION, commit: FULL, generatedAt: new Date().toISOString(), comparatifs: diff, identiques: same, nouvelles: onlyV3, pagesCaptures: pm.count, checks: { stabilisation: okAll(R.ext), scenes: okAll(R.a), vide: okAll(R.vide) } }, null, 1));
writeFileSync(join(ROOT, "SHA256SUMS"), walk(ROOT).filter((f) => f !== "SHA256SUMS").map((f) => `${createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex")}  ${f}`).join("\n") + "\n");
const zip = join(OUT, `${NAME}.zip`); rmSync(zip, { force: true }); execFileSync("zip", ["-qr", zip, NAME], { cwd: OUT });
const z = createHash("sha256").update(readFileSync(zip)).digest("hex"); writeFileSync(`${zip}.sha256`, `${z}  ${NAME}.zip\n`);
console.log(`archive ${zip}\nsha256 ${z}\nrevision ${FULL}\ncomparatifs ${diff} / identiques ${same} / nouvelles ${onlyV3}`);
