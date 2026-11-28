import express, { Router } from "express";
import { createReadStream, existsSync, renameSync, unlinkSync, writeFileSync, mkdirSync } from "node:fs";
import { z } from "zod";
import { auditRepo } from "../db/repo.js";
import { requireRole } from "../middleware/auth.js";
import {
  backupDir, backupPath, cancelStagedRestore, createBackup, isSafeName, listBackups, pendingRestore, stageRestore,
} from "../engines/systemBackup.js";
import { readSchedule, saveSchedule } from "../engines/backupSchedule.js";
import { readRemote, saveRemote, sendToRemote, testRemote, validateRemoteUrl } from "../engines/backupRemote.js";

export const systemBackupsRouter = Router();
systemBackupsRouter.use(requireRole("admin"));

// Overridable so tests do not kill the process.
export const hooks = { exit: () => process.exit(0) };

function audit(req: any, action: string, target: string, params?: Record<string, unknown>, result: "success" | "error" = "success", error?: string) {
  auditRepo.record({ userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, action, target, params, result, error });
}

systemBackupsRouter.get("/", (_req, res) => {
  res.json({ backups: listBackups(), schedule: readSchedule(), pendingRestore: pendingRestore(), remote: readRemote() });
});

const passSchema = z.object({ passphrase: z.string().min(12).max(200) });

systemBackupsRouter.post("/", async (req, res) => {
  const p = passSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "passphrase_too_short" });
  try {
    const r = await createBackup(p.data.passphrase);
    audit(req, "system.backup", r.name, { size: r.size });
    const remote = readRemote().enabled ? await sendToRemote(r.name) : null; // off-server copy, result reported honestly
    res.status(201).json({ ...r, remote });
  } catch (err) {
    audit(req, "system.backup", "manual", undefined, "error", err instanceof Error ? err.message : "failed");
    res.status(500).json({ error: "backup_failed" });
  }
});

systemBackupsRouter.get("/:name/download", (req, res) => {
  if (!isSafeName(req.params.name) || !existsSync(backupPath(req.params.name))) return res.status(404).json({ error: "not_found" });
  audit(req, "system.backup.download", req.params.name);
  res.setHeader("Content-Type", "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${req.params.name}"`);
  createReadStream(backupPath(req.params.name)).pipe(res);
});

systemBackupsRouter.delete("/:name", (req, res) => {
  if (!isSafeName(req.params.name) || !existsSync(backupPath(req.params.name))) return res.status(404).json({ error: "not_found" });
  unlinkSync(backupPath(req.params.name));
  audit(req, "system.backup.delete", req.params.name);
  res.json({ ok: true });
});

// Import an archive made elsewhere (e.g. downloaded earlier) so it can be restored.
systemBackupsRouter.post("/upload", express.raw({ type: "application/octet-stream", limit: "2gb" }), (req, res) => {
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || body.length < 64 || body.subarray(0, 6).toString() !== "MDBK1\n") return res.status(400).json({ error: "backup_invalid" });
  mkdirSync(backupDir(), { recursive: true });
  const name = `md-${new Date().toISOString().replace(/:/g, "-")}.mdbak`;
  writeFileSync(backupPath(name) + ".part", body);
  renameSync(backupPath(name) + ".part", backupPath(name));
  audit(req, "system.backup.upload", name, { size: body.length });
  res.status(201).json({ name });
});

systemBackupsRouter.post("/:name/stage-restore", async (req, res) => {
  const p = passSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  try {
    const r = await stageRestore(req.params.name, p.data.passphrase);
    audit(req, "system.restore.stage", req.params.name, { ...r });
    res.json({ ok: true, ...r });
  } catch (err) {
    const message = err instanceof Error ? err.message : "restore_failed";
    audit(req, "system.restore.stage", req.params.name, undefined, "error", message);
    res.status(message === "not_found" ? 404 : 422).json({ error: message });
  }
});

systemBackupsRouter.delete("/restore/pending", (req, res) => {
  cancelStagedRestore();
  audit(req, "system.restore.cancel", "pending");
  res.json({ ok: true });
});

// The swap itself happens at boot; the process manager (compose `restart: unless-stopped`) brings it back.
systemBackupsRouter.post("/restart", (req, res) => {
  if (!pendingRestore()) return res.status(409).json({ error: "no_pending_restore" });
  audit(req, "system.restore.restart", "process");
  res.json({ ok: true });
  setTimeout(() => hooks.exit(), 500);
});

const scheduleSchema = z.object({
  enabled: z.boolean(),
  everyHours: z.number().int().min(1).max(24 * 30),
  keep: z.number().int().min(1).max(60),
  passphrase: z.string().min(12).max(200).optional(),
});
systemBackupsRouter.put("/schedule", (req, res) => {
  const p = scheduleSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  if (p.data.enabled && !p.data.passphrase && !readSchedule().passphraseSet) return res.status(400).json({ error: "passphrase_required" });
  saveSchedule(p.data);
  audit(req, "system.backup.schedule", "settings", { enabled: p.data.enabled, everyHours: p.data.everyHours, keep: p.data.keep });
  res.json({ ok: true });
});


const remoteSchema = z.object({ enabled: z.boolean(), url: z.string().max(300), username: z.string().max(200), password: z.string().max(300).optional() });
systemBackupsRouter.put("/remote", (req, res) => {
  const p = remoteSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "invalid_input" });
  const bad = p.data.url ? validateRemoteUrl(p.data.url) : null;
  if (bad) return res.status(400).json({ error: bad });
  if (p.data.enabled && !p.data.url) return res.status(400).json({ error: "invalid_url" });
  saveRemote(p.data);
  audit(req, "system.backup.remote", "settings", { enabled: p.data.enabled }); // never the password
  res.json({ ok: true });
});
systemBackupsRouter.post("/remote/test", async (req, res) => {
  const r = await testRemote();
  audit(req, "system.backup.remote.test", "remote", { ok: r.ok }, r.ok ? "success" : "error", r.ok ? undefined : r.message);
  res.status(r.ok ? 200 : 502).json(r);
});
systemBackupsRouter.post("/:name/send-remote", async (req, res) => {
  if (!isSafeName(req.params.name) || !existsSync(backupPath(req.params.name))) return res.status(404).json({ error: "not_found" });
  const r = await sendToRemote(req.params.name);
  audit(req, "system.backup.send-remote", req.params.name, { ok: r.ok }, r.ok ? "success" : "error", r.ok ? undefined : r.message);
  res.status(r.ok ? 200 : 502).json(r);
});
