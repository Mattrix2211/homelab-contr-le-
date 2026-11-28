// Données de démonstration FICTIVES : véhicules, animaux, bien locatif (moteur « actifs »).
// Idempotent : ne recrée rien si l'espace commun contient déjà des actifs du type.
export default async function seedAssets({ call, hid, today, rnd }) {
  const r = typeof rnd === "function" ? rnd : Math.random;
  const iso = (d) => d.toISOString().slice(0, 10);
  const off = (days) => iso(new Date(today.getTime() + days * 86400000));
  const eur = (x) => Math.round(x * 100);

  for (const m of ["vehicles", "pets", "property"]) await call("PUT", `/households/${hid}/modules/${m}`, { enabled: true });
  const spaceOf = async (kind) => (await call("GET", `/assets/spaces?kind=${kind}`)).json.spaces.find((s) => s.kind === "common").spaceId;
  const existing = async (space, kind) => (await call("GET", `/assets/${space}/assets?kind=${kind}`)).json.assets;
  const mkAsset = async (space, kind, name, data) => (await call("POST", `/assets/${space}/assets`, { kind, name, data })).json.id;
  const rec = (space, id, body) => call("POST", `/assets/${space}/assets/${id}/records`, body);

  // ---------- véhicules ----------
  const vs = await spaceOf("vehicle");
  if ((await existing(vs, "vehicle")).length === 0) {
    const cars = [
      { name: "Renault Clio", data: { plate: "AB-123-CD", make: "Renault", model: "Clio V", year: 2019, purchaseCents: eur(13800) }, km0: 48200, cons: 6.2, price: 1.82, step: 640, ct: off(38), insurance: eur(612), insuranceDue: off(96), service: off(-12), serviceKm: 62000 },
      { name: "Peugeot 308 SW", data: { plate: "EF-456-GH", make: "Peugeot", model: "308 SW", year: 2016, purchaseCents: eur(11500) }, km0: 112400, cons: 5.1, price: 1.71, step: 820, ct: off(-9), insurance: eur(548), insuranceDue: off(214), service: off(54), serviceKm: 130000 },
    ];
    for (const c of cars) {
      const id = await mkAsset(vs, "vehicle", c.name, c.data);
      let km = c.km0;
      await rec(vs, id, { kind: "odometer", date: off(-330), value: km });
      for (let i = 0; i < 11; i++) {
        const km_i = Math.round(c.step * (0.85 + r() * 0.3));
        km += km_i;
        const liters = Math.round(((km_i * (c.cons + (r() - 0.5))) / 100) * 100) / 100;
        await rec(vs, id, { kind: "fuel", date: off(-310 + i * 28), value: liters, amountCents: Math.round(liters * (c.price + (r() - 0.5) * 0.1) * 100), odometerKm: km, note: i % 3 === 0 ? "Station supermarché" : "" });
      }
      await rec(vs, id, { kind: "odometer", date: off(-3), value: km + 120 });
      await rec(vs, id, { kind: "maintenance", date: off(-120), amountCents: eur(189 + Math.round(r() * 60)), note: "Vidange + filtres", odometerKm: c.km0 + 3600, dueDate: c.service, nextKm: c.serviceKm });
      await rec(vs, id, { kind: "maintenance", date: off(-200), amountCents: eur(412), note: "Pneus avant (x2)", odometerKm: c.km0 + 2300 });
      await rec(vs, id, { kind: "insurance", date: off(-269), amountCents: c.insurance, note: "Assurance tous risques", dueDate: c.insuranceDue });
      await rec(vs, id, { kind: "inspection", date: off(-330), amountCents: eur(78), note: "Contrôle technique", dueDate: c.ct });
      await rec(vs, id, { kind: "expense", date: off(-90), amountCents: eur(24.5), note: "Péage vacances" });
    }
  }

  // ---------- animaux ----------
  const ps = await spaceOf("pet");
  if ((await existing(ps, "pet")).length === 0) {
    const pets = [
      { name: "Milo", data: { species: "Chien", breed: "Border collie", birthDate: off(-365 * 4 - 40), chipId: "250268500123456" }, kg: 18.4, dv: 24, dd: -20, da: 12, vet: 21 },
      { name: "Nala", data: { species: "Chat", breed: "Européen", birthDate: off(-365 * 6 - 100), chipId: "250268500654321" }, kg: 4.1, dv: 150, dd: 34, da: -6, vet: null },
    ];
    for (const p of pets) {
      const id = await mkAsset(ps, "pet", p.name, p.data);
      for (let i = 0; i < 9; i++) await rec(ps, id, { kind: "weight", date: off(-240 + i * 30), value: Math.round((p.kg + (i - 4) * 0.08 + (r() - 0.5) * 0.15) * 100) / 100 });
      await rec(ps, id, { kind: "vaccine", date: off(-365 + p.dv), amountCents: eur(58), note: p.name === "Milo" ? "CHPPi + leptospirose" : "Typhus + coryza", dueDate: off(p.dv) });
      await rec(ps, id, { kind: "deworming", date: off(-90 + p.dd), amountCents: eur(14.9), note: "Comprimé", dueDate: off(p.dd) });
      await rec(ps, id, { kind: "antiparasitic", date: off(-30 + p.da), amountCents: eur(27), note: "Pipette anti-puces/tiques", dueDate: off(p.da + 30) });
      if (p.vet !== null) await rec(ps, id, { kind: "vet", date: off(-70), amountCents: eur(64), note: "Contrôle annuel", dueDate: off(p.vet) });
      for (let i = 0; i < 4; i++) await rec(ps, id, { kind: "food", date: off(-110 + i * 35), amountCents: eur(p.name === "Milo" ? 52 + r() * 4 : 31 + r() * 3), note: p.name === "Milo" ? "Croquettes 12 kg" : "Croquettes 4 kg" });
    }
  }

  // ---------- immobilier ----------
  const hs = await spaceOf("property");
  if ((await existing(hs, "property")).length === 0) {
    const id = await mkAsset(hs, "property", "Studio rue des Lilas", { address: "12 rue des Lilas, 69003 Lyon", purchaseCents: eur(142000), valueCents: eur(158000) });
    for (let i = 0; i < 12; i++) {
      const date = off(-i * 30 - 4);
      await rec(hs, id, { kind: "rent", date, amountCents: eur(i >= 8 ? 640 : 615), note: "Loyer hors charges" });
      await rec(hs, id, { kind: "charges", date, amountCents: eur(85 + Math.round(r() * 12)), note: "Copropriété + eau" });
      await rec(hs, id, { kind: "loan", date, amountCents: eur(410), note: "Mensualité du crédit" });
    }
    await rec(hs, id, { kind: "tax", date: off(-60), amountCents: eur(870), note: "Taxe foncière" });
    await rec(hs, id, { kind: "works", date: off(-150), amountCents: eur(2350), note: "Remplacement du chauffe-eau", dueDate: off(20) });
    await rec(hs, id, { kind: "works", date: off(-40), amountCents: eur(980), note: "Peinture entre deux locataires" });
    await rec(hs, id, { kind: "maintenance", date: off(-200), amountCents: eur(120), note: "Entretien chaudière", dueDate: off(165) });
  }
}
