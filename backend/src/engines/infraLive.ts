// Live state of every topology node (B3-05c: shared by the topology route and the incident engine). Nothing is invented: a node with no source is "unknown".
import type { InfraNode } from "./infra.js";

const RANKS: Record<string, number> = { down: 5, unavailable: 4, degraded: 3, stale: 2, unknown: 1, operational: 0 };
export interface LiveSnap { hosts: any[]; services: any[]; containers: any[] }
export interface LiveGuest { vmid: number; status: string; cpu: number; mem: number; maxmem: number; uptime: number }

/** Returns the function that gives the live part of a node. `fullTech`: a container may be matched by the node's own name. */
export function liveResolver(nodes: InfraNode[], snap: LiveSnap, gs: LiveGuest[], fullTech: boolean): (n: InfraNode, depth?: number) => any {
  const byParent = new Map<string, InfraNode[]>();
  for (const n of nodes) if (n.parentId) byParent.set(n.parentId, [...(byParent.get(n.parentId) ?? []), n]);
  const unknownLive = { status: "unknown", state: "unknown", stateReason: "Aucune source de supervision pour cette ressource", lastSeenAt: null };
  const live = (n: InfraNode, depth = 0): any => {
    if (n.type === "host") { const r: any = snap.hosts.find((h) => h.id === n.id); return r ? pick(r) : unknownLive; }
    if (n.type === "service") {
      const r: any = snap.services.find((s) => s.id === n.id);
      if (r) return pick(r);
      const cn = (n.meta as any)?.containerNames?.[0] ?? (fullTech ? n.name : undefined);
      const c: any = cn ? snap.containers.find((x) => x.name === cn) : undefined;
      return c ? { status: c.status, state: c.status === "online" ? "operational" : c.status === "offline" ? "down" : "degraded", stateReason: c.health ? `Santé Docker : ${c.health}` : undefined, lastSeenAt: null, cpuPercent: c.cpuPercent, uptimeSeconds: c.uptimeSeconds } : unknownLive;
    }
    if (n.kind === "lxc" || n.kind === "vm") {
      const vmid = (n.meta as any)?.vmid; const g = gs.find((x) => x.vmid === vmid);
      return g ? { status: g.status === "running" ? "online" : "offline", state: g.status === "running" ? "operational" : "down", stateReason: g.status === "running" ? undefined : "Invité arrêté", lastSeenAt: null, cpuPercent: Math.round(g.cpu * 10) / 10, ramPercent: g.maxmem ? Math.round((g.mem / g.maxmem) * 1000) / 10 : undefined, uptimeSeconds: g.uptime } : unknownLive;
    }
    if (depth < 3) {   // stack / group: the worst state of what it contains, never an invented "all good"
      const kids = (byParent.get(n.id) ?? []).map((k) => ({ k, l: live(k, depth + 1) }));
      if (kids.length) { const worst = kids.reduce((a, b) => ((RANKS[b.l.state] ?? 1) > (RANKS[a.l.state] ?? 1) ? b : a)); return { ...worst.l, stateReason: worst.l.state === "operational" ? undefined : `${worst.k.name} : ${worst.l.stateReason ?? worst.l.state}`, cpuPercent: undefined, ramPercent: undefined, uptimeSeconds: undefined }; }
    }
    return unknownLive;
  };
  const pick = (r: any) => ({ status: r.status, state: r.state, stateReason: r.stateReason, lastSeenAt: r.lastSeenAt, cpuPercent: r.cpuPercent, ramPercent: r.ramPercent, uptimeSeconds: r.uptimeSeconds });
  return live;
}
