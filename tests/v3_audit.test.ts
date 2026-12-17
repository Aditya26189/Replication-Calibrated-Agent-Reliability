import { readFileSync } from "node:fs";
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

  it("exports coherent pointwise and simultaneous Wilson intervals", () => {
    const results = JSON.parse(readFileSync(
      new URL("../submission-one/v3_results.json", import.meta.url), "utf8"
    )).pooled_classification;
    expect(results.counts).toEqual({ above: 16, unresolved: 9, below: 15 });
    expect(results.simultaneous.counts).toEqual({ above: 13, unresolved: 16, below: 11 });
    expect(results.above_integer_threshold).toHaveLength(21);
    for (const group of [results, results.simultaneous]) {
      expect(group.per_candidate).toHaveLength(40);
      for (const row of group.per_candidate) {
        expect(row.instability_low).toBeLessThanOrEqual(row.instability + 1e-12);
        expect(row.instability_high + 1e-12).toBeGreaterThanOrEqual(row.instability);
      }
      const c20 = group.per_candidate.find((row: { candidateId: string }) => row.candidateId === "C20");
      expect(c20.instability).toBe(0.5);
      expect(c20.instability_high).toBe(0.5);
    }
    expect(results.per_candidate.find((row: { candidateId: string }) => row.candidateId === "C20")
      .instability_low).toBeCloseTo(0.4038298, 6);
  });
});
