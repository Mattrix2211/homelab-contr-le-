#!/usr/bin/env node
// Builds the B3-02 graphical-checkpoint archive from the "before" and "after" prototype captures:
//   avant/, apres/, comparatifs/ (side by side), MANIFEST.json, INDEX.md, RAPPORT-B3-02.md, SHA256SUMS, and the ZIP (+ its SHA-256).
//   node scripts/recette/archive-b302.mjs --before recette-out/prototypes-before --after recette-out/prototypes-after --before-rev 3ae104c [--out recette-out]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BEFORE = resolve(arg("--before", "recette-out/prototypes-before")); const AFTER = resolve(arg("--after", "recette-out/prototypes-after"));
const OUT = resolve(arg("--out", "recette-out")); const BREV = arg("--before-rev", "3ae104c");
const sh = (c, a) => execFileSync(c, a, { encoding: "utf8" }).trim();
const rev = sh("git", ["rev-parse", "HEAD"]); const short = rev.slice(0, 7); const dirty = sh("git", ["status", "--porcelain", "--", "frontend", "backend", "scripts", "tests"]) ? " (+ modifications locales non commitées)" : "";
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const ROOT = join(OUT, "Squale-B3-02-prototypes"); rmSync(ROOT, { recursive: true, force: true }); for (const d of ["avant", "apres", "comparatifs"]) mkdirSync(join(ROOT, d), { recursive: true });
const walk = (d, base = d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p, base) : f.endsWith(".png") ? [relative(base, p)] : []; });
const manifest = []; const flat = (r) => r.replace(/[\\/]/g, "__").replace(/\.png$/, ".jpg");
const meta = (r) => { const [dt, ...rest] = r.split(/[\\/]/); const [device, theme] = dt.split("-"); const scen = rest[0] === "scenarios"; return { device, theme, kind: scen ? "scénario" : "page", name: rest[rest.length - 1].replace(/\.png$/, ""), resolution: device === "mobile" ? "390x844 @2x" : "1440x900" }; };
const bFiles = new Set(walk(BEFORE)); const aFiles = walk(AFTER);
for (const r of aFiles) { copyFileSync(join(AFTER, r), "/tmp/_a.png"); execFileSync("convert", ["/tmp/_a.png", "-quality", "88", join(ROOT, "apres", flat(r))]); manifest.push({ file: `apres/${flat(r)}`, stage: "après", commit: short, ...meta(r), synthetic: true }); }
for (const r of bFiles) { execFileSync("convert", [join(BEFORE, r), "-quality", "88", join(ROOT, "avant", flat(r))]); manifest.push({ file: `avant/${flat(r)}`, stage: "avant", commit: BREV, ...meta(r), synthetic: true }); }
const both = aFiles.filter((r) => bFiles.has(r)); const onlyAfter = aFiles.filter((r) => !bFiles.has(r));
for (const r of both) {
  const out = join(ROOT, "comparatifs", flat(r));
  execFileSync("montage", ["-background", "#0b0d11", "-fill", "#e6ebf2", "-pointsize", "26", "-label", `AVANT (${BREV})`, join(BEFORE, r), "-label", `APRÈS (${short})`, join(AFTER, r), "-tile", "2x1", "-geometry", "+18+14", "-quality", "85", out]);
  manifest.push({ file: `comparatifs/${flat(r)}`, stage: "comparatif", ...meta(r), synthetic: true });
}
const overflow = JSON.parse(readFileSync(join(AFTER, "overflow.json"), "utf8")); const overflowB = JSON.parse(readFileSync(join(BEFORE, "overflow.json"), "utf8"));
const count = (a) => ({ ok: a.filter((x) => !x.error).length, err: a.filter((x) => x.error), over: a.filter((x) => x.horizontalOverflowPx > 0) });
const A = count(overflow), B = count(overflowB);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ archive: "Squale B3-02 — prototypes graphiques", version, commit: rev, avantCommit: BREV, generatedAt: new Date().toISOString(), synthetic: true, files: manifest }, null, 1));
const rows = (list, pre) => list.map((r) => { const m = meta(r); return `| ${m.name} | ${m.device} | ${m.theme} | ${m.kind} | [${pre}/${flat(r)}](${pre}/${flat(r)}) |`; }).join("\n");
writeFileSync(join(ROOT, "INDEX.md"), `# Squale — B3-02 : prototypes graphiques (point de contrôle)

Version ${version} · commit \`${rev}\`${dirty} · référence « avant » : \`${BREV}\` · données **synthétiques** (aucune donnée personnelle ni infrastructure réelle).

## Comment lire
- \`comparatifs/\` : avant | après côte à côte, pour chaque page et scénario présents dans les deux versions.
- \`apres/\` : toutes les captures de la nouvelle version (dont ${onlyAfter.length} qui n'ont pas d'équivalent avant : menus, modales nouvelles).
- \`avant/\` : la version précédente, mêmes scénarios.
- Formats : desktop 1440×900, mobile 390×844 @2x ; thèmes sombre et clair.

## Comparatifs
| Page / scénario | Appareil | Thème | Type | Fichier |
|---|---|---|---|---|
${rows(both, "comparatifs")}

## Après seulement
| Page / scénario | Appareil | Thème | Type | Fichier |
|---|---|---|---|---|
${rows(onlyAfter, "apres")}
`);
writeFileSync(join(ROOT, "RAPPORT-B3-02.md"), `# Rapport de couverture — B3-02

- Commit : \`${rev}\`${dirty} · version ${version} · « avant » : \`${BREV}\`.
- Captures « après » : ${A.ok} (${aFiles.length} images) ; « avant » : ${B.ok} ; comparatifs : ${both.length}.
- Débordement horizontal (mesuré par rapport à la largeur de l'appareil) : après = ${A.over.length} capture(s) en défaut ; avant = ${B.over.length}.
- Scénarios en erreur : après = ${A.err.length}${A.err.length ? " → " + A.err.map((e) => `${e.device}/${e.theme}/${e.page}: ${e.error}`).join(" ; ") : ""} ; avant = ${B.err.length}${B.err.length ? " → " + B.err.map((e) => `${e.device}/${e.theme}/${e.page}: ${e.error}`).join(" ; ") : ""}.
- Données : synthétiques. Les données Homelab sont **injectées dans le navigateur** (\`scripts/recette/fixtures-homelab.mjs\`) pour illustrer machines dégradées/indisponibles/sans mesure : ce n'est **pas** une qualification de l'infrastructure réelle.
- Scénario « compte financier dupliqué » (A-20) : compte « Compte courant (copie) » avec un solde initial de 2 011,86 € créé par l'API de démonstration, puis parcours liste → gestion → revue → confirmation → après (avant et après refonte).
- Contrôles associés (hors archive) : axe + débordement sur 192 combinaisons route/onglet/thème/largeur ; e2e design-system ; voir docs/B3-02-DESIGN.md § 5.
- Limites : voir docs/B3-02-DESIGN.md § 6.
`);
const sums = []; for (const f of walk2(ROOT)) sums.push(`${createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex")}  ${f}`);
function walk2(d, base = d) { return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk2(p, base) : [relative(base, p)]; }); }
writeFileSync(join(ROOT, "SHA256SUMS"), sums.join("\n") + "\n");
const zip = join(OUT, `Squale-B3-02-prototypes-${short}.zip`); if (existsSync(zip)) rmSync(zip);
execFileSync("zip", ["-qr", zip, "Squale-B3-02-prototypes"], { cwd: OUT });
const z = createHash("sha256").update(readFileSync(zip)).digest("hex");
console.log(`ZIP ${zip} (${(statSync(zip).size / 1e6).toFixed(1)} Mo)\nSHA-256 ${z}\ncomparatifs ${both.length}, après seulement ${onlyAfter.length}, après ${aFiles.length}, avant ${bFiles.size}`);
writeFileSync(join(OUT, `Squale-B3-02-prototypes-${short}.zip.sha256`), `${z}  Squale-B3-02-prototypes-${short}.zip\n`);
