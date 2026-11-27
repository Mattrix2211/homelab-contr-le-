import { Router } from "express";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { requireRole } from "../middleware/auth.js";
import { describeIntegrations, rotateSecrets, saveIntegration, testIntegration } from "../integrations/settings.js";

export const integrationsRouter = Router();

// Admin-only. Secrets are write-only: the API reports `secretSet` booleans.
integrationsRouter.get("/", requireRole("admin"), (_req, res) => {
  res.json({ integrations: describeIntegrations() });
});

const saveSchema = z.object({
  enabled: z.boolean().optional(),
  config: z.record(z.string(), z.union([z.string().max(500), z.boolean()])).optional(),
  secrets: z.record(z.string(), z.string().max(2000).nullable()).optional(),
});

function audit(req: any, action: string, target: string, params?: Record<string, unknown>, result: "success" | "error" = "success", error?: string) {
  auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target, params, result, error });
}

integrationsRouter.put("/:id", requireRole("admin"), (req, res) => {
  const parsed = saveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  const out = saveIntegration(req.params.id, parsed.data, req.auth!.user.id);
  if (out.error) return res.status(out.error === "not_found" ? 404 : 400).json({ error: out.error });
  // Audit names the fields touched, never their values.
  audit(req, "integration.update", req.params.id, {
    enabled: parsed.data.enabled,
    config: Object.keys(parsed.data.config ?? {}),
    secrets: Object.keys(parsed.data.secrets ?? {}),
  });
  res.json({ ok: true });
});

integrationsRouter.post("/:id/test", requireRole("admin"), async (req, res) => {
  const result = await testIntegration(req.params.id);
  if (!result) return res.status(404).json({ error: "not_found" });
  audit(req, "integration.test", req.params.id, { ok: result.ok }, result.ok ? "success" : "error", result.ok ? undefined : result.message);
  res.json(result);
});

integrationsRouter.post("/secrets/rotate", requireRole("admin"), (req, res) => {
  const out = rotateSecrets();
  audit(req, "secrets.rotate", "vault", { keyId: out.keyId, reencrypted: out.reencrypted });
  res.json({ ok: true, ...out });
});
