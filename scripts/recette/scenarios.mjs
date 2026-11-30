// B3-02 before/after scenarios: the same user journeys driven on the previous UI ("before") and on the new one ("after"),
// on SYNTHETIC data. Each step returns after the screen is stable; the runner takes the screenshot named <scenario>-<step>.
import { installHomelabFixtures } from "./fixtures-homelab.mjs";

const wait = (p, ms = 700) => p.waitForTimeout(ms);
async function api(ctx, method, path, body) {
  const r = await fetch(ctx.base + "/api" + path, { method, headers: { "content-type": "application/json", cookie: ctx.cookie, "x-csrf-token": ctx.csrf }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); return { status: r.status, json: t ? JSON.parse(t) : {} };
}
const priv = async (ctx) => (await api(ctx, "GET", "/finance/spaces")).json.spaces.find((s) => s.kind === "private").spaceId;

export function scenarios(stage) {
  const NEW = stage !== "before";
  return [
    { id: "organisation-creation", steps: async (page, shot) => {
      await page.goto(ctxBase + "/organisation"); await wait(page);
      await shot("liste");
      if (NEW) { await page.getByRole("button", { name: "Nouvelle tâche" }).first().click(); await wait(page, 500); await page.getByLabel("Titre").fill("Planter les tomates"); await shot("creation"); await page.keyboard.press("Escape"); await wait(page, 300);
        await page.getByRole("button", { name: /Actions pour/ }).first().click(); await wait(page, 300); await shot("menu-actions"); }
      else { await page.getByLabel("Nouvelle tâche").fill("Planter les tomates"); await shot("creation"); }
    } },
    { id: "finances-transaction", steps: async (page, shot) => {
      await page.goto(ctxBase + "/finances"); await page.getByRole("tab", { name: "Comptes" }).click(); await wait(page);
      await shot("comptes");
      if (NEW) { await page.getByRole("button", { name: "Transaction" }).click(); await wait(page, 500); await page.getByLabel("Montant (€)").fill("42,50"); await page.getByLabel("Libellé").fill("Marché"); await shot("saisie"); }
      else await shot("saisie");
    } },
    { id: "finances-compte-duplique", setup: async (ctx) => { const sp = await priv(ctx); const r = await api(ctx, "POST", `/finance/${sp}/accounts`, { name: "Compte courant (copie)", openingBalance: 201186 }); if (r.status !== 201) throw new Error(`setup du compte dupliqué : HTTP ${r.status} ${JSON.stringify(r.json)}`); },
      steps: async (page, shot) => {
        await page.goto(ctxBase + "/finances"); await page.getByRole("tab", { name: "Comptes" }).click(); await wait(page);
        await shot("1-avant-liste");
        await page.getByRole("button", { name: "Gérer" }).click(); await wait(page, 700); await shot("2-gerer-doublon");
        if (NEW) { await page.getByRole("button", { name: "Actions pour Compte courant (copie)" }).click(); await wait(page, 300); await page.getByRole("menuitem", { name: "Supprimer…" }).click(); }
        else await page.locator(".row", { hasText: "Compte courant (copie)" }).getByRole("button", { name: "Supprimer" }).click();
        await wait(page, 900); await shot("3-revue");
        await page.getByRole("checkbox").check(); await page.getByLabel(/Saisissez/).fill("Compte courant (copie)"); await wait(page, 300); await shot("4-confirmation");
        await page.getByRole("button", { name: "Supprimer définitivement" }).click(); await wait(page, 1200); await shot("5-apres");
      } },
    { id: "homelab-etats", fixtures: true, steps: async (page, shot) => { await page.goto(ctxBase + "/homelab"); await wait(page, 1200); await shot("donnees-degradees"); } },
    { id: "homelab-erreur", steps: async (page, shot) => {
      await page.route((u) => u.pathname === "/api/hosts" || u.pathname === "/api/services", (r) => r.fulfill({ status: 502, json: { error: "bad_gateway" } }));
      await page.goto(ctxBase + "/homelab"); await wait(page, 1500); await shot("erreur-collecte");
    } },
    { id: "homelab-chargement", steps: async (page, shot) => {
      await page.route((u) => u.pathname === "/api/hosts" || u.pathname === "/api/services", async (r) => { await new Promise((x) => setTimeout(x, 6000)); r.continue(); });
      await page.goto(ctxBase + "/homelab"); await wait(page, 600); await shot("chargement");
    } },
    { id: "vehicules-ajout", steps: async (page, shot) => {
      await page.goto(ctxBase + "/vehicules"); await wait(page); await shot("liste");
      await page.getByRole("button", { name: /Ajouter un véhicule/ }).first().click(); await wait(page, 700); await shot("ajout");
    } },
    { id: "administration-regle", steps: async (page, shot) => {
      await page.goto(ctxBase + "/administration"); await wait(page, 1000);
      await page.getByRole("button", { name: /Ajouter une règle/ }).first().click(); await wait(page, 600); await shot("formulaire");
    } },
    { id: "administration-utilisateur", steps: async (page, shot) => {
      await page.goto(ctxBase + "/administration"); await wait(page, 1000);
      await page.getByRole("button", { name: /Ajouter un utilisateur/ }).first().click(); await wait(page, 600); await shot("formulaire");
    } },
    { id: "finances-recurrents", steps: async (page, shot) => {
      await page.goto(ctxBase + "/finances"); await page.getByRole("tab", { name: "Récurrents" }).click(); await wait(page, 900); await shot("liste");
      if (NEW) { await page.getByRole("button", { name: /Ajouter/ }).first().click(); await wait(page, 600); await shot("ajout"); }
    } },
    { id: "foyer-membres", steps: async (page, shot) => {
      await page.goto(ctxBase + "/foyer"); await wait(page, 1000); await shot("vue");
      if (NEW) { await page.getByRole("button", { name: /Membre/ }).first().click(); await wait(page, 600); await shot("ajout-membre"); }
    } },
    { id: "clavier-mobile", mobileOnly: true, steps: async (page, shot) => {
      // EMULATION of an on-screen keyboard: the viewport is shrunk (Chromium); a real iOS keyboard behaves differently (see docs/B3-02-DESIGN.md).
      await page.goto(ctxBase + "/organisation"); await wait(page, 800);
      if (!NEW) { await page.getByLabel("Nouvelle tâche").focus(); await page.setViewportSize({ width: 390, height: 430 }); await wait(page, 500); await shot("clavier-ouvert"); return; }
      await page.getByRole("button", { name: "Nouvelle tâche" }).first().click(); await wait(page, 500);
      await page.getByLabel("Titre").focus(); await page.setViewportSize({ width: 390, height: 430 }); await wait(page, 600); await shot("clavier-ouvert");
    } },
    { id: "calendrier-reglages", steps: async (page, shot) => {
      await page.goto(ctxBase + "/calendrier"); await wait(page, 1200); await shot("vue");
      await page.getByRole("button", { name: "Personnaliser" }).click(); await wait(page, 600); await shot("reglages");
    } },
  ];
}
let ctxBase = "";
export const setBase = (b) => { ctxBase = b; };
