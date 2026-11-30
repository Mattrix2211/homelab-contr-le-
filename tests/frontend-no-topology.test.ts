import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// A-18: the frontend bundle must carry no home-lab specific topology (machine names, addresses, relations).
const ROOT = join(__dirname, "..", "frontend", "src");
function walk(d: string): string[] {
  return readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|css)$/.test(f) ? [p] : []; });
}
const FORBIDDEN: [string, RegExp][] = [
  ["hostId literal m83/m710q/rpi", /["'`](m83|m710q|rpi)["'`]/],
  ["private IPv4 address", /\b(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/],
  ["Freebox node", /freebox/i],
  ["LXC 100", /LXC 100/],
  ["M83 / M710Q label", /\bM(83|710Q)\b/],
];
describe("frontend source carries no home-lab topology (A-18)", () => {
  const files = walk(ROOT).filter((f) => !/\.test\.|\.spec\./.test(f));
  for (const [label, re] of FORBIDDEN) {
    it(`no ${label}`, () => {
      const hits = files.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => f.slice(ROOT.length));
      expect(hits).toEqual([]);
    });
  }
});
