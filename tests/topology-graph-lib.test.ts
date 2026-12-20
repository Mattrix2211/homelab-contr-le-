import { describe, expect, it } from "vitest";
import type { InfraEdge, InfraNode } from "../frontend/src/api/types";
import { autoLayout, impactedBy, rootProblems, matchesState, NODE } from "../frontend/src/lib/topologyLayout";
import { techIcon } from "../frontend/src/lib/techIcons";

const N = (id: string, kind: string, parentId: string | null, state = "operational", extra: Partial<InfraNode> = {}): InfraNode => ({
  id, type: "device", kind, name: id, icon: null, role: "", address: "", review: "accepted", expected: "running", critical: false, parentId,
  live: { status: state === "operational" ? "online" : state === "down" ? "offline" : "unknown", state: state as never }, ...extra });
const nodes = [N("pve", "proxmox", null, "down"), N("ct", "lxc", "pve", "down"), N("dock", "docker-host", "ct", "down"), N("c1", "container", "dock", "down"), N("c2", "container", "dock"), N("nas", "truenas", null)];
const edges: InfraEdge[] = [{ id: "e", from: "c2", to: "nas", kind: "depends_on" }];

describe("topology graph library", () => {
  it("lays out left to right: a child is always to the right of its host, nothing overlaps", () => {
    const { pos } = autoLayout(nodes, new Set());
    expect(pos.get("ct")!.x).toBeGreaterThan(pos.get("pve")!.x); expect(pos.get("c1")!.x).toBeGreaterThan(pos.get("dock")!.x);
    const a = pos.get("c1")!, b = pos.get("c2")!; expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(NODE.h);
  });
  it("a manual position wins over the computed one, and folding hides the subtree with its count", () => {
    const moved = nodes.map((n) => (n.id === "c2" ? { ...n, layout: { x: 5, y: 7 } } : n));
    expect(autoLayout(moved, new Set()).pos.get("c2")).toEqual({ x: 5, y: 7 });
    const r = autoLayout(nodes, new Set(["ct"]));
    expect(r.shown.map((n) => n.id)).toEqual(expect.not.arrayContaining(["dock", "c1", "c2"])); expect(r.hiddenKids.get("ct")).toBe(3);
  });
  it("propagation follows hosting and declared dependencies only, never invents a relation", () => {
    expect([...impactedBy(nodes, edges, new Set(["pve"]))].sort()).toEqual(["c1", "c2", "ct", "dock"]);
    expect([...impactedBy(nodes, edges, new Set(["nas"]))]).toEqual(["c2"]);   // c2 depends on the NAS
    expect(impactedBy(nodes, [], new Set(["nas"])).size).toBe(0);               // without the declared edge nothing is implied
  });
  it("the root problem is the failing resource whose own host is healthy", () => {
    expect([...rootProblems(nodes)]).toEqual(["pve"]);
  });
  it("state filters", () => {
    expect(matchesState(N("a", "lxc", null, "stopped"), "stopped")).toBe(true); expect(matchesState(N("a", "lxc", null, "stopped"), "problems")).toBe(false);
    expect(matchesState(N("a", "lxc", null, "unknown"), "unknown")).toBe(true);
  });
  it("recognises a technology from its name or image, otherwise an equipment icon — no invented brand", () => {
    expect(techIcon({ kind: "container", type: "service", name: "grafana", role: "", address: "", meta: {} }).label).toBe("Grafana");
    expect(techIcon({ kind: "container", type: "service", name: "x", role: "", address: "", meta: { image: "ghcr.io/home-assistant/home-assistant:stable" } }).label).toBe("Home Assistant");
    const g = techIcon({ kind: "container", type: "service", name: "mon-appli-maison", role: "", address: "", meta: {} });
    expect(g.brand).toBe(false); expect(g.label).toBe("Conteneur");
  });
  it("stays fast on a large infrastructure (600 resources: 4 hypervisors, 40 LXC, 80 stacks, 475 containers)", () => {
    const big: InfraNode[] = [];
    for (let h = 0; h < 4; h++) { big.push(N(`h${h}`, "proxmox", null));
      for (let l = 0; l < 10; l++) { const lx = `h${h}l${l}`; big.push(N(lx, "lxc", `h${h}`), N(`${lx}d`, "docker-host", lx));
        for (let s = 0; s < 2; s++) { const st = `${lx}s${s}`; big.push(N(st, "stack", `${lx}d`)); for (let c = 0; c < 6; c++) big.push(N(`${st}c${c}`, "container", st)); } } }
    expect(big.length).toBeGreaterThan(550);
    const t0 = performance.now(); const r = autoLayout(big, new Set()); const ms = performance.now() - t0;
    expect(r.shown.length).toBe(big.length); expect(ms).toBeLessThan(1500);
    const folded = autoLayout(big, new Set(big.filter((n) => n.kind === "stack").map((n) => n.id)));
    expect(folded.shown.length).toBeLessThan(big.length / 2);   // folding the stacks keeps the first view readable
  });
});
