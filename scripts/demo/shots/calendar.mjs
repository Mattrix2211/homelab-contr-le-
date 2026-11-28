// Calendar: the four Calendar Card Pro views + the classic fallback + settings panel.
const setPrefs = (view, extra = {}) => async (p) => {
  await p.evaluate(async ({ view, extra }) => {
    const me = await (await fetch("/api/auth/me")).json();
    await fetch("/api/preferences/calendar", { method: "PUT", headers: { "content-type": "application/json", "x-csrf-token": me.csrfToken }, body: JSON.stringify({ view, firstDay: "monday", weekNumbers: false, engine: "pro", sourceColors: {}, hidden: [], ...extra }) });
  }, { view, extra });
  await p.reload();
  if (extra.engine !== "classic") await p.getByTestId("calendar-card-pro").waitFor();
  await p.waitForTimeout(1200);
};
export const SHOTS = [
  { module: "organisation", name: "calendrier-mois", path: "/calendrier", full: true, steps: setPrefs("month") },
  { module: "organisation", name: "calendrier-semaine-grille", path: "/calendrier", full: true, steps: setPrefs("grid") },
  { module: "organisation", name: "calendrier-semaine-colonnes", path: "/calendrier", full: true, steps: setPrefs("column") },
  { module: "organisation", name: "calendrier-agenda", path: "/calendrier", full: true, steps: setPrefs("list") },
  { module: "organisation", name: "calendrier-classique", path: "/calendrier", full: true, steps: async (p) => { await setPrefs("month", { engine: "classic" })(p).catch(() => {}); await p.getByRole("gridcell").first().waitFor(); } },
  { module: "organisation", name: "calendrier-personnaliser", path: "/calendrier", full: true, steps: async (p) => { await setPrefs("month")(p); await p.getByRole("button", { name: "Personnaliser" }).click(); await p.waitForTimeout(400); } },
  { module: "organisation", name: "calendriers-connectes", path: "/calendrier", full: true, steps: async (p) => { await p.getByRole("button", { name: "Gérer les calendriers connectés" }).click(); await p.getByText("Calendriers connectés").waitFor(); } },
];
