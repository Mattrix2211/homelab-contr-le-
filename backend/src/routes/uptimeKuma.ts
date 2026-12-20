import { Router } from "express";
import { getMonitors, readAllKuma, uptimeKumaAvailable } from "../integrations/uptimeKuma.js";

export const uptimeKumaRouter = Router();

uptimeKumaRouter.get("/monitors", async (_req, res) => {
  if (!uptimeKumaAvailable()) return res.json({ available: false, monitors: [] });
  const instances = await readAllKuma();
  // `monitors`: the first instance, as before; `instances`: every instance with its vantage point, freshness and error (B3-05c)
  res.json({ available: true, monitors: await getMonitors(), instances });
});
