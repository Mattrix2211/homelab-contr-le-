export const SHOTS = [
  { module: "automatisations", name: "liste", path: "/automatisations", full: true, steps: async (p) => { await p.getByText("Courses automatiques").waitFor(); } },
  { module: "automatisations", name: "editeur", path: "/automatisations", steps: async (p) => { await p.getByRole("button", { name: "Nouvelle automatisation" }).click(); await p.getByRole("dialog").waitFor(); } },
];
