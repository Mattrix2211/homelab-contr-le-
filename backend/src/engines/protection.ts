// B3-05d: protected resources. A protected container or guest can never be stopped, restarted, paused or shut down through Squale
// (UI, API, automation, quick action: everything goes through runAction, which asks here).
// MANDATORY protections are computed from the live topology and cannot be removed by anyone; administrators may add their own (stored).
import os from "node:os";
import { randomUUID } from "node:crypto";
import { db } from "../db/client.js";
import { SERVICES } from "../config/registry.js";
import { getSnapshot } from "./monitoring.js";
import { listEdges, listNodes } from "./infra.js";

export interface Protection { id: string; kind: "container" | "guest"; ref: string; label: string; reason: string; mandatory: boolean }
/** Actions that interrupt something. Starting is never blocked. */
export const INTERRUPTING = new Set(["container.stop", "container.restart", "container.pause", "guest.shutdown", "guest.reboot"]);

type Snap = { containers: { id: string; name: string; stack?: string }[] };
const lc = (s: string) => s.toLowerCase();

export function mandatoryProtections(snap: Snap = getSnapshot() as Snap): Protection[] {
  const out = new Map<string, Protection>();
  const add = (kind: "container" | "guest", ref: string, label: string, reason: string) => { const k = `${kind}:${lc(ref)}`; if (!out.has(k)) out.set(k, { id: `m:${k}`, kind, ref, label, reason, mandatory: true }); };
  const host = os.hostname();
  const self = snap.containers.find((c) => c.id.startsWith(host) || host.startsWith(c.id.slice(0, 12)) || c.name === host);
  const extra = (process.env.SQUALE_PROTECTED_CONTAINERS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (self) {
    add("container", self.name, self.name, "Squale lui-même : l’arrêter couperait l’outil qui permet de le relancer");
    if (self.stack) for (const c of snap.containers) if (c.stack === self.stack) add("container", c.name, c.name, "Fait partie de la pile Squale (backend, agent Docker, interface ou proxy d’accès)");
  }
  for (const n of extra) add("container", n, n, "Protégé par SQUALE_PROTECTED_CONTAINERS");
  // the proxy and the DNS that give access to Squale
  for (const s of SERVICES) if (s.id === "npm" || s.id === "adguard") for (const cn of s.containerNames ?? []) if (snap.containers.some((c) => lc(c.name) === lc(cn))) add("container", cn, cn, s.id === "npm" ? "Proxy inverse nécessaire à l’accès à Squale" : "DNS nécessaire à la résolution des noms");
  const nodes = listNodes(); const byId = new Map(nodes.map((n) => [n.id, n]));
  const key = /proxy|npm|caddy|traefik|adguard|dns/i;
  const protectedNodeIds = new Set<string>();
  for (const n of nodes) if (n.type === "service" && n.critical && key.test(n.name)) {
    protectedNodeIds.add(n.id);
    for (const cn of ((n.meta as any)?.containerNames ?? []) as string[]) add("container", cn, cn, /dns|adguard/i.test(n.name) ? "DNS nécessaire à la résolution des noms" : "Proxy nécessaire à l’accès à Squale");
  }
  // the machine (LXC / VM) that hosts the Docker engine, hence Squale
  for (const n of nodes) { const vmid = (n.meta as any)?.vmid; if ((n.meta as any)?.dockerHost && vmid) add("guest", `${(n.kind === "vm" ? "qemu" : "lxc")}/${vmid}`, n.name, "Machine qui héberge Docker, donc Squale"); }
  // indispensable dependencies of what is protected (depends_on edges, one level of chain closure)
  const edges = listEdges().filter((e) => e.kind === "depends_on");
  const queue = [...protectedNodeIds]; const seen = new Set(queue);
  while (queue.length) { const id = queue.shift()!; for (const e of edges) if (e.from === id && !seen.has(e.to)) { seen.add(e.to); queue.push(e.to); const d = byId.get(e.to); if (d) for (const cn of ((d.meta as any)?.containerNames ?? []) as string[]) add("container", cn, cn, `Dépendance indispensable de ${byId.get(id)?.name ?? "une ressource protégée"}`); } }
  return [...out.values()];
}
export function customProtections(): Protection[] {
  return (db.prepare("SELECT * FROM protected_resources ORDER BY created_at").all() as any[]).map((r) => ({ id: r.id, kind: r.kind, ref: r.ref, label: r.ref, reason: r.reason || "Protection ajoutée par un administrateur", mandatory: false }));
}
export function addCustomProtection(kind: "container" | "guest", ref: string, reason: string, by: string): Protection | "exists" {
  if (db.prepare("SELECT 1 FROM protected_resources WHERE kind = ? AND lower(ref) = lower(?)").get(kind, ref)) return "exists";
  const id = randomUUID(); db.prepare("INSERT INTO protected_resources (id, kind, ref, reason, created_by) VALUES (?, ?, ?, ?, ?)").run(id, kind, ref, reason, by);
  return { id, kind, ref, label: ref, reason: reason || "Protection ajoutée par un administrateur", mandatory: false };
}
export function removeCustomProtection(id: string): boolean { return db.prepare("DELETE FROM protected_resources WHERE id = ?").run(id).changes > 0; }
export const allProtections = (snap?: Snap) => [...mandatoryProtections(snap), ...customProtections()];

/** Normalises an action target to what protections are keyed on: a container NAME, or "<qemu|lxc>/<vmid>". */
export function normaliseTarget(actionKey: string, target: string, snap: Snap = getSnapshot() as Snap): { kind: "container" | "guest"; ref: string } | null {
  if (actionKey.startsWith("container.")) return { kind: "container", ref: snap.containers.find((c) => c.id === target || c.name === target)?.name ?? target };
  if (actionKey.startsWith("guest.")) return { kind: "guest", ref: target.replace(":", "/") };
  return null;
}
export function protectionFor(actionKey: string, target: string, snap?: Snap): Protection | null {
  if (!INTERRUPTING.has(actionKey)) return null;
  const t = normaliseTarget(actionKey, target, snap); if (!t) return null;
  return allProtections(snap).find((p) => p.kind === t.kind && lc(p.ref) === lc(t.ref)) ?? null;
}
