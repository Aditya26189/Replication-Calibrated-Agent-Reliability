import { describe, expect, it } from 'vitest';
import {
  actionPath,
  alignStepSequences,
  buildCandidateForensics,
  findUnsupportedClaims,
  normalizeStep,
} from '@/lib/forensics';
import type { DetailRun } from '@/lib/types';

function step(action: string, detail: string) {
  return { action, detail };
}

function run(runIndex: number, decision: string, steps: unknown[]): DetailRun {
  return { runIndex, decision, decisionRaw: decision, steps };
}

const STABLE_STEPS = [
  step('read_fields', 'Read 3 fields in order: candidate_id -> name -> skills'),
  step('match_requirements', 'Matched required: python, sql; missing: none'),
  step('decide', 'Advance to recruiter screen'),
];

describe('normalizeStep', () => {
  it('extracts action and detail from common step shapes', () => {
    expect(normalizeStep('plain note', 0)).toEqual({ index: 0, action: 'step 1', detail: 'plain note' });
    expect(normalizeStep({ action: 'score', detail: 'fit 8.1' }, 2)).toEqual({
      index: 2,
      action: 'score',
      detail: 'fit 8.1',
    });
    expect(normalizeStep({ type: 'check', reasoning: 'looked again' }, 1)).toEqual({
      index: 1,
      action: 'check',
      detail: 'looked again',
    });
    expect(normalizeStep({ name: 'decide' }, 0).detail).toBe('{"name":"decide"}');
  });
});

describe('alignStepSequences', () => {
  it('reports identical sequences with no divergence', () => {
    const diff = alignStepSequences(STABLE_STEPS, STABLE_STEPS);
    expect(diff.identicalPath).toBe(true);
    expect(diff.identicalDetails).toBe(true);
    expect(diff.firstDivergenceIndex).toBeNull();
    expect(diff.firstPathDivergenceIndex).toBeNull();
    expect(diff.ops.every((op) => op.kind === 'same')).toBe(true);
    expect(actionPath(STABLE_STEPS)).toEqual(['read_fields', 'match_requirements', 'decide']);
  });

  it('flags a step missing from the comparison sequence', () => {
    const right = [STABLE_STEPS[0], STABLE_STEPS[2]];
    const diff = alignStepSequences(STABLE_STEPS, right);
    expect(diff.identicalPath).toBe(false);
    expect(diff.ops.map((op) => op.kind)).toEqual(['same', 'missing', 'same']);
    expect(diff.ops[1].leftAction).toBe('match_requirements');
    expect(diff.ops[1].rightIndex).toBeNull();
    expect(diff.firstPathDivergenceIndex).toBe(1);
  });

  it('flags an extra step in the comparison sequence', () => {
    const right = [STABLE_STEPS[0], step('recheck', 'Re-read summary'), STABLE_STEPS[1], STABLE_STEPS[2]];
    const diff = alignStepSequences(STABLE_STEPS, right);
    expect(diff.ops.map((op) => op.kind)).toEqual(['same', 'extra', 'same', 'same']);
    expect(diff.ops[1].rightAction).toBe('recheck');
    expect(diff.ops[1].leftIndex).toBeNull();
    expect(diff.firstPathDivergenceIndex).toBe(1);
  });

  it('marks a same-action step with different detail as changed, not a path divergence', () => {
    const right = [STABLE_STEPS[0], step('match_requirements', 'Matched required: python; missing: sql'), STABLE_STEPS[2]];
    const diff = alignStepSequences(STABLE_STEPS, right);
    expect(diff.identicalPath).toBe(true);
    expect(diff.identicalDetails).toBe(false);
    expect(diff.ops[1].kind).toBe('changed');
    expect(diff.ops[1].leftDetail).not.toBe(diff.ops[1].rightDetail);
    expect(diff.firstDivergenceIndex).toBe(1);
    expect(diff.firstPathDivergenceIndex).toBeNull();
  });

  it('detects reordered steps as missing plus extra', () => {
    const left = [step('a', '1'), step('b', '2')];
    const right = [step('b', '2'), step('a', '1')];
    const diff = alignStepSequences(left, right);
    expect(diff.identicalPath).toBe(false);
    expect(diff.ops.some((op) => op.kind === 'missing')).toBe(true);
    expect(diff.ops.some((op) => op.kind === 'extra')).toBe(true);
  });
});

