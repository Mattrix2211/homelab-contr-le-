import { randomUUID } from "node:crypto";
import { db } from "./client.js";

export type Role = "viewer" | "operator" | "admin";
export type TechScope = "all" | "restricted";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  role: Role;
  display_name: string;
  tech_scope: TechScope;
  alerts_view?: number;
  created_at: string;
  last_login_at: string | null;
  password_changed_at?: string | null;
}

export const usersRepo = {
  findByEmail(email: string): UserRow | undefined {
    return db.prepare("SELECT * FROM users WHERE email = ?").get(email) as
      | UserRow
      | undefined;
  },
  findById(id: string): UserRow | undefined {
    return db.prepare("SELECT * FROM users WHERE id = ?").get(id) as
      | UserRow
      | undefined;
  },
  setPassword(id: string, passwordHash: string) {
    db.prepare("UPDATE users SET password_hash = ?, password_changed_at = datetime('now') WHERE id = ?").run(passwordHash, id);
  },
  touchLogin(id: string) {
    db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(id);
  },
  list(): UserRow[] {
    return db.prepare("SELECT * FROM users ORDER BY created_at").all() as UserRow[];
  },
  create(email: string, passwordHash: string, role: Role, displayName: string, techScope: TechScope = "all"): string {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO users (id, email, password_hash, role, display_name, tech_scope) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, email, passwordHash, role, displayName, techScope);
    return id;
  },
  setTechScope(id: string, scope: TechScope) {
    db.prepare("UPDATE users SET tech_scope = ? WHERE id = ?").run(scope, id);
  },
  setAlertsView(id: string, on: boolean) {
    db.prepare("UPDATE users SET alerts_view = ? WHERE id = ?").run(on ? 1 : 0, id);
  },
  setRole(id: string, role: Role) {
    db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
  },
  // Deleting a user with foreign_keys=ON (db/client.ts) would otherwise
  // fail outright the moment they have a live session, and would silently
  // orphan the FK constraint check on any audit_log/quick_actions/backups/
  // automation_rules row they created. Sessions are ephemeral and go with
  // them; historical records keep user_display_name (a point-in-time
  // snapshot already stored alongside audit_log.user_id) so nulling the FK
  // there preserves the audit trail instead of erasing it.
  remove(id: string) {
    const tx = db.transaction(() => {
      // credentials of calendar accounts attached to the user's private spaces must not outlive them
      db.prepare("DELETE FROM calendar_accounts WHERE space_id IN (SELECT id FROM spaces WHERE kind = 'private' AND owner_user_id = ?)").run(id);
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
      db.prepare("DELETE FROM user_preferences WHERE user_id = ?").run(id);
      db.prepare("DELETE FROM dashboards WHERE user_id = ?").run(id);
      // an agent never outlives its owner (the decision log is kept: it has no FK on purpose)
      db.prepare("DELETE FROM agent_approvals WHERE mission_id IN (SELECT m.id FROM agent_missions m JOIN agents a ON a.id = m.agent_id WHERE a.owner_user_id = ?)").run(id);
      db.prepare("DELETE FROM agent_missions WHERE agent_id IN (SELECT id FROM agents WHERE owner_user_id = ?)").run(id);
      db.prepare("DELETE FROM agent_grants WHERE agent_id IN (SELECT id FROM agents WHERE owner_user_id = ?)").run(id);
      db.prepare("DELETE FROM agents WHERE owner_user_id = ?").run(id);
      db.prepare("DELETE FROM resource_grants WHERE user_id = ?").run(id);
      // A rule must not outlive the identity that authored it.
      db.prepare("UPDATE automation_rules SET enabled = 0 WHERE created_by = ?").run(id);
      db.prepare("UPDATE audit_log SET user_id = NULL WHERE user_id = ?").run(id);
      db.prepare("UPDATE quick_actions SET created_by = NULL WHERE created_by = ?").run(id);
      db.prepare("UPDATE backups SET created_by = NULL WHERE created_by = ?").run(id);
      db.prepare("UPDATE automation_rules SET created_by = NULL WHERE created_by = ?").run(id);
      db.prepare("DELETE FROM users WHERE id = ?").run(id);
    });
    tx();
  },
  countAdmins(): number {
    const row = db.prepare("SELECT COUNT(*) as n FROM users WHERE role = 'admin'").get() as { n: number };
    return row.n;
  },
};

