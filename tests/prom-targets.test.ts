import { describe, expect, it } from "vitest";
import { parseTargets, type PromTarget } from "../backend/src/integrations/prometheus";
import { hostPart, isNodeLike, measureState, resolveTargets, targetState, type ResHost } from "../backend/src/engines/promTargets";

// Qualification scenario (synthetic): the shape of a home lab where every scrape job has its own name. Addresses and names live ONLY in this test.
const T = (job: string, instance: string, health: "up" | "down" = "up", extra: Partial<PromTarget> = {}): PromTarget =>
  ({ job, instance, address: instance, scrapeUrl: `http://${instance}/metrics`, health, lastScrape: new Date(Date.UTC(2026, 11, 21, 12, 0, 0)).toISOString(), scrapeIntervalSec: 15, lastError: "", ...extra });
const NOW = Date.UTC(2026, 11, 21, 12, 0, 10);
const hosts: ResHost[] = [
  { id: "hyp", name: "Hyperviseur", address: "10.0.0.23" },
  { id: "lxc-docker", name: "Docker LXC", address: "10.0.0.24" },
  { id: "pi", name: "Raspberry", address: "10.0.0.52" },
  { id: "nas", name: "NAS", address: "10.0.0.22", expected: "stopped" },
];
const targets = [
  T("node-hyp", "10.0.0.23:9100"), T("node-lxc", "10.0.0.24:9100"), T("node-raspberry", "10.0.0.52:9100"), T("node-nas", "10.0.0.22:9100", "down"),
  T("proxmox", "10.0.0.23:9221", "up", { scrapeUrl: "http://10.0.0.23:9221/pve" }), T("cadvisor", "10.0.0.24:8080"), T("prometheus", "localhost:9090"),
];

describe("hostPart / isNodeLike", () => {
  it("extracts the host of every address shape", () => {
    expect(hostPart("10.0.0.23:9100")).toBe("10.0.0.23");
    expect(hostPart("http://Nas.LAN:9100/metrics")).toBe("nas.lan");
    expect(hostPart("[fe80::1]:9100")).toBe("fe80::1");
    expect(hostPart("fe80::1")).toBe("fe80::1");
    expect(hostPart("")).toBe("");
  });
  it("tells a node exporter from the other exporters of a machine", () => {
    expect(isNodeLike(targets[0])).toBe(true);
    expect(isNodeLike(targets[4])).toBe(false);
    expect(isNodeLike(T("my-node_exporter", "10.0.0.5:19100"))).toBe(true);
  });
});

describe("resolveTargets", () => {
  it("matches by address even when the job name is custom", () => {
    const r = resolveTargets(hosts, targets, []);
    expect(r.map((x) => [x.resourceId, x.status, x.instance])).toEqual([
      ["hyp", "automatic", "10.0.0.23:9100"], ["lxc-docker", "automatic", "10.0.0.24:9100"], ["pi", "automatic", "10.0.0.52:9100"], ["nas", "automatic", "10.0.0.22:9100"],
    ]);
  });
  it("lists the other exporters of the same machine as siblings, never as its metrics", () => {
    const hyp = resolveTargets(hosts, targets, [])[0];
    expect(hyp.siblings.map((s) => s.job)).toEqual(["proxmox"]);
    expect(hyp.candidates).toHaveLength(1);
  });
  it("supports a relabelled instance (friendly name) through the scraped address or a manual association", () => {
    const relabelled = [T("node", "hyperviseur", "up", { address: "10.0.0.23:9100", scrapeUrl: "http://10.0.0.23:9100/metrics" })];
    const auto = resolveTargets([hosts[0]], relabelled, [])[0];
    expect([auto.status, auto.instance]).toEqual(["automatic", "hyperviseur"]);   // the queried label is the relabelled one
    const unrelated = [T("node", "box-7", "up", { address: "10.9.9.9:9100", scrapeUrl: "http://10.9.9.9:9100/metrics" })];
    expect(resolveTargets([hosts[0]], unrelated, [])[0].status).toBe("none");
    const forced = resolveTargets([hosts[0]], unrelated, [{ resourceId: "hyp", instance: "box-7", origin: "manual" }])[0];
    expect([forced.status, forced.instance, forced.vanished]).toEqual(["confirmed", "box-7", false]);
  });
  it("proposes (but does not use) a weak match on a DNS name", () => {
    const named = [T("node", "hyp.lan:9100", "up", { address: "hyp.lan:9100", scrapeUrl: "http://hyp.lan:9100/metrics" })];
    const r = resolveTargets([{ ...hosts[0], name: "hyp" }], named, [])[0];
    expect([r.status, r.instance]).toEqual(["proposed", null]);
    expect(r.candidates[0].via).toBe("dns-name");
  });
  it("proposes a job-name match only as a hypothesis", () => {
    const r = resolveTargets([hosts[1]], [T("node-lxc-docker", "somewhere:9100", "up", { address: "somewhere:9100", scrapeUrl: "http://somewhere:9100/metrics" })], [])[0];
    expect([r.status, r.instance]).toEqual(["proposed", null]);
  });
  it("reports ambiguity instead of picking one, and when one target would feed two machines", () => {
    const two = [T("node-a", "10.0.0.23:9100"), T("node-b", "10.0.0.23:9101", "up", { address: "10.0.0.23:9100" })];
    expect(resolveTargets([hosts[0]], two, [])[0].status).toBe("ambiguous");
    const shared = [{ ...hosts[0], address: "10.0.0.50" }, { ...hosts[1], address: "10.0.0.50" }];
    const r = resolveTargets(shared, [T("node", "10.0.0.50:9100")], []);
    expect(r.map((x) => x.status)).toEqual(["ambiguous", "ambiguous"]);
    expect(r.every((x) => x.instance === null)).toBe(true);
  });
  it("keeps a confirmed association whose target vanished, and says so", () => {
    const r = resolveTargets([hosts[0]], [], [{ resourceId: "hyp", instance: "gone:9100", origin: "manual" }])[0];
    expect([r.status, r.instance, r.vanished]).toEqual(["confirmed", "gone:9100", true]);
  });
  it("does not depend on any resource name or address of a given infrastructure", () => {
    const other = resolveTargets([{ id: "srv", name: "Serveur", address: "172.16.0.9" }], [T("node", "172.16.0.9:9100")], []);
    expect(other[0].status).toBe("automatic");
  });
});

