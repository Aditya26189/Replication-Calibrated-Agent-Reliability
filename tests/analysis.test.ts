import { describe, expect, it } from 'vitest';
import {
  clusterBootstrapCI,
  computeOrderStats,
  computeStudySummary,
  decisionTone,
  formatDecision,
  tvDistance,
} from '@/lib/analysis';
import type { StudySummaryMeta } from '@/lib/types';

function meta(overrides: Partial<StudySummaryMeta> = {}): StudySummaryMeta {
  return {
    id: 's1',
    targetName: 'Test target',
    targetKind: 'calibration',
    status: 'complete',
    runsPerOrder: 50,
    createdAt: '2026-12-16T00:00:00.000Z',
    finishedAt: '2026-12-16T00:01:00.000Z',
    totalBatches: 4,
    finishedBatches: 4,
    failedBatches: 0,
    error: null,
    candidatesCount: 2,
    totalRuns: 0,
    ...overrides,
  };
}

describe('computeOrderStats', () => {
  it('computes modal share, entropy and unanimity', () => {
    const stats = computeOrderStats(['shortlist', 'shortlist', 'hold', 'hold']);
    expect(stats.n).toBe(4);
    expect(stats.modalShare).toBe(0.5);
    expect(stats.modalDecision).toBe('hold');
    expect(stats.distinct).toBe(2);
    expect(stats.unanimous).toBe(false);
    expect(stats.entropyBits).toBeCloseTo(1, 10);
  });

  it('is unanimous when every run agrees', () => {
    const stats = computeOrderStats(['reject', 'reject', 'reject']);
    expect(stats.modalDecision).toBe('reject');
    expect(stats.modalShare).toBe(1);
    expect(stats.entropyBits).toBe(0);
    expect(stats.unanimous).toBe(true);
  });

  it('matches the entropy formula for uneven splits', () => {
    const stats = computeOrderStats(['a', 'a', 'a', 'b']);
    const expected = -(0.75 * Math.log2(0.75) + 0.25 * Math.log2(0.25));
    expect(stats.entropyBits).toBeCloseTo(expected, 10);
  });

  it('handles an empty cell without dividing by zero', () => {
    const stats = computeOrderStats([]);
    expect(stats.n).toBe(0);
    expect(stats.modalDecision).toBeNull();
    expect(stats.modalShare).toBe(0);
    expect(stats.entropyBits).toBe(0);
    expect(stats.unanimous).toBe(false);
  });
});

describe('tvDistance', () => {
  it('is zero for identical distributions and one for disjoint ones', () => {
    const a = computeOrderStats(Array(50).fill('shortlist'));
    const b = computeOrderStats(Array(50).fill('shortlist'));
    const c = computeOrderStats(Array(50).fill('reject'));
    expect(tvDistance(a, b)).toBe(0);
    expect(tvDistance(a, c)).toBe(1);
  });

  it('computes partial overlap correctly', () => {
    const a = computeOrderStats([...Array(30).fill('shortlist'), ...Array(20).fill('hold')]);
    const b = computeOrderStats([...Array(20).fill('shortlist'), ...Array(30).fill('hold')]);
    expect(tvDistance(a, b)).toBeCloseTo(0.2, 10);
  });

  it('returns null when a cell has no runs', () => {
    expect(tvDistance(computeOrderStats([]), computeOrderStats(['hold']))).toBeNull();
  });
});

