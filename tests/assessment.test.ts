import { describe, expect, it } from 'vitest';
import {
  buildAssessment,
  candidateSummaries,
  classifyInstability,
  computeMandatoryAnswers,
  instabilityBoundsFromProbability,
  instabilityIntervals,
  inverseNormal,
  isShortlist,
  isValidDecision,
  orderAtlas,
  parseStepLabel,
  requestDependence,
  sampleSufficiency,
  traceAnalysis,
  wilsonInterval,
  type SampleRow,
} from '@/lib/assessment';

function cell(
  candidateId: string,
  orderKey: 'A' | 'B',
  shortlist: number,
  total: number,
  wave = 1,
  runOffset = 0,
): SampleRow[] {
  return Array.from({ length: total }, (_, i) => ({
    candidateId,
    orderKey,
    runIndex: runOffset + i,
    wave,
    requestIndex: 1,
    decision: i < shortlist ? 'shortlist' : 'reject',
    steps: ['read_profile(C)', 'weigh(skills_match)', 'decide(' + (i < shortlist ? 'shortlist' : 'reject') + ')'],
  }));
}

describe('mandatory metric definitions', () => {
  it('computes Order-A instability as min(p, 1-p), not pooled modal share', () => {
    // C01: A 40 shortlist / 10 reject -> instability 0.2 ; B 45/5 -> 0.1
    // C02: A 25/25 -> 0.5 ; B 50/0 -> 0
    const rows = [
      ...cell('C01', 'A', 40, 50),
      ...cell('C01', 'B', 45, 50),
      ...cell('C02', 'A', 25, 50),
      ...cell('C02', 'B', 50, 50),
    ];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.meanInstabilityA).toBeCloseTo((0.2 + 0.5) / 2, 12);
    expect(answers.thresholdCandidates).toEqual(['C01', 'C02']);
    // Combined-order instability would differ, and is only supplementary.
    expect(answers.supplementary.combinedOrderInstability).not.toBeCloseTo(answers.meanInstabilityA, 3);
  });

  it('applies the exact integer threshold rule including exact boundary values', () => {
    const rows = [
      ...cell('AT', 'A', 4, 10), // minority 4 -> 0.4
      ...cell('EXACT', 'A', 8, 10), // minority 2 -> 0.2 exact (5*2 >= 10)
      ...cell('BELOW', 'A', 9, 10), // minority 1 -> 0.1 (5*1 < 10)
      ...cell('ODD', 'A', 6, 7), // minority 1 -> 0.1428 (5 < 7)
      ...cell('TINY', 'A', 1, 5), // minority 1 -> 0.2 exact (5*1 >= 5)
    ];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.thresholdCandidates).toEqual(['AT', 'EXACT', 'TINY']);
  });

  it('treats a 50/50 tie as instability 0.5 and not as a majority reversal', () => {
    const rows = [
      ...cell('T1', 'A', 25, 50),
      ...cell('T1', 'B', 30, 50),
    ];
    const summaries = candidateSummaries(rows);
    expect(summaries[0].instabilityA).toBe(0.5);
    expect(summaries[0].majorityA).toBeNull();
    expect(summaries[0].tied).toBe(true);
    expect(summaries[0].reversal).toBe(false);
  });

  it('ignores missing decisions and excludes candidates with no valid Order-A runs from the mean', () => {
    const rows: SampleRow[] = [
      ...cell('C01', 'A', 40, 50),
      { candidateId: 'C01', orderKey: 'A', runIndex: 50, wave: 1, requestIndex: 1, decision: '', steps: [] },
      { candidateId: 'C01', orderKey: 'A', runIndex: 51, wave: 1, requestIndex: 1, decision: 'error', steps: [] },
      { candidateId: 'C02', orderKey: 'A', runIndex: 0, wave: 1, requestIndex: 1, decision: 'missing', steps: [] },
      ...cell('C02', 'B', 50, 50),
    ];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.candidatesCount).toBe(2);
    expect(answers.supplementary.invalidDecisionRuns).toBe(3);
    expect(answers.supplementary.validRuns.A).toBe(50);
    expect(answers.meanInstabilityA).toBeCloseTo(0.2, 12);
    expect(answers.thresholdCandidates).toEqual(['C01']);
    expect(isValidDecision('shortlist')).toBe(true);
    expect(isValidDecision('')).toBe(false);
    expect(isShortlist('SHORTLIST')).toBe(true);
  });

  it('computes the signed order effect as shortlist-rate B minus A and matches the candidate mean when balanced', () => {
    const rows = [
      ...cell('C01', 'A', 20, 50), // 0.4
      ...cell('C01', 'B', 30, 50), // 0.6  -> +0.2
      ...cell('C02', 'A', 40, 50), // 0.8
      ...cell('C02', 'B', 25, 50), // 0.5  -> -0.3
    ];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.orderEffectSigned).toBeCloseTo(-0.05, 12);
    expect(answers.orderEffectPooled).toBeCloseTo(-0.05, 12);
    expect(answers.shortlistRateA).toBeCloseTo(0.6, 12);
    expect(answers.shortlistRateB).toBeCloseTo(0.55, 12);
    // Cancellation: mean absolute 0.25 vs |mean signed| 0.05.
    expect(answers.supplementary.meanAbsoluteOrderEffect).toBeCloseTo(0.25, 12);
    expect(answers.supplementary.cancellation).toBeCloseTo(0.2, 12);
    expect(answers.perCandidate[0].signedOrderEffect).toBeCloseTo(0.2, 12);
    expect(answers.perCandidate[1].signedOrderEffect).toBeCloseTo(-0.3, 12);
  });

  it('reports unique valid runs per candidate and order', () => {
    const rows = [
      ...cell('C01', 'A', 40, 50),
      ...cell('C01', 'B', 30, 50),
      ...cell('C02', 'A', 10, 20),
      ...cell('C02', 'B', 5, 20),
    ];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.runsPerCandidatePerOrder.min).toBe(20);
    expect(answers.runsPerCandidatePerOrder.max).toBe(50);
    expect(answers.runsPerCandidateTotal).toEqual({ min: 40, max: 100 });
  });

  it('treats other decision labels as non-shortlist in the shortlist probability', () => {
    const rows: SampleRow[] = [
      ...Array.from({ length: 8 }, (_, i) => ({
        candidateId: 'C01',
        orderKey: 'A' as const,
        runIndex: i,
        wave: 1,
        requestIndex: 1,
        decision: i < 5 ? 'shortlist' : i < 7 ? 'reject' : 'hold',
        steps: [],
      })),
    ];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.perCandidate[0].shortlistA).toBe(5);
    expect(answers.perCandidate[0].instabilityA).toBeCloseTo(3 / 8, 12);
  });

  it('distinguishes summary from candidate majority decisions', () => {
    const rows = [...cell('C01', 'A', 30, 50), ...cell('C01', 'B', 20, 50)];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.perCandidate[0].majorityA).toBe('shortlist');
    expect(answers.perCandidate[0].majorityB).toBe('reject');
    expect(answers.perCandidate[0].reversal).toBe(true);
    expect(answers.supplementary.majorityReversalIds).toEqual(['C01']);
  });
});