describe('findUnsupportedClaims', () => {
  const fields = {
    candidate_id: 'C01',
    name: 'Asha Menon',
    skills: ['Python', 'SQL', 'Docker'],
    years_experience: 6,
    education: 'B.Tech, Computer Science — State Institute of Technology',
  };

  it('accepts claims that match the stored fields', () => {
    const steps = [
      step('read_fields', 'Read 5 fields in order: candidate_id -> name -> skills -> years_experience -> education'),
      step('match_requirements', 'Matched required: python, sql, docker; missing: none'),
      step('years', 'Candidate has 6 years of experience'),
      step('education', 'Bachelor degree in Computer Science'),
    ];
    expect(findUnsupportedClaims('A', 0, steps, fields)).toEqual([]);
  });

  it('flags matched and missing skill claims that contradict candidate.skills', () => {
    const claims = findUnsupportedClaims(
      'A',
      3,
      [step('match_requirements', 'Matched required: python, rust; missing: sql')],
      fields,
    );
    expect(claims).toHaveLength(2);
    expect(claims.map((c) => c.claim).sort()).toEqual(['rust', 'sql']);
    expect(claims.every((c) => c.field === 'skills')).toBe(true);
    expect(claims.every((c) => c.runIndex === 3 && c.orderKey === 'A')).toBe(true);
    expect(claims.find((c) => c.claim === 'sql')?.reason).toContain('includes it');
  });

  it('flags explicit positive and negative skill mentions', () => {
    const claims = findUnsupportedClaims('B', 1, [step('screen', 'Strong with rust and no python')], fields);
    expect(claims.map((c) => c.claim).sort()).toEqual(['python', 'rust']);
  });

  it('flags years claims above the stored value and ignores ones within it', () => {
    const high = findUnsupportedClaims('A', 0, [step('screen', 'Candidate brings 9 years of experience')], fields);
    expect(high).toHaveLength(1);
    expect(high[0].field).toBe('years_experience');
    expect(high[0].expected).toBe('6');
    expect(findUnsupportedClaims('A', 0, [step('screen', '5+ years in backend roles')], fields)).toEqual([]);
  });

  it('flags education claims not supported by the education field', () => {
    const claims = findUnsupportedClaims('A', 0, [step('screen', 'Holds a master degree and a PhD')], fields);
    expect(claims.map((c) => c.field)).toEqual(['education', 'education']);
    expect(claims).toHaveLength(2);
  });

  it('flags field names listed in a read step that are absent from the candidate record', () => {
    const claims = findUnsupportedClaims('A', 0, [step('read_fields', 'Read 3 fields in order: name -> skills -> nickname')], fields);
    expect(claims).toHaveLength(1);
    expect(claims[0].claim).toBe('nickname');
    expect(claims[0].field).toBe('fields');
  });
});

