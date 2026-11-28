export const SHOTS = [
  { module: "organisation", name: "calendrier", path: "/calendrier", full: true, steps: async (p) => { await p.getByRole("gridcell").first().waitFor(); } },
  { module: "organisation", name: "calendriers-connectes", path: "/calendrier", full: true, steps: async (p) => { await p.getByRole("button", { name: "Gérer les calendriers connectés" }).click(); await p.getByText("Calendriers connectés").waitFor(); } },
];
