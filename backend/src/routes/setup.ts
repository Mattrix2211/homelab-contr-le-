import { Router } from "express";
import { userPreferencesRepo } from "../db/repo.js";
import { setupChecklist } from "../engines/setupChecklist.js";

export const setupRouter = Router();

setupRouter.get("/checklist", (req, res) => res.json(setupChecklist(req.auth!.user)));

setupRouter.post("/dismiss", (req, res) => {
  userPreferencesRepo.setSetupDismissed(req.auth!.user.id, true);
  res.json({ ok: true });
});

// "Retrouver les premiers pas" (Paramètres): shows the card again. Nothing else changes.
setupRouter.post("/restore", (req, res) => {
  userPreferencesRepo.setSetupDismissed(req.auth!.user.id, false);
  res.json({ ok: true });
});
