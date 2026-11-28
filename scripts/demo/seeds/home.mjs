// Demo seed of the "Maison & énergie" module. Talks to the Home Assistant SIMULATOR (scripts/demo/fake-ha.mjs,
// `node scripts/demo/fake-ha.mjs` on port 3103) unless HA_URL/HA_TOKEN point at a real instance.
// All entities and prices are FICTIONAL. Set SEED_HOME=0 to skip.
export default async function seedHome({ call, hid }) {
  if (process.env.SEED_HOME === "0") return;
  await call("PUT", "/integrations/homeassistant", { enabled: true, config: { baseUrl: process.env.HA_URL ?? "http://127.0.0.1:3103" }, secrets: { token: process.env.HA_TOKEN ?? "ha-token" } });
  await call("PUT", `/households/${hid}/modules/home`, { enabled: true });
  const e = (entityId, label, kind, room, commandable = false) => ({ entityId, label, kind, room, commandable });
  await call("PUT", `/home/${hid}/entities`, { entities: [
    e("sensor.salon_temperature", "Température", "temperature", "Salon"), e("sensor.salon_humidite", "Humidité", "humidity", "Salon"),
    e("light.salon", "Lumière", "light", "Salon", true), e("cover.volet_salon", "Volet", "cover", "Salon", true), e("climate.thermostat_salon", "Thermostat", "climate", "Salon", true), e("scene.soiree", "Soirée", "scene", "Salon", true),
    e("sensor.chambre_temperature", "Température", "temperature", "Chambre"), e("sensor.chambre_humidite", "Humidité", "humidity", "Chambre"), e("light.chambre", "Lumière", "light", "Chambre", true),
    e("sensor.cuisine_temperature", "Température", "temperature", "Cuisine"), e("sensor.cuisine_humidite", "Humidité", "humidity", "Cuisine"), e("switch.prise_cafetiere", "Cafetière", "switch", "Cuisine", true),
    e("sensor.cave_temperature", "Température", "temperature", "Cave"),
    e("sensor.compteur_puissance", "Puissance instantanée", "power", "Compteur"), e("sensor.compteur_energie_jour", "Énergie du jour", "energy", "Compteur"),
  ] });
  await call("PUT", `/home/${hid}/energy/settings`, { powerEntity: "sensor.compteur_puissance", energyEntity: "sensor.compteur_energie_jour", tariff: { priceKwh: 0.25, offpeak: { priceKwh: 0.17, start: "22:00", end: "06:00" } } });
  await call("POST", `/home/${hid}/alerts/rules`, { entityId: "sensor.chambre_temperature", op: "lt", threshold: 19 }); // fires on the simulator values: shows an alert
  await call("POST", `/home/${hid}/alerts/rules`, { entityId: "sensor.compteur_puissance", op: "gt", threshold: 3000 });
}
