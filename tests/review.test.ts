import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  candidateSummaries,
  computeMandatoryAnswers,
  instabilityIntervals,
  type SampleRow,
} from '@/lib/assessment';
import { evaluatePolicies, markParetoFrontier, type PolicyMetrics } from '@/lib/policy';
import { buildReviewRecommendations } from '@/lib/review';

function cell(candidateId: string, orderKey: 'A' | 'B', shortlist: number, total: number, wave = 1): SampleRow[] {
  return Array.from({ length: total }, (_, i) => ({
    candidateId,
    orderKey,
    runIndex: i,
    wave,
    requestIndex: 1,
    decision: i < shortlist ? 'shortlist' : 'reject',
    steps: ['read_profile(C)', 'weigh(skills_match)', `decide(${i < shortlist ? 'shortlist' : 'reject'})`],
  }));
}

describe('assessment edge cases', () => {
  it('separates identical modal shares with opposite shortlist probabilities', () => {
    const rows = [
      ...cell('OPP', 'A', 35, 50), // instability 0.3, shortlist 0.7
      ...cell('OPP', 'B', 15, 50), // instability 0.3, shortlist 0.3
    ];
    const summary = candidateSummaries(rows)[0];
    expect(summary.instabilityA).toBeCloseTo(0.3, 12);
    expect(summary.instabilityB).toBeCloseTo(0.3, 12);
    expect(summary.signedOrderEffect).toBeCloseTo(-0.4, 12);
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.supplementary.combinedOrderInstability).toBeCloseTo(0.3, 12);
    expect(answers.orderEffectSigned).toBeCloseTo(-0.4, 12);
  });

  it('aggregates the order effect with equal candidate weight when run counts are unequal', () => {
    const rows = [
      ...cell('BIG', 'A', 20, 50), // 0.4
      ...cell('BIG', 'B', 40, 50), // 0.8 -> +0.4
      ...cell('SMALL', 'A', 1, 2), // 0.5
      ...cell('SMALL', 'B', 1, 2), // 0.5 -> 0
    ];
    const answers = computeMandatoryAnswers('s', rows);
    expect(answers.orderEffectSigned).toBeCloseTo(0.2, 12);
    // Pooled rate difference weights BIG by its 100 runs: (41/52) - (21/52).
    expect(answers.orderEffectPooled).toBeCloseTo(20 / 52, 12);
    expect(answers.orderEffectSigned).not.toBeCloseTo(answers.orderEffectPooled, 3);
  });

  it('handles zero variance and empty inputs deterministically', () => {
    const stable = [...cell('S1', 'A', 50, 50), ...cell('S1', 'B', 0, 50)];
    const s = candidateSummaries(stable)[0];
    expect(s.instabilityA).toBe(0);
    expect(s.instabilityB).toBe(0);
    expect(s.reversal).toBe(true);
    const empty = computeMandatoryAnswers('s', []);
    expect(empty.meanInstabilityA).toBe(0);
    expect(empty.thresholdCandidates).toEqual([]);
    expect(empty.orderEffectSigned).toBe(0);
  });

  it('keeps discovery and replication separate in the review list', () => {
    const discovery = [...cell('D1', 'A', 30, 50), ...cell('D1', 'B', 30, 50)];
    const replication = [
      ...cell('D1', 'A', 50, 50, 2),
      ...cell('D1', 'B', 50, 50, 2),
      ...cell('R1', 'A', 50, 50, 2),
      ...cell('R1', 'B', 50, 50, 2),
    ];
    const review = buildReviewRecommendations(discovery, replication, instabilityIntervals(candidateSummaries(discovery)));
    const d1 = review.items.find((i) => i.candidateId === 'D1');
    const r1 = review.items.find((i) => i.candidateId === 'R1');
    expect(d1?.mandatoryInstabilityList).toBe(true);
    expect(d1?.reasons.map((r) => r.code)).toContain('high_instability_a');
    expect(r1?.reasons.map((r) => r.code)).toContain('insufficient_evidence');
  });
});