export interface SessionRow {
  id: string;
  user_id: string;
  csrf_token: string;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
}

export const sessionsRepo = {
  create(userId: string, csrfToken: string, userAgent: string | undefined, ttlHours: number): SessionRow {
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + ttlHours * 3600_000).toISOString();
    db.prepare(
      `INSERT INTO sessions (id, user_id, csrf_token, user_agent, expires_at) VALUES (?, ?, ?, ?, ?)`
    ).run(id, userId, csrfToken, userAgent ?? null, expiresAt);
    return sessionsRepo.findById(id)!;
  },
  findById(id: string): SessionRow | undefined {
    return db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as
      | SessionRow
      | undefined;
  },
  delete(id: string) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
  },
  otherIds(userId: string, keepId: string): string[] {
    return (db.prepare("SELECT id FROM sessions WHERE user_id = ? AND id <> ?").all(userId, keepId) as { id: string }[]).map((r) => r.id);
  },
  deleteByUser(userId: string): number {
    return db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId).changes;
  },
  deleteExpired() {
    db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  },
};

export interface AuditEntry {
  userId: string | null;
  userDisplayName: string;
  action: string;
  target: string;
  params?: Record<string, unknown>;
  result: "success" | "error" | "denied";
  error?: string;
  durationMs?: number;
}

