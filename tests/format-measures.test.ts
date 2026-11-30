import { describe, it, expect } from "vitest";
import { averageMeasured, formatRatio, formatPercent } from "../frontend/src/lib/format";

// A-19: no measure must never be displayed as 0 %.
describe("measures without data", () => {
  it("average of nothing is undefined, rendered as a dash", () => {
    expect(averageMeasured([undefined, undefined])).toBeUndefined();
    expect(averageMeasured([])).toBeUndefined();
    expect(formatPercent(averageMeasured([undefined]))).toBe("—");
  });
  it("average ignores missing values instead of counting them as 0", () => {
    expect(averageMeasured([40, undefined, 60])).toBe(50);
    expect(averageMeasured([0, 0])).toBe(0);
  });
  it("0/0 counters are a dash", () => {
    expect(formatRatio(0, 0)).toBe("—");
    expect(formatRatio(0, 3)).toBe("0/3");
  });
});