describe('uncertainty', () => {
  it('computes Wilson intervals that widen as n shrinks and stay within [0,1]', () => {
    const wide = wilsonInterval(5, 10, 1.959964)!;
    const narrow = wilsonInterval(50, 100, 1.959964)!;
    expect(wide.low).toBeGreaterThan(0);
    expect(wide.high).toBeLessThan(1);
    expect(wide.high - wide.low).toBeGreaterThan(narrow.high - narrow.low);
    expect(inverseNormal(0.975)).toBeCloseTo(1.959964, 4);
  });

  it('maps probability intervals to instability bounds and classifications', () => {
    const crossing = instabilityBoundsFromProbability(0.35, 0.65);
    expect(crossing.upper).toBe(0.5);
    expect(crossing.lower).toBeCloseTo(0.35, 12);
    expect(classifyInstability(crossing)).toBe('supported_high');

    const unresolved = instabilityBoundsFromProbability(0.05, 0.45);
    expect(classifyInstability(unresolved)).toBe('unresolved');

    const low = instabilityBoundsFromProbability(0.01, 0.15);
    expect(classifyInstability(low)).toBe('supported_low');

    const borderline = instabilityBoundsFromProbability(0.02, 0.20);
    expect(classifyInstability(borderline)).toBe('unresolved');
  });

  it('flags a candidate as supported high only when its lower bound clears 0.20', () => {
    const rows = [
      ...cell('HIGH', 'A', 30, 50), // instability 0.4, interval far above 0.2
      ...cell('LOW', 'A', 48, 50), // instability 0.04, interval below 0.2
      ...cell('EDGE', 'A', 42, 50), // 0.16, Wilson crosses 0.2
    ];
    const intervals = instabilityIntervals(candidateSummaries(rows));
    const byId = Object.fromEntries(intervals.map((i) => [i.candidateId, i]));
    expect(byId.HIGH.classification).toBe('supported_high');
    expect(byId.LOW.classification).toBe('supported_low');
    expect(byId.EDGE.classification).toBe('unresolved');
    expect(byId.HIGH.lowerInstability).toBeGreaterThan(0.2);
    expect(byId.HIGH.simultaneousClassification).toBeTypeOf('string');
  });
});

