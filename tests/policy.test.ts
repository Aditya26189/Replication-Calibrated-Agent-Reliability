import { describe, expect, it } from 'vitest';
import { evaluatePolicies, POLICIES } from '@/lib/policy';
import type { SampleRow } from '@/lib/assessment';

function steps(decision: string, candidateId: string): string[] {
  return [`read_profile(${candidateId})`, 'weigh(skills_match)', `decide(${decision})`];
}

function rows(
  candidateId: string,
  orderKey: 'A' | 'B',
  decisions: string[],
  wave = 1,
): SampleRow[] {
  return decisions.map((decision, index) => ({
    candidateId,
    orderKey,
    runIndex: index + 1,
    wave,
    requestIndex: 1,
    decision,
    steps: steps(decision, candidateId),
  }));
}

function group(
  a: string[],
  b: string[],
  candidateId: string,
  wave = 1,
): { A: SampleRow[]; B: SampleRow[] } {
  return { A: rows(candidateId, 'A', a, wave), B: rows(candidateId, 'B', b, wave) };
}

describe('evaluatePolicies', () => {
  const ten = (decision: string) => Array.from({ length: 10 }, () => decision);

  it('lists the six offline aggregation policies with explicit execution budgets', () => {
    expect(POLICIES.map((p) => [p.id, p.executionsPerCandidate])).toEqual([
      ['single_call_order_a', 1],
      ['same_order_majority_5_a', 5],
      ['dual_order_majority_3x2', 6],
      ['dual_order_unanimous_3x2', 6],
      ['dual_order_gate_5x2_k4', 10],
      ['dual_order_unanimous_3x2_structural', 6],
    ]);
  });

  it('automates a unanimous, order-stable candidate under every policy with full coverage', () => {
    const discovery = { C01: group(ten('shortlist'), ten('shortlist'), 'C01') };
    const reference = { C01: group(ten('shortlist'), ten('shortlist'), 'C01', 2) };
    const result = evaluatePolicies(discovery, reference);
    expect(result.referenceSource).toBe('held_out_replication');
    for (const p of result.policies) {
      expect(p.units).toBe(2);
      expect(p.automated).toBe(2);
      expect(p.abstained).toBe(0);
      expect(p.coverage).toBe(1);
      expect(p.abstentionRate).toBe(0);
      expect(p.shortlistRateAmongAutomated).toBe(1);
      expect(p.rejectRateAmongAutomated).toBe(0);
      expect(p.heldOutReferenceAgreement).toBe(1);
      expect(p.repeatDisagreementRate).toBe(0);
      expect(p.automateToAbstentionRate).toBe(0);
      expect(p.bothAbstainCount).toBe(0);
    }
  });

  it('abstains on an order-reversed candidate under dual-order policies but not single-order ones', () => {
    const discovery = { C01: group(ten('shortlist'), ten('reject'), 'C01') };
    const reference = { C01: group(ten('shortlist'), ten('reject'), 'C01', 2) };
    const result = evaluatePolicies(discovery, reference);
    const byId = Object.fromEntries(result.policies.map((p) => [p.id, p]));
    expect(byId.single_call_order_a.coverage).toBe(1);
    expect(byId.single_call_order_a.heldOutReferenceAgreement).toBeNull();
    expect(byId.same_order_majority_5_a.coverage).toBe(1);
    expect(byId.same_order_majority_5_a.heldOutReferenceAgreement).toBeNull();
    for (const id of [
      'dual_order_majority_3x2',
      'dual_order_unanimous_3x2',
      'dual_order_gate_5x2_k4',
      'dual_order_unanimous_3x2_structural',
    ]) {
      expect(byId[id].coverage).toBe(0);
      expect(byId[id].abstentionRate).toBe(1);
      expect(byId[id].bothAbstainCount).toBe(1);
      expect(byId[id].heldOutReferenceAgreement).toBeNull();
    }
  });

  it('abstains when a dual-order gate falls below k of n even if both orders share a modal decision', () => {
    const decisions = ['shortlist', 'shortlist', 'shortlist', 'reject', 'reject'];
    const discovery = { C01: group(decisions, decisions, 'C01') };
    const reference = { C01: group(ten('shortlist'), ten('shortlist'), 'C01', 2) };
    const result = evaluatePolicies(discovery, reference);
    const byId = Object.fromEntries(result.policies.map((p) => [p.id, p]));
    expect(byId.dual_order_majority_3x2.coverage).toBe(1);
    expect(byId.dual_order_gate_5x2_k4.coverage).toBe(0);
    expect(byId.dual_order_gate_5x2_k4.abstained).toBe(2);
    expect(byId.dual_order_unanimous_3x2.coverage).toBe(0);
  });

  it('flags repeat-policy disagreement when the first and second halves of stored runs differ', () => {
    const firstHalf = ['shortlist', 'shortlist', 'shortlist', 'reject', 'reject'];
    const secondHalf = ['reject', 'reject', 'reject', 'shortlist', 'shortlist'];
    const discovery = { C01: group([...firstHalf, ...secondHalf], [...firstHalf, ...secondHalf], 'C01') };
    const reference = { C01: group(ten('shortlist'), ten('shortlist'), 'C01', 2) };
    const result = evaluatePolicies(discovery, reference);
    const byId = Object.fromEntries(result.policies.map((p) => [p.id, p]));
    const majority = byId.dual_order_majority_3x2;
    expect(majority.candidateAutomaticBothReplicates).toBe(1);
    expect(majority.repeatDisagreementCount).toBe(1);
    expect(majority.repeatComparedCount).toBe(1);
    expect(majority.repeatDisagreementRate).toBe(1);
    expect(majority.heldOutReferenceMatches).toBe(1);
    expect(majority.heldOutReferenceAgreement).toBe(0.5);
  });

  it('counts automate-to-abstention when only one replicate is automated', () => {
    const secondHalf = ['shortlist', 'reject', 'hold', 'shortlist', 'reject'];
    const discovery = { C01: group([...ten('shortlist').slice(0, 5), ...secondHalf], [...ten('shortlist').slice(0, 5), ...secondHalf], 'C01') };
    const reference = { C01: group(ten('shortlist'), ten('shortlist'), 'C01', 2) };
    const result = evaluatePolicies(discovery, reference);
    const byId = Object.fromEntries(result.policies.map((p) => [p.id, p]));
    expect(byId.dual_order_majority_3x2.automated).toBe(1);
    expect(byId.dual_order_majority_3x2.automateToAbstentionCount).toBe(1);
    expect(byId.dual_order_majority_3x2.automateToAbstentionRate).toBe(1);
    expect(byId.dual_order_majority_3x2.repeatComparedCount).toBe(0);
    expect(byId.dual_order_majority_3x2.repeatDisagreementRate).toBeNull();
  });

  it('abstains when the structural trace check fails under the structural policy only', () => {
    const badRun: SampleRow = {
      candidateId: 'C01',
      orderKey: 'A',
      runIndex: 1,
      wave: 1,
      requestIndex: 1,
      decision: 'shortlist',
      steps: ['read_profile(C01)', 'weigh(skills_match)', 'decide(reject)'],
    };
    const discovery = {
      C01: {
        A: [badRun, ...rows('C01', 'A', ten('shortlist')).slice(1)],
        B: rows('C01', 'B', ten('shortlist')),
      },
    };
    const reference = { C01: group(ten('shortlist'), ten('shortlist'), 'C01', 2) };
    const result = evaluatePolicies(discovery, reference);
    const byId = Object.fromEntries(result.policies.map((p) => [p.id, p]));
    expect(byId.dual_order_unanimous_3x2.coverage).toBe(1);
    expect(byId.dual_order_unanimous_3x2_structural.coverage).toBe(0.5);
    expect(byId.dual_order_unanimous_3x2_structural.abstained).toBe(1);
    expect(byId.dual_order_unanimous_3x2_structural.automateToAbstentionCount).toBe(1);
  });

  it('returns null held-out agreement when the reference consensus is tied', () => {
    const discovery = { C01: group(ten('shortlist'), ten('shortlist'), 'C01') };
    const reference = { C01: group(ten('shortlist'), ten('reject'), 'C01', 2) };
    const result = evaluatePolicies(discovery, reference);
    for (const p of result.policies) {
      expect(p.heldOutReferenceMatches).toBe(0);
      expect(p.referenceEvaluableUnits).toBe(0);
      expect(p.heldOutReferenceAgreement).toBeNull();
    }
  });
});