describe("states", () => {
  const r = resolveTargets(hosts, targets, []);
  const by = (id: string) => ({ res: r.find((x) => x.resourceId === id)!, host: hosts.find((h) => h.id === id)! });
  it("collecting / down / voluntary stop are different things", () => {
    expect(targetState(by("hyp").res, by("hyp").host, true, NOW)).toBe("collecting");
    expect(targetState(by("nas").res, by("nas").host, true, NOW)).toBe("voluntary_stop");
    const nasRunning = { ...by("nas").host, expected: "running" as const };
    expect(targetState(by("nas").res, nasRunning, true, NOW)).toBe("down");
  });
  it("a stale scrape is not collecting", () => {
    const stale = resolveTargets([hosts[0]], [T("node", "10.0.0.23:9100", "up", { lastScrape: new Date(NOW - 10 * 60_000).toISOString() })], [])[0];
    expect(targetState(stale, hosts[0], true, NOW)).toBe("stale");
  });
  it("an unreadable Prometheus is unknown, never 'no target'", () => {
    expect(targetState(by("hyp").res, by("hyp").host, false, NOW)).toBe("unreadable");
    expect(measureState("unreadable", "empty")).toBe("unknown");
    expect(measureState("collecting", "error")).toBe("unknown");
  });
  it("absent is never turned into a value", () => {
    expect(measureState("collecting", "empty")).toBe("absent");
    expect(measureState("collecting", "ok")).toBe("available");
    expect(measureState("stale", "ok")).toBe("stale");
    expect(measureState("voluntary_stop", "ok")).toBe("absent");
  });
});

describe("parseTargets", () => {
  it("reads the /api/v1/targets payload and ignores what has no identity", () => {
    const body = { status: "success", data: { activeTargets: [
      { labels: { instance: "10.0.0.23:9100", job: "node-hyp" }, discoveredLabels: { __address__: "10.0.0.23:9100" }, scrapeUrl: "http://10.0.0.23:9100/metrics", health: "up", lastScrape: "2026-12-21T12:00:00Z", scrapeInterval: "15s", lastError: "" },
      { labels: {}, discoveredLabels: {}, scrapeUrl: "", health: "up" },
      { labels: { instance: "x", job: "j" }, discoveredLabels: {}, scrapeUrl: "http://x:1/m", health: "weird", lastScrape: "0001-01-01T00:00:00Z" },
    ] } };
    const out = parseTargets(body);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ job: "node-hyp", instance: "10.0.0.23:9100", health: "up", scrapeIntervalSec: 15 });
    expect(out[1]).toMatchObject({ health: "unknown", lastScrape: null, address: "x:1" });
    expect(parseTargets({})).toEqual([]);
  });
});
