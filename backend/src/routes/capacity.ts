import { Router } from "express";
import { z } from "zod";
import { requireRole } from "../middleware/auth.js";
import { getCapacity, setCapacityThresholds } from "../engines/capacity.js";

export const capacityRouter = Router();
capacityRouter.get("/", async (_req, res) => { res.json(await getCapacity()); });

const schema = z.object({ diskWarnPercent: z.number().optional(), diskCritPercent: z.number().optional(), forecastWarnDays: z.number().optional(), minHistoryDays: z.number().optional() });
capacityRouter.put("/thresholds", requireRole("admin"), async (req, res) => {
  const p = schema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try { const t = setCapacityThresholds(p.data, (req as any).auth?.user?.id ?? "admin"); res.json({ thresholds: t, view: await getCapacity(true) }); }
  catch { res.status(400).json({ error: "invalid_thresholds" }); }
});