export const auditRepo = {
  record(entry: AuditEntry) {
    db.prepare(
      `INSERT INTO audit_log (id, user_id, user_display_name, action, target, params, result, error, duration_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      randomUUID(),
      entry.userId,
      entry.userDisplayName,
      entry.action,
      entry.target,
      entry.params ? JSON.stringify(entry.params) : null,
      entry.result,
      entry.error ?? null,
      entry.durationMs ?? null
    );
  },
  list(limit = 100) {
    return db
      .prepare("SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ?")
      .all(limit);
  },
};

export interface EventInput {
  category: "alert" | "system" | "action";
  severity: "info" | "warning" | "critical";
  source: string;
  message: string;
  metadata?: Record<string, unknown>;
}

export const eventsRepo = {
  record(input: EventInput) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO events (id, category, severity, source, message, metadata)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.category,
      input.severity,
      input.source,
      input.message,
      input.metadata ? JSON.stringify(input.metadata) : null
    );
    return id;
  },
  list(limit = 200) {
    return db
      .prepare("SELECT * FROM events ORDER BY created_at DESC LIMIT ?")
      .all(limit);
  },
  activeAlerts() {
    return db
      .prepare(
        "SELECT * FROM events WHERE category = 'alert' AND active = 1 ORDER BY created_at DESC"
      )
      .all();
  },
  activeAlertSources(prefix: string): string[] {
    return (db.prepare(`SELECT DISTINCT source FROM events WHERE category = 'alert' AND active = 1 AND source LIKE ?`).all(`${prefix}%`) as { source: string }[]).map((r) => r.source);
  },
  resolveAlertsBySource(source: string) {
    db.prepare(
      `UPDATE events SET active = 0, resolved_at = datetime('now')
       WHERE category = 'alert' AND active = 1 AND source = ?`
    ).run(source);
  },
  hasActiveAlert(source: string, message: string): boolean {
    const row = db
      .prepare(
        `SELECT id FROM events WHERE category = 'alert' AND active = 1 AND source = ? AND message = ?`
      )
      .get(source, message);
    return !!row;
  },
};

export type BackupKind = "homeassistant" | "truenas-snapshot" | "custom";
export type BackupStatus = "success" | "error" | "running";

export interface BackupRow {
  id: string;
  label: string;
  kind: BackupKind;
  target_ref: string | null;
  trigger_url: string | null;
  last_run_at: string | null;
  last_status: BackupStatus | null;
  last_duration_ms: number | null;
  last_size_bytes: number | null;
  last_error: string | null;
  created_by: string | null;
  created_at: string;
}

export const backupsRepo = {
  list(): BackupRow[] {
    return db.prepare("SELECT * FROM backups ORDER BY created_at").all() as BackupRow[];
  },
  findById(id: string): BackupRow | undefined {
    return db.prepare("SELECT * FROM backups WHERE id = ?").get(id) as BackupRow | undefined;
  },
  create(input: { label: string; kind: BackupKind; targetRef?: string; triggerUrl?: string; createdBy: string }) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO backups (id, label, kind, target_ref, trigger_url, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, input.label, input.kind, input.targetRef ?? null, input.triggerUrl ?? null, input.createdBy);
    return id;
  },
  remove(id: string) {
    db.prepare("DELETE FROM backups WHERE id = ?").run(id);
  },
  recordRun(id: string, result: { status: BackupStatus; durationMs?: number; sizeBytes?: number; error?: string }) {
    db.prepare(
      `UPDATE backups SET last_run_at = datetime('now'), last_status = ?, last_duration_ms = ?, last_size_bytes = ?, last_error = ?
       WHERE id = ?`
    ).run(result.status, result.durationMs ?? null, result.sizeBytes ?? null, result.error ?? null, id);
  },
};

export type TriggerKind = "service_down" | "host_down";

export interface AutomationRuleRow {
  id: string;
  name: string;
  trigger_kind: TriggerKind;
  trigger_target: string;
  trigger_minutes: number;
  action_key: string;
  action_target: string;
  cooldown_minutes: number;
  enabled: number;
  last_triggered_at: string | null;
  created_by: string | null;
  created_at: string;
}

export const automationRulesRepo = {
  list(): AutomationRuleRow[] {
    return db.prepare("SELECT * FROM automation_rules ORDER BY created_at").all() as AutomationRuleRow[];
  },
  listEnabled(): AutomationRuleRow[] {
    return db.prepare("SELECT * FROM automation_rules WHERE enabled = 1").all() as AutomationRuleRow[];
  },
  create(input: {
    name: string;
    triggerKind: TriggerKind;
    triggerTarget: string;
    triggerMinutes: number;
    actionKey: string;
    actionTarget: string;
    cooldownMinutes: number;
    createdBy: string;
  }) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO automation_rules (id, name, trigger_kind, trigger_target, trigger_minutes, action_key, action_target, cooldown_minutes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.name,
      input.triggerKind,
      input.triggerTarget,
      input.triggerMinutes,
      input.actionKey,
      input.actionTarget,
      input.cooldownMinutes,
      input.createdBy
    );
    return id;
  },
  setEnabled(id: string, enabled: boolean) {
    db.prepare("UPDATE automation_rules SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id);
  },
  remove(id: string) {
    db.prepare("DELETE FROM automation_rules WHERE id = ?").run(id);
  },
  markTriggered(id: string) {
    db.prepare("UPDATE automation_rules SET last_triggered_at = datetime('now') WHERE id = ?").run(id);
  },
};

export type NotificationKind = "discord" | "homeassistant";
export type Severity = "info" | "warning" | "critical";

export interface NotificationChannelRow {
  id: string;
  kind: NotificationKind;
  target: string;
  min_severity: Severity;
  enabled: number;
  created_at: string;
}

export const notificationChannelsRepo = {
  list(): NotificationChannelRow[] {
    return db.prepare("SELECT * FROM notification_channels ORDER BY created_at").all() as NotificationChannelRow[];
  },
  listEnabled(): NotificationChannelRow[] {
    return db.prepare("SELECT * FROM notification_channels WHERE enabled = 1").all() as NotificationChannelRow[];
  },
  create(input: { kind: NotificationKind; target: string; minSeverity: Severity }) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO notification_channels (id, kind, target, min_severity) VALUES (?, ?, ?, ?)`
    ).run(id, input.kind, input.target, input.minSeverity);
    return id;
  },
  setEnabled(id: string, enabled: boolean) {
    db.prepare("UPDATE notification_channels SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id);
  },
  remove(id: string) {
    db.prepare("DELETE FROM notification_channels WHERE id = ?").run(id);
  },
};

export interface UserPreferencesRow {
  user_id: string;
  appearance: string | null;
  calendar_prefs: string | null;
  home_layout: string | null;
  space_choice: string | null;
  cockpit_layout: string | null;
  display_settings: string | null;
  notifications_last_seen_at: string | null;
  setup_dismissed: number;
  updated_at: string;
}

export const userPreferencesRepo = {
  get(userId: string): UserPreferencesRow | undefined {
    return db.prepare("SELECT * FROM user_preferences WHERE user_id = ?").get(userId) as
      | UserPreferencesRow
      | undefined;
  },
  setCockpitLayout(userId: string, layout: unknown) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, cockpit_layout, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET cockpit_layout = excluded.cockpit_layout, updated_at = datetime('now')`
    ).run(userId, JSON.stringify(layout));
  },
  setDisplaySettings(userId: string, settings: unknown) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, display_settings, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET display_settings = excluded.display_settings, updated_at = datetime('now')`
    ).run(userId, JSON.stringify(settings));
  },
  setAppearance(userId: string, v: unknown) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, appearance, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET appearance = excluded.appearance, updated_at = datetime('now')`
    ).run(userId, JSON.stringify(v));
  },
  setSetupDismissed(userId: string, dismissed: boolean) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, setup_dismissed, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET setup_dismissed = excluded.setup_dismissed, updated_at = datetime('now')`
    ).run(userId, dismissed ? 1 : 0);
  },
  setCalendarPrefs(userId: string, v: unknown) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, calendar_prefs, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET calendar_prefs = excluded.calendar_prefs, updated_at = datetime('now')`
    ).run(userId, JSON.stringify(v));
  },
  setSpaceChoice(userId: string, v: unknown) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, space_choice, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET space_choice = excluded.space_choice, updated_at = datetime('now')`
    ).run(userId, JSON.stringify(v));
  },
  setHomeLayout(userId: string, v: unknown) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, home_layout, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET home_layout = excluded.home_layout, updated_at = datetime('now')`
    ).run(userId, JSON.stringify(v));
  },
  markNotificationsSeen(userId: string) {
    db.prepare(
      `INSERT INTO user_preferences (user_id, notifications_last_seen_at, updated_at) VALUES (?, datetime('now'), datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET notifications_last_seen_at = datetime('now'), updated_at = datetime('now')`
    ).run(userId);
  },
};

export interface QuickActionRow {
  id: string;
  label: string;
  action_key: string;
  target: string;
  sort_order: number;
  created_by: string | null;
}

export const quickActionsRepo = {
  list(): QuickActionRow[] {
    return db.prepare("SELECT * FROM quick_actions ORDER BY sort_order").all() as QuickActionRow[];
  },
  findById(id: string): QuickActionRow | undefined {
    return db.prepare("SELECT * FROM quick_actions WHERE id = ?").get(id) as QuickActionRow | undefined;
  },
  add(label: string, actionKey: string, target: string, createdBy: string) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO quick_actions (id, label, action_key, target, created_by) VALUES (?, ?, ?, ?, ?)`
    ).run(id, label, actionKey, target, createdBy);
    return id;
  },
  remove(id: string) {
    db.prepare("DELETE FROM quick_actions WHERE id = ?").run(id);
  },
};