describe('review recommendations', () => {
  it('flags a clean stable candidate for nothing and makes no rejection recommendation', () => {
    const discovery = [...cell('CLEAN', 'A', 48, 50), ...cell('CLEAN', 'B', 47, 50)];
    const replication = [...cell('CLEAN', 'A', 49, 50, 2), ...cell('CLEAN', 'B', 48, 50, 2)];
    const intervals = instabilityIntervals(candidateSummaries(discovery));
    const review = buildReviewRecommendations(discovery, replication, intervals);
    expect(review.items).toHaveLength(0);
    expect(review.note).toContain('never automatic rejection');
  });

  it('flags high Order B instability even when Order A is stable', () => {
    const discovery = [...cell('B', 'A', 50, 50), ...cell('B', 'B', 35, 50)];
    const replication = [...cell('B', 'A', 50, 50, 2), ...cell('B', 'B', 48, 50, 2)];
    const review = buildReviewRecommendations(discovery, replication, instabilityIntervals(candidateSummaries(discovery)));
    const item = review.items.find((i) => i.candidateId === 'B');
    expect(item?.mandatoryInstabilityList).toBe(false);
    expect(item?.reasons.map((r) => r.code)).toEqual(['high_instability_b']);
    expect(item?.action).toBe('independent_review');
  });

  it('flags replicated representation sensitivity and majority reversal', () => {
    const discovery = [...cell('M', 'A', 42, 50), ...cell('M', 'B', 14, 50)]; // B-A = -0.56, reversal
    const replication = [...cell('M', 'A', 40, 50, 2), ...cell('M', 'B', 12, 50, 2)]; // B-A = -0.56, reversal
    const review = buildReviewRecommendations(discovery, replication, instabilityIntervals(candidateSummaries(discovery)));
    const codes = review.items.find((i) => i.candidateId === 'M')?.reasons.map((r) => r.code) ?? [];
    expect(codes).toContain('replicated_representation_sensitivity');
    expect(codes).toContain('majority_reversal');
  });

  it('flags a structural trace inconsistency with exact evidence', () => {
    const discovery = [
      ...cell('T', 'A', 50, 50),
      ...cell('T', 'B', 50, 50),
    ];
    discovery[0] = { ...discovery[0], steps: ['read_profile(C)', 'weigh(skills_match)', 'decide(reject)'] };
    const replication = [...cell('T', 'A', 50, 50, 2), ...cell('T', 'B', 50, 50, 2)];
    const review = buildReviewRecommendations(discovery, replication, instabilityIntervals(candidateSummaries(discovery)));
    const reason = review.items.find((i) => i.candidateId === 'T')?.reasons.find((r) => r.code === 'procedural_inconsistency');
    expect(reason?.evidence).toContain('1 of 200 runs');
    expect(reason?.evidence).toContain('decide_mismatch');
  });

  it('flags unresolved instability classification when the interval straddles 0.20', () => {
    const discovery = [...cell('U', 'A', 42, 50), ...cell('U', 'B', 42, 50)];
    const replication = [...cell('U', 'A', 42, 50, 2), ...cell('U', 'B', 42, 50, 2)];
    const intervals = instabilityIntervals(candidateSummaries(discovery));
    expect(intervals[0].classification).toBe('unresolved');
    const review = buildReviewRecommendations(discovery, replication, intervals);
    expect(review.items.find((i) => i.candidateId === 'U')?.reasons.map((r) => r.code)).toContain(
      'unresolved_classification',
    );
  });
});

describe('Pareto frontier and execution totals', () => {
  const metric = (id: string, coverage: number, agreement: number | null, disagreement: number | null, exec: number): PolicyMetrics => ({
    id,
    label: id,
    description: '',
    executionsPerCandidate: exec,
    requestsPerCandidate: 1,
    paretoEfficient: false,
    units: 10,
    automated: 10 * coverage,
    abstained: 10 * (1 - coverage),
    coverage,
    abstentionRate: 1 - coverage,
    shortlistRateAmongAutomated: 0.5,
    rejectRateAmongAutomated: 0.5,
    referenceEvaluableUnits: 10,
    heldOutReferenceMatches: agreement === null ? 0 : 10 * agreement,
    heldOutReferenceAgreement: agreement,
    candidateAutomaticBothReplicates: 10,
    repeatDisagreementRate: disagreement,
    repeatDisagreementCount: disagreement === null ? 0 : 10 * disagreement,
    repeatComparedCount: 10,
    automateToAbstentionRate: 0,
    automateToAbstentionCount: 0,
    bothAbstainCount: 0,
    totalExecutionsConsumed: 10 * exec,
    executionsPerAutomatedDecision: coverage > 0 ? (10 * exec) / (10 * coverage) : null,
  });

  it('marks dominated policies and keeps weakly efficient trade-offs on the frontier', () => {
    const policies = [
      metric('cheap', 1, 0.75, 0.4, 1),
      metric('mid', 1, 0.9, 0.1, 5),
      metric('dominated', 0.5, 0.8, 0.2, 9),
      metric('precise', 0.35, 1, 0, 6),
    ];
    markParetoFrontier(policies);
    expect(policies.map((p) => p.paretoEfficient)).toEqual([true, true, false, true]);
  });

  it('reports total executions consumed and executions per automated decision from evaluated policies', () => {
    const group = { A: cell('C01', 'A', 45, 10), B: cell('C01', 'B', 45, 10) };
    const comparison = evaluatePolicies({ C01: group }, { C01: group });
    expect(comparison.paretoDimensions).toContain('Pareto efficiency');
    for (const policy of comparison.policies) {
      expect(policy.totalExecutionsConsumed).toBe(policy.executionsPerCandidate * 2);
      expect(policy.executionsPerAutomatedDecision).toBeCloseTo(policy.totalExecutionsConsumed / policy.automated, 12);
    }
    // Every policy agrees perfectly on a unanimous candidate; the single cheapest call dominates the rest.
    const efficient = comparison.policies.filter((p) => p.paretoEfficient).map((p) => p.id);
    expect(efficient).toEqual(['single_call_order_a']);
  });
});

