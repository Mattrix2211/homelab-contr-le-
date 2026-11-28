import { describe, it, expect } from "vitest";
import { applyLayout, moveInOrder, readingOrder, resetLayout, sizeFromWidth, toLayout, COLS, type GridPref } from "../frontend/src/lib/homeGrid";

const legacy: GridPref[] = [
  { id: "tasks", visible: true, size: "m" }, { id: "calendar", visible: true, size: "m" }, { id: "finance", visible: true, size: "s" },
  { id: "alerts", visible: false, size: "m" }, { id: "shortcuts", visible: true, size: "l" },
];
describe("home grid layout", () => {
  it("derives a valid layout from preferences saved before the grid (no migration)", () => {
    const l = toLayout(legacy);
    expect(l.map((i) => i.i)).toEqual(["tasks", "calendar", "finance", "shortcuts"]); // hidden widgets are not placed
    expect(l.every((i) => i.x >= 0 && i.x + i.w <= COLS)).toBe(true);
    expect(l[0]).toMatchObject({ x: 0, y: 0, w: 6 });
    expect(l[1]).toMatchObject({ x: 6, y: 0, w: 6 });
    expect(l[2].y).toBeGreaterThan(0); // wraps to the next row
  });
  it("keeps stored coordinates and clamps them inside the grid", () => {
    const l = toLayout([{ id: "tasks", visible: true, size: "m", x: 11, y: 3, w: 6, h: 4 }]);
    expect(l[0]).toMatchObject({ x: 6, y: 3, w: 6, h: 4 });
  });
  it("saves a dragged/resized layout and derives the size class from the width", () => {
    const next = applyLayout(legacy, [{ i: "finance", x: 0, y: 9, w: 12, h: 5 }]);
    expect(next.find((w) => w.id === "finance")).toMatchObject({ x: 0, y: 9, w: 12, h: 5, size: "l" });
    expect(sizeFromWidth(4)).toBe("s"); expect(sizeFromWidth(6)).toBe("m");
  });
  it("button alternative: moving swaps reading order and survives reload; reset restores defaults", () => {
    const moved = moveInOrder(legacy, "calendar", -1);
    expect(readingOrder(moved).filter((w) => w.visible).map((w) => w.id).slice(0, 2)).toEqual(["calendar", "tasks"]);
    expect(moveInOrder(legacy, "tasks", -1)).toBe(legacy); // already first: unchanged
    const custom = applyLayout(legacy, [{ i: "tasks", x: 3, y: 5, w: 3, h: 3 }]);
    expect(resetLayout(custom).every((w) => w.x === undefined && w.w === undefined)).toBe(true);
  });
  it("phone reading order follows the grid position", () => {
    const custom = applyLayout(legacy, [{ i: "shortcuts", x: 0, y: 0, w: 12, h: 4 }, { i: "tasks", x: 0, y: 4, w: 6, h: 8 }]);
    expect(readingOrder(custom.filter((w) => w.visible))[0].id).toBe("shortcuts");
  });
});
