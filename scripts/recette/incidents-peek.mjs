// Checks the grouped-incident behaviour on the synthetic infra: node scripts/recette/incidents-peek.mjs
import { ADMIN, login, api } from "./lib-recette.mjs";
const ctl = (s) => fetch(`http://127.0.0.1:4090/scenario/${s}`).then((r) => r.text());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const admin = await login(ADMIN);
const get = async (p) => { const r = await api("GET", p, undefined, admin); return r.json; };
for (const sc of ["hypervisor-outage", "probe-conflict", "functional"]) {
  console.log(await ctl(sc)); await sleep(24000);
  const l = await get("/incidents"); console.log(sc, JSON.stringify((l.incidents ?? l).map?.((i) => [i.kind, i.status, i.rootName ?? i.root_name, i.members?.length]) ?? l).slice(0, 400));
}
