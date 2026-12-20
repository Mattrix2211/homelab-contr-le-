import { Router } from "express";
import { z } from "zod";
import { getNodeStatus, listBackups, listGuests, listStorages, listTasks, performGuestAction, proxmoxAvailable, recentTasks, snapshotCounts } from "../integrations/proxmox.js";
import { runAction } from "../engines/actions.js";
import { hasPermission, proxmoxActionsEnabled } from "../engines/permissions.js";

export const proxmoxRouter = Router();

proxmoxRouter.get("/status", async (_req, res) => {
  if (!proxmoxAvailable()) return res.json({ available: false });
  const node = await getNodeStatus();
  res.json({ available: true, node });
});

// Read-only inventory of the hypervisor. One shared 30 s cache; each section reports its own failure. Allocated is what the guest was given,
// consumed is what it uses now — both as Proxmox reports them, nothing is estimated here.
let overviewCache: { at: number; value: unknown } | null = null;
proxmoxRouter.get("/overview", async (_req, res) => {
  if (!proxmoxAvailable()) return res.json({ available: false, reason: "Intégration Proxmox non configurée" });
  if (overviewCache && Date.now() - overviewCache.at < 30_000) return res.json(overviewCache.value);
  const [node, guests, storages, tasks] = await Promise.all([getNodeStatus(), listGuests(), listStorages(), listTasks()]);
  const backups = storages.ok ? await listBackups(storages.items) : ({ ok: false, error: "Stockages indisponibles" } as const);
  const snaps = await snapshotCounts(guests).catch(() => new Map<number, number | null>());
  const lastBackup = new Map<number, string>();
  if (backups.ok) for (const b of backups.items) if (b.vmid !== null && b.createdAt && (!lastBackup.get(b.vmid) || b.createdAt > lastBackup.get(b.vmid)!)) lastBackup.set(b.vmid, b.createdAt);
  const value = {
    available: true, generatedAt: new Date().toISOString(), node,
    guests: guests.map((g) => ({ vmid: g.vmid, name: g.name, type: g.type, status: g.status, lock: g.lock ?? null, uptime: g.uptime,
      allocated: { memBytes: g.maxmem || null, diskBytes: g.maxdisk || null }, consumed: { cpuPercent: Math.round(g.cpu * 10) / 10, memBytes: g.mem, diskBytes: g.disk },
      snapshots: snaps.has(g.vmid) ? snaps.get(g.vmid) : null, backupsKnown: backups.ok, lastBackupAt: backups.ok ? (lastBackup.get(g.vmid) ?? null) : null })),
    storages, backups: backups.ok ? { ok: true, count: backups.items.length } : backups, tasks,
  };
  overviewCache = { at: Date.now(), value };
  res.json(value);
});

proxmoxRouter.get("/guests", async (_req, res) => {
  const guests = await listGuests();
  res.json({ guests });
});

proxmoxRouter.get("/tasks", async (_req, res) => {
  const tasks = await recentTasks();
  res.json({ tasks });
});

const actionSchema = z.object({
  type: z.enum(["qemu", "lxc"]),
  action: z.enum(["start", "shutdown", "stop", "reboot"]),
});

const ACTION_KEY = {
  start: "guest.start",
  shutdown: "guest.shutdown",
  stop: "guest.shutdown",
  reboot: "guest.reboot",
} as const;

proxmoxRouter.post("/guests/:vmid/actions", async (req, res) => {
  const parsed = actionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });

  // B3-05d: prepared but OFF by default; needs the global switch AND the dedicated permission. Squale never widens the Proxmox token itself.
  if (!proxmoxActionsEnabled()) return res.status(403).json({ error: "proxmox_actions_disabled" });
  if (!hasPermission(req.auth.user, "proxmox.actions")) return res.status(403).json({ error: "permission_required", permission: "proxmox.actions" });
  const vmid = Number(req.params.vmid);
  if (!Number.isFinite(vmid)) return res.status(400).json({ error: "invalid_input" });
  const { type, action } = parsed.data;

  try {
    await runAction(
      { userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, userRole: req.auth.user.role },
      ACTION_KEY[action],
      `${type}/${vmid}`,
      { action },
      () => performGuestAction(type, vmid, action)
    );
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err.status ?? 502).json({ error: err.message ?? "action_failed", ...(err.protection ? { protection: err.protection } : {}) });
  }
});