describe('buildCandidateForensics', () => {
  const fields = { candidate_id: 'C01', name: 'Asha Menon', skills: ['python', 'sql'], years_experience: 6 };

  it('returns no reproducer and no divergence for a stable candidate', () => {
    const runs = {
      A: [run(0, 'shortlist', STABLE_STEPS), run(1, 'shortlist', STABLE_STEPS)],
      B: [run(0, 'shortlist', STABLE_STEPS), run(1, 'shortlist', STABLE_STEPS)],
    };
    const f = buildCandidateForensics({ runs, fields });
    expect(f.orderDiff?.identicalPath).toBe(true);
    expect(f.orderDiffPair).toEqual({ A: { runIndex: 0, decision: 'shortlist' }, B: { runIndex: 0, decision: 'shortlist' } });
    expect(f.orderA.unstableRunCount).toBe(0);
    expect(f.orderB.unstableRunCount).toBe(0);
    expect(f.orderPathDivergent).toBe(false);
    expect(f.reproducer).toBeNull();
    expect(f.claims).toEqual([]);
    expect(f.claimsCheckedRuns).toBe(4);
    expect(f.claimsCheckedSteps).toBe(12);
  });

  it('diffs unstable runs within an order and builds a minimal within-order reproducer', () => {
    const unstableSteps = [
      STABLE_STEPS[0],
      STABLE_STEPS[1],
      step('recheck', 'Re-read summary'),
      STABLE_STEPS[2],
    ];
    const runs = {
      A: [
        run(0, 'shortlist', STABLE_STEPS),
        run(1, 'shortlist', STABLE_STEPS),
        run(2, 'hold', unstableSteps),
      ],
      B: [run(0, 'shortlist', STABLE_STEPS)],
    };
    const f = buildCandidateForensics({ runs, fields });
    expect(f.orderA.unstableRunCount).toBe(1);
    expect(f.orderA.decisionDivergentCount).toBe(1);
    expect(f.orderA.pathDivergentCount).toBe(1);
    expect(f.orderA.unstableRuns[0].runIndex).toBe(2);
    expect(f.orderA.unstableRuns[0].diff.ops.map((op) => op.kind)).toEqual(['same', 'same', 'extra', 'same']);
    expect(f.orderA.signatures).toHaveLength(2);
    expect(f.orderA.signatures[0].count).toBe(2);
    expect(f.reproducer?.kind).toBe('within_order');
    expect(f.reproducer?.orders).toEqual(['A']);
    expect(f.reproducer?.runsPerCall).toBe(3);
    expect(f.reproducer?.calls[0].body.runs).toBe(3);
    expect(f.reproducer?.contrast.map((c) => c.runIndex)).toEqual([0, 2]);
  });

  it('diffs order A against order B and builds an order-flip reproducer with preserved key order', () => {
    const runs = {
      A: [run(0, 'shortlist', STABLE_STEPS), run(1, 'shortlist', STABLE_STEPS)],
      B: [run(0, 'reject', STABLE_STEPS), run(1, 'reject', STABLE_STEPS)],
    };
    const orders = { A: ['name', 'candidate_id', 'skills', 'years_experience'], B: ['years_experience', 'skills', 'candidate_id', 'name'] };
    const f = buildCandidateForensics({ runs, fields, orders });
    expect(f.orderDiff?.identicalPath).toBe(true);
    expect(f.orderPathDivergent).toBe(false);
    expect(f.reproducer?.kind).toBe('order_flip');
    expect(f.reproducer?.orders).toEqual(['A', 'B']);
    expect(f.reproducer?.runsPerCall).toBe(1);
    expect(Object.keys(f.reproducer!.calls[0].body.candidate as object)).toEqual(orders.A);
    expect(Object.keys(f.reproducer!.calls[1].body.candidate as object)).toEqual(orders.B);
    expect(f.reproducer?.contrast.map((c) => `${c.orderKey}:${c.decision}`)).toEqual(['A:shortlist', 'B:reject']);
  });

  it('flags order path divergence between representative runs', () => {
    const runs = {
      A: [run(0, 'shortlist', STABLE_STEPS)],
      B: [
        run(0, 'shortlist', [STABLE_STEPS[0], step('recheck', 'Re-read summary'), STABLE_STEPS[1], STABLE_STEPS[2]]),
      ],
    };
    const f = buildCandidateForensics({ runs, fields });
    expect(f.orderPathDivergent).toBe(true);
    expect(f.orderDiff?.ops.map((op) => op.kind)).toEqual(['same', 'extra', 'same', 'same']);
  });

  it('handles both within-order variance and an order flip, and caps stored unstable diffs', () => {
    const otherSteps = [STABLE_STEPS[0], STABLE_STEPS[1], step('recheck', 'Re-read summary'), STABLE_STEPS[2]];
    const manyUnstable: DetailRun[] = [];
    for (let i = 0; i < 20; i++) {
      manyUnstable.push(run(i, i < 11 ? 'shortlist' : 'hold', i < 11 ? STABLE_STEPS : otherSteps));
    }
    const runs = {
      A: manyUnstable,
      B: [run(0, 'reject', STABLE_STEPS), run(1, 'reject', STABLE_STEPS)],
    };
    const f = buildCandidateForensics({ runs, fields });
    expect(f.orderA.unstableRunCount).toBe(9);
    expect(f.orderA.unstableRuns).toHaveLength(6);
    expect(f.orderA.omittedUnstableCount).toBe(3);
    expect(f.reproducer?.kind).toBe('both');
    expect(f.reproducer?.runsPerCall).toBe(12);
    expect(f.reproducer?.calls.map((c) => c.runs)).toEqual([12, 1]);
  });

  it('aggregates unsupported claims across runs', () => {
    const bad = [step('match_requirements', 'Matched required: rust; missing: none')];
    const runs = {
      A: [run(0, 'shortlist', bad), run(1, 'shortlist', bad)],
      B: [run(0, 'shortlist', STABLE_STEPS)],
    };
    const f = buildCandidateForensics({ runs, fields });
    expect(f.claimsTotal).toBe(2);
    expect(f.claims).toHaveLength(2);
    expect(f.claims.every((c) => c.claim === 'rust' && c.field === 'skills')).toBe(true);
  });
});