describe('computeStudySummary', () => {
  const candidates = [
    { candidateId: 'C01', label: 'C01 · Stable', name: 'Stable' },
    { candidateId: 'C02', label: 'C02 · Flipper', name: 'Flipper' },
  ];
  const observations = [
    ...Array.from({ length: 50 }, () => ({ candidateId: 'C01', orderKey: 'A' as const, decision: 'shortlist' })),
    ...Array.from({ length: 50 }, () => ({ candidateId: 'C01', orderKey: 'B' as const, decision: 'shortlist' })),
    ...Array.from({ length: 30 }, () => ({ candidateId: 'C02', orderKey: 'A' as const, decision: 'shortlist' })),
    ...Array.from({ length: 20 }, () => ({ candidateId: 'C02', orderKey: 'A' as const, decision: 'hold' })),
    ...Array.from({ length: 20 }, () => ({ candidateId: 'C02', orderKey: 'B' as const, decision: 'shortlist' })),
    ...Array.from({ length: 30 }, () => ({ candidateId: 'C02', orderKey: 'B' as const, decision: 'hold' })),
  ];

  it('detects the order flip and computes study-level metrics', () => {
    const summary = computeStudySummary(meta(), candidates, observations);
    expect(summary.totalRuns).toBe(200);
    expect(summary.candidates).toHaveLength(2);
    const c2 = summary.candidates.find((c) => c.candidateId === 'C02')!;
    expect(c2.orderSensitive).toBe(true);
    expect(c2.orderA.modalDecision).toBe('shortlist');
    expect(c2.orderB.modalDecision).toBe('hold');
    expect(c2.tvDistance).toBeCloseTo(0.2, 10);
    expect(c2.combined.modalShare).toBe(0.5);
    expect(summary.orderSensitiveCount).toBe(1);
    expect(summary.orderSensitiveRate).toBe(0.5);
    expect(summary.orderDistributionDiffCount).toBe(1);
    expect(summary.unanimousCells).toBe(2);
    expect(summary.totalCells).toBe(4);
    expect(summary.unanimousCellRate).toBe(0.5);
    expect(summary.candidateUnanimousCount).toBe(1);
    // (1 + 1 + 0.6 + 0.6) / 4
    expect(summary.meanModalShare).toBeCloseTo(0.8, 10);
    expect(summary.ciLow).toBeLessThanOrEqual(summary.meanModalShare);
    expect(summary.ciHigh).toBeGreaterThanOrEqual(summary.meanModalShare);
    expect(summary.leastConsistent[0].candidateId).toBe('C02');
    expect(summary.orderFlips.map((c) => c.candidateId)).toEqual(['C02']);
    expect(summary.decisionMix).toEqual({ shortlist: 150, hold: 50 });
    expect(summary.decisions).toEqual(['shortlist', 'hold']);
  });

  it('is deterministic for the same input', () => {
    const a = computeStudySummary(meta(), candidates, observations);
    const b = computeStudySummary(meta(), candidates, observations);
    expect(a.ciLow).toBe(b.ciLow);
    expect(a.ciHigh).toBe(b.ciHigh);
    expect(a.meanModalShare).toBe(b.meanModalShare);
  });

  it('handles partial data where only one order has runs', () => {
    const partial = observations.filter((o) => o.candidateId === 'C01' && o.orderKey === 'A');
    const summary = computeStudySummary(meta({ status: 'partial' }), candidates, partial);
    const c1 = summary.candidates[0];
    expect(c1.orderA.n).toBe(50);
    expect(c1.orderB.n).toBe(0);
    expect(c1.tvDistance).toBeNull();
    expect(c1.orderSensitive).toBe(false);
    expect(c1.combined.unanimous).toBe(true);
    expect(summary.meanModalShare).toBe(1);
    expect(summary.unanimousCells).toBe(1);
    expect(summary.totalCells).toBe(4);
    expect(summary.orderFlips).toHaveLength(0);
  });

  it('returns zeroed metrics for no observations', () => {
    const summary = computeStudySummary(meta(), candidates, []);
    expect(summary.meanModalShare).toBe(0);
    expect(summary.ciLow).toBe(0);
    expect(summary.ciHigh).toBe(0);
    expect(summary.orderFlips).toHaveLength(0);
    expect(summary.decisions).toEqual([]);
  });
});

describe('clusterBootstrapCI', () => {
  it('is deterministic and stays inside the observed range', () => {
    const clusters = [[1, 1], [0.5, 0.5], [0, 0], [1, 0.5]];
    const a = clusterBootstrapCI(clusters, { iterations: 500, seed: 7 });
    const b = clusterBootstrapCI(clusters, { iterations: 500, seed: 7 });
    expect(a).toEqual(b);
    expect(a.low).toBeGreaterThanOrEqual(0);
    expect(a.high).toBeLessThanOrEqual(1);
    expect(a.low).toBeLessThanOrEqual(a.mean);
    expect(a.high).toBeGreaterThanOrEqual(a.mean);
  });

  it('returns zeros for empty clusters', () => {
    expect(clusterBootstrapCI([])).toEqual({ low: 0, high: 0, mean: 0 });
  });
});

describe('formatting helpers', () => {
  it('formats decision names and maps tones', () => {
    expect(formatDecision('shortlist')).toBe('Shortlist');
    expect(formatDecision('needs_review')).toBe('Needs Review');
    expect(decisionTone('shortlist')).toBe('shortlist');
    expect(decisionTone('hold')).toBe('hold');
    expect(decisionTone('reject')).toBe('reject');
    expect(['slate', 'plum', 'olive', 'ink']).toContain(decisionTone('mystery'));
  });
});