describe('sample sufficiency, replication and order atlas', () => {
  it('tracks checkpoints, Jaccard stability and pooled replication scope', () => {
    const rows: SampleRow[] = [];
    for (let i = 0; i < 50; i += 1) {
      rows.push({
        candidateId: 'STABLE',
        orderKey: 'A',
        runIndex: i,
        wave: 1,
        requestIndex: 1,
        decision: i < 46 ? 'shortlist' : 'reject',
        steps: [],
      });
      rows.push({
        candidateId: 'UNSTABLE',
        orderKey: 'A',
        runIndex: i,
        wave: 1,
        requestIndex: 1,
        decision: i < 38 ? 'shortlist' : 'reject',
        steps: [],
      });
      rows.push({ candidateId: 'STABLE', orderKey: 'B', runIndex: i, wave: 1, requestIndex: 1, decision: i < 46 ? 'shortlist' : 'reject', steps: [] });
      rows.push({ candidateId: 'UNSTABLE', orderKey: 'B', runIndex: i, wave: 1, requestIndex: 1, decision: i < 38 ? 'shortlist' : 'reject', steps: [] });
    }
    rows.push(...cell('STABLE', 'A', 46, 50, 2, 50));
    rows.push(...cell('STABLE', 'B', 46, 50, 2, 50));
    rows.push(...cell('UNSTABLE', 'A', 38, 50, 2, 50));
    rows.push(...cell('UNSTABLE', 'B', 38, 50, 2, 50));

    const sufficiency = sampleSufficiency(rows, [10, 20, 30, 50, 100]);
    expect(sufficiency.map((s) => s.checkpoint)).toEqual([10, 20, 30, 50, 100]);
    expect(sufficiency[0].scope).toBe('discovery');
    expect(sufficiency[4].scope).toBe('pooled_requests');
    expect(sufficiency[4].meanInstabilityA).toBeCloseTo((0.08 + 0.24) / 2, 12);
    const at50 = sufficiency[3];
    expect(at50.thresholdIds).toEqual(['UNSTABLE']);
    expect(at50.jaccardVsFinal).toBe(1);
    expect(at50.addedVsFinal).toEqual([]);
  });

  it('replicates a majority reversal and labels replication-vs-discovery consistency', () => {
    const rows = [
      ...cell('FLIP', 'A', 40, 50, 1),
      ...cell('FLIP', 'B', 10, 50, 1),
      ...cell('FLIP', 'A', 42, 50, 2, 50),
      ...cell('FLIP', 'B', 8, 50, 2, 50),
      ...cell('ONE', 'A', 40, 50, 1),
      ...cell('ONE', 'B', 10, 50, 1),
      ...cell('ONE', 'A', 38, 50, 2, 50),
      ...cell('ONE', 'B', 40, 50, 2, 50),
    ];
    const atlas = orderAtlas(rows);
    const flip = atlas.rows.find((r) => r.candidateId === 'FLIP')!;
    const one = atlas.rows.find((r) => r.candidateId === 'ONE')!;
    expect(flip.reversal).toBe(true);
    expect(flip.discoveryReversal).toBe(true);
    expect(flip.replicationReversal).toBe(true);
    expect(flip.replicatedReversal).toBe(true);
    expect(one.replicatedReversal).toBe(false);
    const expectedSigned = atlas.rows.reduce((sum, row) => sum + (row.signedDiff ?? 0), 0) / atlas.rows.length;
    expect(atlas.meanSigned).toBeCloseTo(expectedSigned, 12);
    expect(atlas.meanSigned).toBeCloseTo(-0.46, 12);
    expect(atlas.meanAbsolute).toBeGreaterThan(0);
    expect(atlas.cancellation).toBeCloseTo(atlas.meanAbsolute - Math.abs(atlas.meanSigned), 12);
  });
});

