// Screenshot matrix shared by scripts/demo/shots.mjs (gallery) and scripts/recette/capture.mjs (visual acceptance archive).
// Each shot: module folder, file stem, route, optional steps (run before the capture), fullPage.
export const SHOTS = [
  { module: "home", name: "accueil", path: "/" },
  { module: "home", name: "foyer", path: "/foyer", full: true },
  { module: "finance", name: "vue-ensemble", path: "/finances", full: true },
  { module: "finance", name: "comptes", path: "/finances", tab: "Comptes", full: true },
  { module: "finance", name: "budget", path: "/finances", tab: "Budget", full: true },
  { module: "finance", name: "recurrents", path: "/finances", tab: "Récurrents", full: true },
  { module: "finance", name: "credits-epargne", path: "/finances", tab: "Crédits & épargne", full: true },
  { module: "finance", name: "regles", path: "/finances", tab: "Règles", full: true },
  { module: "finance", name: "import", path: "/finances", tab: "Import", full: true },
  { module: "food", name: "stock", path: "/alimentation", full: true },
  { module: "food", name: "courses", path: "/alimentation", tab: "Courses", full: true },
  { module: "food", name: "recettes", path: "/alimentation", tab: "Recettes", full: true },
  { module: "food", name: "planning", path: "/alimentation", tab: "Planning", full: true },
  { module: "food", name: "scanner", path: "/alimentation", tab: "Scanner", full: true, steps: async (p) => { await p.getByLabel("Ou saisir le code").fill("3017620422003"); await p.getByRole("button", { name: "Chercher", exact: true }).click(); await p.getByRole("status").waitFor(); } },
  { module: "organisation", name: "taches", path: "/organisation", full: true },
  { module: "organisation", name: "projets", path: "/organisation", tab: "Projets", full: true },
  { module: "homelab", name: "cockpit", path: "/homelab", full: true },
  { module: "settings", name: "parametres", path: "/parametres", full: true },
  { module: "settings", name: "administration-sauvegardes", path: "/administration", full: true },
  ...(process.env.EXTRA_SHOTS ? JSON.parse(process.env.EXTRA_SHOTS) : []),
];
// pluggable module shots: scripts/demo/shots/*.mjs, each `export const SHOTS = [{ module, name, path, tab?, full?, steps? }]`
{
  const { readdirSync } = await import("node:fs");
  const dir = new URL("./shots/", import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".mjs")).sort()) SHOTS.push(...(await import(new URL(f, dir))).SHOTS);
}
