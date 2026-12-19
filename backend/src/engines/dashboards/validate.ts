import { catalogEntry } from "./catalog.js";
import { blockedReason } from "./access.js";
import { configSchema, normalizeLayouts, type DashboardConfig, type Target } from "./model.js";
import type { Principal, SnapshotLike } from "../authz.js";

export type ValidationError = { status: 400 | 403; error: "invalid_input" | "forbidden"; detail?: string };

/**
 * Validates a config coming from a client: structure, known types valid for the target, settings schema,
 * and CURRENT access of the user to every type and every referenced resource.
 * A refused resource always answers the same generic 403 (no hint whether the resource exists).
 */
export function validateConfig(p: Principal, target: Target, raw: unknown, snap: SnapshotLike, existing?: DashboardConfig): { ok: true; config: DashboardConfig } | { ok: false; err: ValidationError } {
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, err: { status: 400, error: "invalid_input", detail: parsed.error.issues[0]?.message } };
  const cfg = parsed.data;
  for (const it of cfg.items) {
    const e = catalogEntry(it.type);
    if (!e || !e.targets.includes(target)) return { ok: false, err: { status: 400, error: "invalid_input", detail: "unknown_type" } };
    const s = e.settings.safeParse(it.settings);
    if (!s.success) return { ok: false, err: { status: 400, error: "invalid_input", detail: "invalid_settings" } };
    it.settings = s.data;
    // an item already stored unchanged may stay even if the user lost access since (the widget shows "not accessible"); nothing NEW can be granted this way
    const unchanged = existing?.items.some((o) => o.id === it.id && o.type === it.type && JSON.stringify(o.settings) === JSON.stringify(it.settings));
    if (!unchanged && blockedReason(p, it, snap)) return { ok: false, err: { status: 403, error: "forbidden" } };
  }
  return { ok: true, config: normalizeLayouts(cfg) };
}
