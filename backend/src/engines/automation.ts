// Simple auto-remediation rules (section 44's "automatisations", scoped to
// a concrete and bounded interpretation): "if <service|host> stays down for
// N minutes, run <existing level 1/2 action>". Runs on the same cadence as
// the monitoring loop, evaluated against its snapshot.

import { auditRepo, automationRulesRepo, usersRepo, type AutomationRuleRow } from "../db/repo.js";
import { canActOnTarget } from "./authz.js";
import { getSnapshot } from "./monitoring.js";
import { runAction, ACTIONS, dispatchAction } from "./actions.js";

// Identity model: a rule executes with the *current* permissions of its
// author, re-checked on every firing (role for the action + scope for the
// target). A demoted, scoped-down or deleted author therefore silently loses
// the rule's reach; a denial is audited and the rule is disabled.
// Monitoring data older than this is never trusted to fire anything.
const MAX_SNAPSHOT_AGE_MS = 60_000;
const CRITICAL_STATUSES = new Set(["offline"]);
const DEGRADED_STATUSES = new Set(["offline", "degraded", "warning"]);

// ruleId -> timestamp (ms) the condition first became true, or undefined
// while the condition is false. In-memory only: a restart just means a
// rule needs one more sustained period before firing again, which is an
// acceptable reset for a home lab.
const downSince = new Map<string, number>();

async function evaluateRule(rule: AutomationRuleRow): Promise<void> {
  const snapshot = getSnapshot();
  if (Date.now() - new Date(snapshot.generatedAt).getTime() > MAX_SNAPSHOT_AGE_MS) {
    downSince.delete(rule.id); // stale data proves nothing: restart the sustained-period clock
    return;
  }
  const isDown =
    rule.trigger_kind === "service_down"
      ? DEGRADED_STATUSES.has(snapshot.services.find((s) => s.id === rule.trigger_target)?.status ?? "unknown")
      : CRITICAL_STATUSES.has(snapshot.hosts.find((h) => h.id === rule.trigger_target)?.status ?? "unknown");

  if (!isDown) {
    downSince.delete(rule.id);
    return;
  }

  const since = downSince.get(rule.id) ?? Date.now();
  downSince.set(rule.id, since);

  const sustainedMinutes = (Date.now() - since) / 60_000;
  if (sustainedMinutes < rule.trigger_minutes) return;

  if (rule.last_triggered_at) {
    const cooldownMs = rule.cooldown_minutes * 60_000;
    if (Date.now() - new Date(rule.last_triggered_at).getTime() < cooldownMs) return;
  }

  if (!ACTIONS[rule.action_key]) return; // unknown action, skip silently rather than throw in the loop

  automationRulesRepo.markTriggered(rule.id);
  const author = rule.created_by ? usersRepo.findById(rule.created_by) : undefined;
  const display = `Automation: ${rule.name}`;
  if (!author || !canActOnTarget(author, rule.action_key, rule.action_target, snapshot)) {
    auditRepo.record({
      userId: null,
      userDisplayName: display,
      action: rule.action_key,
      target: rule.action_target,
      params: { automationRuleId: rule.id, author: author?.email ?? null },
      result: "denied",
      error: author ? "author_not_permitted" : "author_missing",
    });
    automationRulesRepo.setEnabled(rule.id, false);
    return;
  }
  try {
    await runAction(
      { userId: null, userDisplayName: `${display} (${author.display_name})`, userRole: author.role },
      rule.action_key,
      rule.action_target,
      { automationRuleId: rule.id },
      () => dispatchAction(rule.action_key, rule.action_target)
    );
  } catch {
    // runAction already records the failure in audit_log/events; nothing
    // more to do here, the next eligible tick (after cooldown) will retry.
  }
}

export async function runAutomationTick(): Promise<void> {
  const rules = automationRulesRepo.listEnabled();
  for (const rule of rules) {
    await evaluateRule(rule);
  }
}

export function startAutomationLoop(intervalMs = 30_000): NodeJS.Timeout {
  return setInterval(() => {
    runAutomationTick().catch((err) => {

      console.error("[automation] tick failed", err);
    });
  }, intervalMs);
}
