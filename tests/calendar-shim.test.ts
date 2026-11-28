import { describe, it, expect } from "vitest";
import { createHass, toHaEvent } from "../frontend/src/calendar/shim";

const item = (o: object) => ({ id: "x", source: "task", title: "T", start: "2026-03-28", end: null, allDay: true, ...o }) as never;

describe("Calendar Card Pro shim", () => {
  it("all-day events get an exclusive end date", () => {
    expect(toHaEvent(item({}))).toMatchObject({ start: { date: "2026-03-28" }, end: { date: "2026-03-29" } });
    expect(toHaEvent(item({ start: "2026-03-28", end: "2026-03-31" })).end).toEqual({ date: "2026-03-31" });
  });
  it("timed events keep their absolute instant across a DST change", () => {
    const e = toHaEvent(item({ allDay: false, start: "2026-03-29T00:30:00.000Z", end: "2026-03-29T01:30:00.000Z" }));
    expect(e.start.dateTime).toBe("2026-03-29T00:30:00.000Z");
  });
  it("serves each entity only its own items and never leaks unknown calendars", async () => {
    let calls = 0;
    const hass = createHass({
      dark: false,
      entities: [{ entityId: "calendar.a", name: "A", color: "#fff", sourceKey: "k", calendarKey: "acc|u1" }, { entityId: "calendar.md_task", name: "T", color: "#000", sourceKey: "task" }],
      fetchAgenda: async () => { calls++; return [item({ id: "1", source: "event", calendarKey: "acc|u1" }), item({ id: "2", source: "event", calendarKey: "acc|hidden" }), item({ id: "3" })]; },
    });
    const a = await hass.callApi("GET", "calendars/calendar.a?start=2026-03-01T00:00:00Z&end=2026-03-31T00:00:00Z");
    const t = await hass.callApi("GET", "calendars/calendar.md_task?start=2026-03-01T00:00:00Z&end=2026-03-31T00:00:00Z");
    expect(a.map((e: { uid: string }) => e.uid)).toEqual(["1"]);
    expect(t.map((e: { uid: string }) => e.uid)).toEqual(["3"]);
    expect(calls).toBe(1);
  });
  it("rejects anything but the calendar read endpoint", async () => {
    const hass = createHass({ dark: false, entities: [], fetchAgenda: async () => [] });
    await expect(hass.callApi("POST", "calendars/x?start=a&end=b")).rejects.toThrow();
    await expect(hass.callApi("GET", "states")).rejects.toThrow();
  });
  it("never asks the API for more than 100 days and scopes entity ids by prefix", async () => {
    const ranges: string[] = [];
    const hass = createHass({ dark: false, prefix: "md_u1_s1", entities: [{ entityId: "calendar.md_u1_s1_task", name: "T", color: "#000", sourceKey: "task" }], fetchAgenda: async (f, t) => { ranges.push(`${f}..${t}`); return [item({ id: "1" }), item({ id: "2", source: "task" })]; } });
    const r = await hass.callApi("GET", "calendars/calendar.md_u1_s1_task?start=2026-01-01T00:00:00Z&end=2027-12-31T00:00:00Z");
    expect(ranges).toEqual(["2026-01-01..2026-04-10"]);
    expect(r).toHaveLength(2);
    // an entity of another user/space prefix gets nothing from the same payload
    expect(await hass.callApi("GET", "calendars/calendar.md_other_task?start=2026-01-01T00:00:00Z&end=2026-01-31T00:00:00Z")).toHaveLength(0);
  });
});
