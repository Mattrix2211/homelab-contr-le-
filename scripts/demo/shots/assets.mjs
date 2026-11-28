// Captures des modules « actifs ». `module` = nom du dossier dans docs/demo/.
const open = (name) => async (page) => {
  await page.getByRole("button", { name: `Ouvrir ${name}` }).click();
  await page.waitForLoadState("networkidle");
};
export const SHOTS = [
  { module: "vehicules", name: "liste", path: "/vehicules", full: true },
  { module: "vehicules", name: "detail", path: "/vehicules", full: true, steps: open("Renault Clio") },
  { module: "animaux", name: "liste", path: "/animaux", full: true },
  { module: "animaux", name: "detail", path: "/animaux", full: true, steps: open("Milo") },
  { module: "immobilier", name: "liste", path: "/immobilier", full: true },
  { module: "immobilier", name: "detail", path: "/immobilier", full: true, steps: open("Studio rue des Lilas") },
];
