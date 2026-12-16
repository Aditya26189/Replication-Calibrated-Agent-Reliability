import { describe, expect, it } from "vitest";

function cohortOuterMean(qs: [number, number, number][]) {
  const m = Array.from({ length: 3 }, () => [0, 0, 0]);
  for (const q of qs) {
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) m[a][b] += (q[a] * q[b]) / qs.length;
  }
  return m;
}

describe("V3 audit regressions", () => {
  it("two deterministic candidates have zero repeat contradiction", () => {
    const qs: [number, number, number][] = [
      [1, 0, 0],
      [0, 1, 0],
    ];
    const m = cohortOuterMean(qs);
    const contradiction = m[0][1] + m[1][0];
    expect(contradiction).toBe(0);
    const meanS = (1 + 0) / 2;
    const meanR = (0 + 1) / 2;
    expect(2 * meanS * meanR).toBe(0.5);
  });

  it("pooled minus cross-wave equals half the mean squared wave difference", () => {
    const d1 = [0.2, -0.1, 0.05];
    const d2 = [0.1, -0.2, 0.05];
    const n = d1.length;
    const cross = d1.reduce((s, x, i) => s + x * d2[i], 0) / n;
    const pooled = d1.reduce((s, x, i) => s + (x * x + d2[i] * d2[i]) / 2, 0) / n;
    const meanSqDiff = d1.reduce((s, x, i) => s + (x - d2[i]) ** 2, 0) / n;
    expect(pooled - cross).toBeCloseTo(0.5 * meanSqDiff, 12);
  });

  it("instability interval maps the shortlist interval correctly", () => {
    const g = (p: number) => Math.min(p, 1 - p);
    // interval covering 0.5 => instability lower bound 0, upper bound at the nearer tail
    const lo = 0.4;
    const hi = 0.6;
    const lower = lo <= 0.5 && 0.5 <= hi ? 0 : Math.min(g(lo), g(hi));
    const upper = Math.max(g(lo), g(hi));
    expect(lower).toBe(0);
    expect(upper).toBeCloseTo(0.4, 12);
    // interval entirely below 0.5 => instability bounds map directly
    const lo2 = 0.05;
    const hi2 = 0.13;
    const lower2 = lo2 <= 0.5 && 0.5 <= hi2 ? 0 : Math.min(g(lo2), g(hi2));
    const upper2 = Math.max(g(lo2), g(hi2));
    expect(lower2).toBeCloseTo(0.05, 12);
    expect(upper2).toBeCloseTo(0.13, 12);
  });
});