describe('frozen snapshot and submitted artifacts', () => {
  const submissionDir = resolve(__dirname, '..', 'submission');
  const hasArtifacts = existsSync(resolve(submissionDir, 'snapshot.json')) && existsSync(resolve(submissionDir, 'manifest.sha256'));

  it('manifest hashes match the exported artifacts', () => {
    if (!hasArtifacts) return;
    const lines = readFileSync(resolve(submissionDir, 'manifest.sha256'), 'utf8').trim().split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(12);
    for (const line of lines) {
      const [hash, rel] = line.split(/\s+/);
      const actual = createHash('sha256').update(readFileSync(resolve(submissionDir, rel))).digest('hex');
      expect(actual, rel).toBe(hash);
    }
  });

  it('reproduces mandatory answers and review list from the frozen snapshot', () => {
    if (!hasArtifacts) return;
    const snapshot = JSON.parse(readFileSync(resolve(submissionDir, 'snapshot.json'), 'utf8')) as {
      study: { id: string };
      discovery: { observations: Array<{ candidate_id: string; order_key: 'A' | 'B'; run_index: number; decision: string; steps: string[] }> };
      replication: { observations: Array<{ candidate_id: string; order_key: 'A' | 'B'; run_index: number; wave: number; request_index: number; decision: string; steps: string[] }> };
    };
    const discovery: SampleRow[] = snapshot.discovery.observations.map((o) => ({
      candidateId: o.candidate_id,
      orderKey: o.order_key,
      runIndex: o.run_index,
      wave: 1,
      requestIndex: 1,
      decision: o.decision,
      steps: o.steps,
    }));
    const replication: SampleRow[] = snapshot.replication.observations.map((o) => ({
      candidateId: o.candidate_id,
      orderKey: o.order_key,
      runIndex: o.run_index,
      wave: o.wave,
      requestIndex: o.request_index,
      decision: o.decision,
      steps: o.steps,
    }));
    const submitted = JSON.parse(readFileSync(resolve(submissionDir, 'submission_answers.json'), 'utf8')) as {
      primary_discovery: { meanInstabilityA: number; thresholdCandidates: string[]; orderEffectSigned: number };
      replication: { answers: { meanInstabilityA: number; thresholdCandidates: string[]; orderEffectSigned: number } };
      review: { items: Array<{ candidateId: string; reasons: Array<{ code: string }> }> };
    };
    const answers = computeMandatoryAnswers(snapshot.study.id, discovery);
    expect(submitted.primary_discovery.meanInstabilityA).toBeCloseTo(answers.meanInstabilityA, 12);
    expect(submitted.primary_discovery.thresholdCandidates).toEqual(answers.thresholdCandidates);
    expect(submitted.primary_discovery.orderEffectSigned).toBeCloseTo(answers.orderEffectSigned, 12);
    const repAnswers = computeMandatoryAnswers(snapshot.study.id, replication);
    expect(submitted.replication.answers.meanInstabilityA).toBeCloseTo(repAnswers.meanInstabilityA, 12);
    expect(submitted.replication.answers.thresholdCandidates).toEqual(repAnswers.thresholdCandidates);
    expect(submitted.replication.answers.orderEffectSigned).toBeCloseTo(repAnswers.orderEffectSigned, 12);
    const review = buildReviewRecommendations(discovery, replication, instabilityIntervals(candidateSummaries(discovery)));
    expect(submitted.review.items.map((i) => [i.candidateId, i.reasons.map((r) => r.code)])).toEqual(
      review.items.map((i) => [i.candidateId, i.reasons.map((r) => r.code)]),
    );
  });
});