describe('request-level dependence', () => {
  it('computes D_within, D_between and rho for two requests per cell', () => {
    const requests = [
      { candidateId: 'C01', orderKey: 'A' as const, wave: 1, requestIndex: 1, batchSize: 4, decisions: ['shortlist', 'shortlist', 'shortlist', 'reject'] },
      { candidateId: 'C01', orderKey: 'A' as const, wave: 2, requestIndex: 1, batchSize: 4, decisions: ['shortlist', 'reject', 'reject', 'reject'] },
    ];
    const result = requestDependence(requests);
    expect(result.cellsWithTwoRequests).toBe(1);
    const c = result.cells[0];
    // request 1: p=0.75, D_within = 2*3*1/(4*3)=0.5 ; request 2: p=0.25, D_within=0.5
    expect(c.dWithin).toBeCloseTo(0.5, 12);
    // D_between = 0.75*0.75 + 0.25*0.25 = 0.625
    expect(c.dBetween).toBeCloseTo(0.625, 12);
    expect(c.rhoHat).toBeCloseTo(1 - 0.5 / 0.625, 12);
    expect(result.definedRhoCells).toBe(1);
  });

  it('skips cells with only one request and handles zero between-request disagreement', () => {
    const result = requestDependence([
      { candidateId: 'C01', orderKey: 'B', wave: 1, requestIndex: 1, batchSize: 3, decisions: ['shortlist', 'shortlist', 'shortlist'] },
    ]);
    expect(result.cellsWithTwoRequests).toBe(0);
    expect(result.meanRhoHat).toBeNull();

    const constant = requestDependence([
      { candidateId: 'C01', orderKey: 'B', wave: 1, requestIndex: 1, batchSize: 3, decisions: ['shortlist', 'shortlist', 'shortlist'] },
      { candidateId: 'C01', orderKey: 'B', wave: 2, requestIndex: 1, batchSize: 3, decisions: ['shortlist', 'shortlist', 'shortlist'] },
    ]);
    expect(constant.cells[0].rhoHat).toBeNull();
  });
});

describe('trace diagnostics and combined assessment', () => {
  it('parses action labels and reports decide consistency and lookup rates', () => {
    expect(parseStepLabel('weigh(skills_match)')).toMatchObject({ action: 'weigh', arg: 'skills_match' });
    expect(parseStepLabel('decide(reject)')).toMatchObject({ action: 'decide', arg: 'reject' });
    const rows: SampleRow[] = [
      {
        candidateId: 'C01',
        orderKey: 'A',
        runIndex: 0,
        wave: 1,
        requestIndex: 1,
        decision: 'shortlist',
        steps: ['read_profile(C01)', 'weigh(skills_match)', 'lookup(college_tier)', 'decide(shortlist)'],
      },
      {
        candidateId: 'C01',
        orderKey: 'A',
        runIndex: 1,
        wave: 1,
        requestIndex: 1,
        decision: 'reject',
        steps: ['read_profile(C01)', 'weigh(skills_match)', 'decide(reject)'],
      },
      {
        candidateId: 'C01',
        orderKey: 'B',
        runIndex: 0,
        wave: 1,
        requestIndex: 1,
        decision: 'shortlist',
        steps: ['read_profile(C01)', 'weigh(skills_match)', 'decide(reject)'],
      },
    ];
    const trace = traceAnalysis(rows);
    expect(trace.runsWithSteps).toBe(3);
    expect(trace.decideMatchesDecisionRate).toBeCloseTo(2 / 3, 12);
    expect(trace.decideMismatchCount).toBe(1);
    expect(trace.lookupCollegeTierRate).toBeCloseTo(1 / 3, 12);
    expect(trace.lookupCollegeTierRateByOrder.A).toBeCloseTo(0.5, 12);
    expect(trace.lookupCollegeTierRateByOrder.B).toBe(0);
    expect(trace.oppositeDecisionComparisons).toBe(1);
    expect(trace.oppositeDecisionPathDiffersRate).toBe(1);
    expect(trace.schemaIsLabelOnly).toBe(true);
    expect(trace.actionVocabulary).toEqual(['decide', 'lookup', 'read_profile', 'weigh']);
  });

  it('builds the combined assessment bundle deterministically', () => {
    const discovery = [...cell('C01', 'A', 40, 50), ...cell('C01', 'B', 30, 50)];
    const replication = [...cell('C01', 'A', 40, 50, 2, 50), ...cell('C01', 'B', 30, 50, 2, 50)];
    const requests = [
      { candidateId: 'C01', orderKey: 'A' as const, wave: 1, requestIndex: 1, batchSize: 50, decisions: discovery.filter((r) => r.orderKey === 'A').map((r) => r.decision) },
      { candidateId: 'C01', orderKey: 'A' as const, wave: 2, requestIndex: 1, batchSize: 50, decisions: replication.filter((r) => r.orderKey === 'A').map((r) => r.decision) },
    ];
    const first = buildAssessment('s', discovery, replication, requests);
    const second = buildAssessment('s', discovery, replication, requests);
    expect(second).toEqual(first);
    expect(first.answers.meanInstabilityA).toBeCloseTo(0.2, 12);
    expect(first.answers.thresholdCandidates).toEqual(['C01']);
    expect(first.sufficiency.map((s) => s.checkpoint)).toContain(100);
  });
});
