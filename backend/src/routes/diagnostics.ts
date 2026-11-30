import { Router } from "express";
import { auditRepo } from "../db/repo.js";
import { requireRole } from "../middleware/auth.js";
import { requireFullTech } from "../engines/authz.js";
import { anonymize, integrationValues, runDiagnostics, type Report } from "../engines/diagnostics.js";
import { getSnapshot } from "../engines/monitoring.js";
import { listNodes } from "../engines/infra.js";

export const diagnosticsRouter = Router();
let last: Report | null = null; let lastAt = 0;
const audit = (req: any, action: string) => auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target: "diagnostics", result: "success" });
const names = () => { const s = getSnapshot(); return [...integrationValues(), ...s.hosts.map((h) => h.name), ...s.services.map((x) => x.name), ...s.containers.map((c) => c.name), ...listNodes({ includeInactive: true }).flatMap((n) => [n.name, n.address])].filter(Boolean) as string[]; };

diagnosticsRouter.use(requireRole("admin"), requireFullTech);
diagnosticsRouter.get("/", (_req, res) => res.json({ report: last }));
// Read-only, but each run calls every enabled integration: at most one run every 5 seconds.
diagnosticsRouter.post("/run", async (req, res) => {
  if (Date.now() - lastAt < 5000 && last) return res.json({ report: last, cached: true });
  last = await runDiagnostics(); lastAt = Date.now(); audit(req, "diagnostics.run");
  res.json({ report: last, cached: false });
});
diagnosticsRouter.get("/export", async (req, res) => {
  if (!last || Date.now() - lastAt > 60_000) { last = await runDiagnostics(); lastAt = Date.now(); }
  audit(req, "diagnostics.export");
  res.setHeader("Content-Disposition", `attachment; filename="squale-diagnostic-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(anonymize(last, names()));
});
