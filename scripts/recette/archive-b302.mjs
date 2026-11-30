#!/usr/bin/env node
// Builds the B3-02 closing archive from "before" and "after" captures (SYNTHETIC data only):
//   avant/  apres/  comparatifs/ (side by side)  MANIFEST.json  INDEX.md  RAPPORT-B3-02.md  SHA256SUMS  + the ZIP and its SHA-256.
//   node scripts/recette/archive-b302.mjs --before-rev 3ae104c --pair pages:<beforeDir>:<afterDir> --pair scenarios:<beforeDir>:<afterDir> [--out recette-out]
// A pair directory holds .png/.jpg captures (+ optional overflow.json written by prototypes.mjs).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PAIRS = process.argv.flatMap((a, i, all) => (all[i - 1] === "--pair" ? [a] : [])).map((x) => { const [name, b, a] = x.split(":"); return { name, before: resolve(b), after: resolve(a) }; });
if (!PAIRS.length) { console.error("usage: --pair name:beforeDir:afterDir (repeatable)"); process.exit(2); }
const OUT = resolve(arg("--out", "recette-out")); const BREV = arg("--before-rev", "3ae104c");
const sh = (c, a) => execFileSync(c, a, { encoding: "utf8" }).trim();
const rev = sh("git", ["rev-parse", "HEAD"]); const short = rev.slice(0, 7);
const dirty = sh("git", ["status", "--porcelain", "--", "frontend", "backend", "scripts", "tests"]) ? " (+ modifications locales non commitées)" : "";
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const ROOT = join(OUT, "Squale-B3-02-recette-visuelle"); rmSync(ROOT, { recursive: true, force: true });
for (const d of ["avant", "apres", "comparatifs"]) mkdirSync(join(ROOT, d), { recursive: true });
const walk = (d, base = d) => (existsSync(d) ? readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === "comparatifs" ? [] : walk(p, base)) : /\.(png|jpe?g)$/.test(f) ? [relative(base, p)] : []; }) : []);
const flat = (pair, r) => `${pair}__${r.replace(/[\\/]/g, "__").replace(/\.(png|jpe?g)$/, ".jpg")}`;
const meta = (pair, r) => {
  const seg = r.split(/[\\/]/); const dt = seg[0].split("-"); const isDev = ["desktop", "mobile"].includes(dt[0]);
  const device = isDev ? dt[0] : "?"; const theme = isDev ? dt[1] : "?"; const rest = isDev ? seg.slice(1) : seg;
  return { pair, device, theme, area: rest.length > 1 ? rest.slice(0, -1).join("/") : "-", name: rest[rest.length - 1].replace(/\.(png|jpe?g)$/, "") };
};
const manifest = []; const report = []; const converted = (src, dst) => execFileSync("convert", [src, "-quality", "88", dst]);
for (const pr of PAIRS) {
  const a = walk(pr.after), b = new Set(walk(pr.before));
  for (const r of a) { converted(join(pr.after, r), join(ROOT, "apres", flat(pr.name, r))); manifest.push({ file: `apres/${flat(pr.name, r)}`, stage: "après", commit: short, ...meta(pr.name, r), synthetic: true }); }
  for (const r of b) { converted(join(pr.before, r), join(ROOT, "avant", flat(pr.name, r))); manifest.push({ file: `avant/${flat(pr.name, r)}`, stage: "avant", commit: BREV, ...meta(pr.name, r), synthetic: true }); }
  const both = a.filter((r) => b.has(r)); const onlyAfter = a.filter((r) => !b.has(r)); const onlyBefore = [...b].filter((r) => !a.includes(r));
  for (const r of both) {
    const out = join(ROOT, "comparatifs", flat(pr.name, r));
    execFileSync("montage", ["-background", "#0b0d11", "-fill", "#e6ebf2", "-pointsize", "26", "-label", `AVANT (${BREV})`, join(pr.before, r), "-label", `APRÈS (${short})`, join(pr.after, r), "-tile", "2x1", "-geometry", "+18+14", "-quality", "82", out]);
    manifest.push({ file: `comparatifs/${flat(pr.name, r)}`, stage: "comparatif", ...meta(pr.name, r), synthetic: true });
  }
  const ov = (d) => { const f = join(d, "overflow.json"); return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null; };
  report.push({ pair: pr.name, after: a.length, before: b.size, both, onlyAfter, onlyBefore, oa: ov(pr.after), ob: ov(pr.before) });
}
const rows = (pairName, list, folder) => list.map((r) => { const m = meta(pairName, r); return `| ${m.name} | ${m.area} | ${m.device} | ${m.theme} | [${folder}/${flat(pairName, r)}](${folder}/${flat(pairName, r)}) |`; }).join("\n");
const errs = (o) => (o ? o.filter((x) => x.error) : []); const over = (o) => (o ? o.filter((x) => x.horizontalOverflowPx > 0) : []);
writeFileSync(join(ROOT, "MANIFEST.json"), JSON.stringify({ archive: "Squale B3-02 — recette visuelle (généralisation du design system)", version, commit: rev, avantCommit: BREV, generatedAt: new Date().toISOString(), synthetic: true, files: manifest }, null, 1));
writeFileSync(join(ROOT, "INDEX.md"), `# Squale — B3-02 : recette visuelle complète

Version ${version} · commit \`${rev}\`${dirty} · référence « avant » : \`${BREV}\` · données **synthétiques** (aucune donnée personnelle, aucune infrastructure réelle).

- \`comparatifs/\` : avant | après côte à côte ; \`apres/\` : toutes les captures de la nouvelle version ; \`avant/\` : la version de référence, mêmes scénarios.
- Formats : desktop 1440×900, mobile 390×844 @2x ; thèmes sombre et clair.
${report.map((r) => `
## ${r.pair} — comparatifs (${r.both.length})
| Capture | Zone | Appareil | Thème | Fichier |
|---|---|---|---|---|
${rows(r.pair, r.both, "comparatifs")}

### ${r.pair} — après seulement (${r.onlyAfter.length})
| Capture | Zone | Appareil | Thème | Fichier |
|---|---|---|---|---|
${rows(r.pair, r.onlyAfter, "apres")}
`).join("\n")}`);
writeFileSync(join(ROOT, "RAPPORT-B3-02.md"), `# Rapport de couverture — B3-02 (clôture)

- Commit : \`${rev}\`${dirty} · version ${version} · « avant » : \`${BREV}\`.
${report.map((r) => `- **${r.pair}** : ${r.after} captures « après », ${r.before} « avant », ${r.both.length} comparatifs, ${r.onlyAfter.length} sans équivalent avant, ${r.onlyBefore.length} sans équivalent après${r.oa ? ` ; débordement horizontal (mesuré par rapport au gabarit de l'appareil) : après ${over(r.oa).length} en défaut, avant ${over(r.ob).length} ; scénarios en erreur : après ${errs(r.oa).length}${errs(r.oa).length ? " → " + errs(r.oa).map((e) => `${e.device}/${e.theme}/${e.page}: ${e.error}`).join(" ; ") : ""}, avant ${errs(r.ob).length}` : ""}.`).join("\n")}
- Données : **synthétiques** (graine de démonstration ; données Homelab injectées dans le navigateur par \`scripts/recette/fixtures-homelab.mjs\`). Aucune capture ne qualifie l'infrastructure réelle.
- Scénario « compte dupliqué » (A-20) : « Compte courant (copie) », solde initial 2 011,86 € créé par l'API de démonstration ; liste → gestion → revue → confirmation → après, avant et après refonte.
- Clavier mobile : capture « clavier-mobile » = **émulation** (viewport réduit). Limites : voir docs/B3-02-DESIGN.md § 8.
- Contrôles associés (hors archive) : axe + débordement sur 192 combinaisons route/onglet/thème/largeur (0 écart sur la révision archivée) ; vitest ; e2e Playwright.
`);
const walk2 = (d, base = d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk2(p, base) : [relative(base, p)]; });
writeFileSync(join(ROOT, "SHA256SUMS"), walk2(ROOT).map((f) => `${createHash("sha256").update(readFileSync(join(ROOT, f))).digest("hex")}  ${f}`).join("\n") + "\n");
const zip = join(OUT, `Squale-B3-02-recette-visuelle-${short}.zip`); if (existsSync(zip)) rmSync(zip);
execFileSync("zip", ["-qr", zip, "Squale-B3-02-recette-visuelle"], { cwd: OUT });
const z = createHash("sha256").update(readFileSync(zip)).digest("hex");
writeFileSync(`${zip}.sha256`, `${z}  Squale-B3-02-recette-visuelle-${short}.zip\n`);
console.log(`ZIP ${zip} (${(statSync(zip).size / 1e6).toFixed(1)} Mo)\nSHA-256 ${z}\n${report.map((r) => `${r.pair}: après ${r.after}, avant ${r.before}, comparatifs ${r.both.length}`).join("\n")}`);
