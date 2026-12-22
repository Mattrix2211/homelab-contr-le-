import { describe, expect, it } from "vitest";
import { tally, tallyView, containerResource } from "../frontend/src/lib/tally";

const on = { status: "online" as const, state: "operational" as const };
describe("tally", () => {
  it("counts a voluntary stop apart: 4 / 4, never orange 4 / 5", () => {
    const v = tallyView(tally([on, on, on, on, { status: "offline", state: "stopped" }]));
    expect([v.value, v.of, v.tone, v.sub]).toEqual(["4", "4", "ok", "1 arrêt volontaire"]);
  });
  it("never shows 0 / 12 when nothing could be measured", () => {
    const v = tallyView(tally(Array.from({ length: 12 }, () => ({ status: "unknown" as const, state: "unavailable" as const }))));
    expect(v.value).toBe("—"); expect(v.of).toBeNull(); expect(v.tone).toBe("muted"); expect(v.sub).toContain("état inconnu");
  });
  it("tells a failure, a stale and an unavailable measure apart", () => {
    const v = tallyView(tally([on, { status: "offline", state: "down" }, { status: "unknown", state: "stale" }, { status: "unknown", state: "unavailable" }]));
    expect(v.sub).toBe("1 en panne · 1 mesure périmée · 1 mesure indisponible"); expect(v.tone).toBe("warn");
  });
  it("is critical only when everything measured is down", () => {
    expect(tallyView(tally([{ status: "offline", state: "down" }])).tone).toBe("crit");
  });
  it("maps containers: exited is a stop, unhealthy a degradation", () => {
    expect(containerResource({ state: "exited", status: "online" }).state).toBe("stopped");
    expect(containerResource({ state: "running", status: "online", health: "unhealthy" }).state).toBe("degraded");
  });
});

describe("tally V4: services without a live source are 'non suivis', not unknowns", () => {
  it("9 operational + 2 never-associated services + 1 removed app still unknown: the denominator only holds what is measurable", () => {
    const nc = { status: "unknown" as const, state: "not_configured" as const };
    const v = tallyView(tally([on, on, on, nc, nc, { status: "unknown", state: "unknown" }]));
    expect([v.value, v.of]).toEqual(["3", "4"]);
    expect(v.sub).toBe("1 inconnue · 2 non suivis");
  });
  it("only untracked resources: no ratio, no failure tone", () => {
    const v = tallyView(tally([{ status: "unknown", state: "not_configured" }]));
    expect([v.value, v.of, v.tone, v.sub]).toEqual(["—", null, "muted", "1 non suivi"]);
  });
});
