import { Router } from "express";
import { z } from "zod";
import { getSnapshot, refreshSnapshot } from "../engines/monitoring.js";
import { getContainerDetail, getContainerLogs, getDockerUsage, performContainerAction, type ContainerAction } from "../integrations/docker.js";
import { abnormalContainers, dockerSummary, THRESHOLDS } from "../engines/dockerInsight.js";
import { clampTail, redactLogs } from "../engines/logRedaction.js";
import { shared } from "../engines/sharedCache.js";
import { runAction } from "../engines/actions.js";
import { hasPermission } from "../engines/permissions.js";
import { canOperateContainer, canViewContainer, filterSnapshot, isFullTech, requireFullTech } from "../engines/authz.js";

export const containersRouter = Router();

containersRouter.get("/", (req, res) => {
  const snapshot = filterSnapshot(req.auth!.user, getSnapshot());
  res.json({ containers: snapshot.containers, generatedAt: snapshot.generatedAt });
});

// Counts and anomalies are computed from what THIS account may see (filtered snapshot): a restricted account never counts anything else.
containersRouter.get("/summary", (req, res) => {
  const snap = filterSnapshot(req.auth!.user, getSnapshot());
  res.json({ summary: dockerSummary(snap.containers), abnormal: abnormalContainers(snap.containers), thresholds: THRESHOLDS, generatedAt: snap.generatedAt });
});

// Disk usage estimate of the engine: read-only, nothing is ever deleted here. Full-technical accounts only (it describes the whole host).
containersRouter.get("/usage", requireFullTech, async (_req, res) => {
  const usage = await shared("docker:usage", 60_000, getDockerUsage);   // raw engine estimate, shared by every viewer for 60 s
  if (!usage) return res.json({ available: false, reason: "Estimation indisponible : agent Docker non joignable ou trop ancien" });
  res.json({ available: true, usage, note: "Estimation fournie par le moteur Docker ; rien n’est supprimé automatiquement." });
});

containersRouter.get("/:id/detail", async (req, res) => {
  const user = req.auth!.user;
  if (!canViewContainer(user, getSnapshot(), req.params.id)) return res.status(404).json({ error: "not_found" });
  const d = await shared(`docker:detail:${req.params.id}`, 10_000, () => getContainerDetail(req.params.id));   // authorisation checked above; field filtering below
  if (!d) return res.json({ available: false, reason: "Détail indisponible : agent Docker non joignable ou trop ancien" });
  // volumes, networks and addresses describe the host layout: only a full-technical account receives them
  const { mounts, networks, ports, restartPolicy, ...safe } = d;
  res.json({ available: true, detail: isFullTech(user) ? d : safe });
});

containersRouter.get("/:id/logs", async (req, res) => {
  if (!hasPermission(req.auth!.user, "logs.view")) return res.status(403).json({ error: "permission_required", permission: "logs.view" });
  if (!canViewContainer(req.auth!.user, getSnapshot(), req.params.id)) return res.status(404).json({ error: "not_found" });
  try {
    const raw = await getContainerLogs(req.params.id, clampTail(req.query.tail));
    const { text, redacted, truncated } = redactLogs(raw);
    res.json({ logs: text, redacted, truncated });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "logs_unavailable" });
  }
});

const actionSchema = z.object({
  action: z.enum(["start", "stop", "restart", "pause", "unpause"]),
});

const ACTION_KEY: Record<ContainerAction, string> = {
  start: "container.start",
  stop: "container.stop",
  restart: "container.restart",
  pause: "container.pause",
  unpause: "container.unpause",
};

containersRouter.post("/:id/actions", async (req, res) => {
  const parsed = actionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "invalid_input" });
  if (!req.auth) return res.status(401).json({ error: "unauthenticated" });

  if (!canViewContainer(req.auth.user, getSnapshot(), req.params.id)) return res.status(404).json({ error: "not_found" });
  if (req.auth.user.role !== "viewer" && !canOperateContainer(req.auth.user, getSnapshot(), req.params.id)) {
    return res.status(403).json({ error: "scope_restricted" });
  }

  const { action } = parsed.data;
  const actionKey = ACTION_KEY[action];
  const containerId = req.params.id;

  try {
    await runAction(
      { userId: req.auth.user.id, userDisplayName: req.auth.user.display_name, userRole: req.auth.user.role },
      actionKey,
      containerId,
      { action },
      () => performContainerAction(containerId, action)
    );
    await refreshSnapshot();
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err.status ?? 502).json({ error: err.message ?? "action_failed", ...(err.protection ? { protection: err.protection } : {}) });
  }
});