export type ResourceType = "host" | "service" | "container";
export type GrantLevel = "view" | "operate";
export interface ResourceGrantRow {
  user_id: string;
  resource_type: ResourceType;
  resource_id: string;
  level: GrantLevel;
}

export const grantsRepo = {
  listForUser(userId: string): ResourceGrantRow[] {
    return db.prepare("SELECT user_id, resource_type, resource_id, level FROM resource_grants WHERE user_id = ?").all(userId) as ResourceGrantRow[];
  },
  // Replaces the whole grant set atomically (the admin UI edits it as one form).
  replaceForUser(userId: string, grants: Array<{ resourceType: ResourceType; resourceId: string; level: GrantLevel }>) {
    const tx = db.transaction(() => {
      db.prepare("DELETE FROM resource_grants WHERE user_id = ?").run(userId);
      const ins = db.prepare("INSERT OR REPLACE INTO resource_grants (user_id, resource_type, resource_id, level) VALUES (?, ?, ?, ?)");
      for (const g of grants) ins.run(userId, g.resourceType, g.resourceId, g.level);
    });
    tx();
  },
};

export interface DashboardRow {
  id: string; user_id: string; target: "home" | "homelab"; name: string; position: number; is_default: number;
  schema_version: number; version: number; config: string; created_at: string; updated_at: string;
}
export const dashboardsRepo = {
  list(userId: string, target?: string): DashboardRow[] {
    return (target
      ? db.prepare("SELECT * FROM dashboards WHERE user_id = ? AND target = ? ORDER BY position, created_at").all(userId, target)
      : db.prepare("SELECT * FROM dashboards WHERE user_id = ? ORDER BY target, position, created_at").all(userId)) as DashboardRow[];
  },
  // Always scoped by user: another user's id answers "not found" (404), never 403.
  get(userId: string, id: string): DashboardRow | undefined {
    return db.prepare("SELECT * FROM dashboards WHERE id = ? AND user_id = ?").get(id, userId) as DashboardRow | undefined;
  },
  countForTarget(userId: string, target: string): number {
    return (db.prepare("SELECT COUNT(*) n FROM dashboards WHERE user_id = ? AND target = ?").get(userId, target) as { n: number }).n;
  },
  countForUser(userId: string): number {
    return (db.prepare("SELECT COUNT(*) n FROM dashboards WHERE user_id = ?").get(userId) as { n: number }).n;
  },
  insert(d: { id: string; userId: string; target: string; name: string; position: number; isDefault: boolean; config: unknown }) {
    db.prepare("INSERT INTO dashboards (id, user_id, target, name, position, is_default, config) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(d.id, d.userId, d.target, d.name, d.position, d.isDefault ? 1 : 0, JSON.stringify(d.config));
  },
  // Optimistic concurrency: returns false when `expected` is no longer the stored version.
  update(userId: string, id: string, expected: number, p: { name?: string; config?: unknown }): boolean {
    const r = db.prepare(
      `UPDATE dashboards SET name = COALESCE(?, name), config = COALESCE(?, config), version = version + 1, updated_at = datetime('now')
       WHERE id = ? AND user_id = ? AND version = ?`
    ).run(p.name ?? null, p.config === undefined ? null : JSON.stringify(p.config), id, userId, expected);
    return r.changes === 1;
  },
  setDefault(userId: string, id: string, target: string) {
    db.transaction(() => {
      db.prepare("UPDATE dashboards SET is_default = 0 WHERE user_id = ? AND target = ?").run(userId, target);
      db.prepare("UPDATE dashboards SET is_default = 1 WHERE id = ? AND user_id = ?").run(id, userId);
    })();
  },
  remove(userId: string, id: string) {
    db.prepare("DELETE FROM dashboards WHERE id = ? AND user_id = ?").run(id, userId);
  },
  reorder(userId: string, target: string, ids: string[]) {
    db.transaction(() => ids.forEach((id, i) => db.prepare("UPDATE dashboards SET position = ? WHERE id = ? AND user_id = ? AND target = ?").run(i, id, userId, target)))();
  },
};
