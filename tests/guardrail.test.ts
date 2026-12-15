import { describe, expect, it } from 'vitest';
import { evaluateGuardrail, guardrailPresets, normalizeGuardrailConfig } from '@/lib/guardrail';
import type { DetailRun, GuardrailCandidateInput, GuardrailConfig } from '@/lib/types';

function step(action: string, detail: string) {
  return { action, detail };
}

function validSteps(decision: string, candidateId = 'C01'): string[] {
  return [`read_profile(${candidateId})`, 'weigh(skills_match)', `decide(${decision})`];
}

const PROSE_UNSUPPORTED_STEPS = [
  step('read_fields', 'Read 2 fields in order: name -> skills'),
  step('match_requirements', 'Matched required: rust; missing: none'),
  step('decide', 'Advance to recruiter screen'),
];

const FIELDS = {
  name: 'Ada Lovelace',
  skills: 'python, sql',
  years_experience: 4,
  education: 'BSc Computer Science',
};

function run(runIndex: number, decision: string, steps: unknown[] = validSteps(decision)): DetailRun {
  return { runIndex, decision, decisionRaw: decision, steps };
}

function candidate(candidateId: string, fields: Record<string, unknown> = FIELDS): GuardrailCandidateInput {
  return { candidateId, label: `${candidateId} · Ada Lovelace`, name: 'Ada Lovelace', fields };
}

function sequencing(count: number, decision: string, steps?: unknown[]): DetailRun[] {
  return Array.from({ length: count }, (_, index) => run(index, decision, steps ?? validSteps(decision)));
}

function config(overrides: Partial<GuardrailConfig> = {}): GuardrailConfig {
  return { sampleSize: 3, minAgree: 3, evidenceGate: true, ...overrides };
}

describe('guardrailPresets', () => {
  it('lists a sorted, de-duplicated grid bounded by runsPerOrder', () => {
    const presets = guardrailPresets(50);
    expect(presets.map((p) => [p.sampleSize, p.minAgree])).toEqual([
      [1, 1],
      [2, 2],
      [3, 2],
      [3, 3],
      [5, 4],
      [5, 5],
      [10, 8],
      [10, 10],
      [50, 50],
    ]);
    expect(presets.every((p) => p.evidenceGate)).toBe(true);
  });

  it('filters presets that need more runs than the study has', () => {
    expect(guardrailPresets(3).map((p) => [p.sampleSize, p.minAgree])).toEqual([
      [1, 1],
      [2, 2],
      [3, 2],
      [3, 3],
    ]);
    expect(guardrailPresets(1).map((p) => [p.sampleSize, p.minAgree])).toEqual([[1, 1]]);
    expect(guardrailPresets(2).map((p) => [p.sampleSize, p.minAgree])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });
});

describe('normalizeGuardrailConfig', () => {
  it('clamps sample size and agreement threshold into a usable range', () => {
    expect(normalizeGuardrailConfig(config({ sampleSize: 0, minAgree: 0 }), 10)).toEqual({
      sampleSize: 1,
      minAgree: 1,
      evidenceGate: true,
    });
    expect(normalizeGuardrailConfig(config({ sampleSize: 99, minAgree: 99 }), 10)).toEqual({
      sampleSize: 10,
      minAgree: 10,
      evidenceGate: true,
    });
    expect(normalizeGuardrailConfig(config({ sampleSize: 3, minAgree: 5 }), 10)).toEqual({
      sampleSize: 3,
      minAgree: 3,
      evidenceGate: true,
    });
  });
});

describe('evaluateGuardrail decision rule', () => {
  it('auto-approves a candidate whose two orders agree k of n times with supported evidence', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: { A: sequencing(3, 'shortlist'), B: sequencing(3, 'shortlist') },
        },
        runsPerOrder: 3,
      },
      config(),
    );
    const outcome = result.selected.candidates[0];
    expect(outcome.outcome).toBe('auto');
    expect(outcome.decision).toBe('shortlist');
    expect(outcome.matchesConsensus).toBe(true);
    expect(outcome.reasons).toEqual([]);
    expect(outcome.evidence).toEqual({
      fieldsPresent: true,
      stepsPresent: true,
      structuralOk: true,
      claimsSupported: true,
      claimsFound: 0,
    });
    expect(result.referenceSource).toBe('same_sample');
    expect(result.selected.metrics).toMatchObject({
      totalCandidates: 1,
      autoDecided: 1,
      reviewCount: 0,
      coverage: 1,
      reviewShare: 0,
      autoCorrect: 1,
      autoAccuracy: 1,
      consistentShare: 1,
    });
  });

  it('routes to review when either order fails unanimity at k of n', () => {
    const candidateRuns = {
      C01: {
        A: [run(0, 'shortlist'), run(1, 'shortlist'), run(2, 'hold')],
        B: [run(0, 'shortlist'), run(1, 'shortlist'), run(2, 'shortlist')],
      },
    };
    const strict = evaluateGuardrail(
      { candidates: [candidate('C01')], runsByCandidate: candidateRuns, runsPerOrder: 3 },
      config({ sampleSize: 3, minAgree: 3 }),
    );
    expect(strict.selected.candidates[0].outcome).toBe('review');
    expect(strict.selected.candidates[0].decision).toBeNull();
    expect(strict.selected.candidates[0].matchesConsensus).toBeNull();
    expect(strict.selected.candidates[0].reasons).toEqual(['unanimity']);
    expect(strict.selected.metrics.reviewReasons.unanimity).toBe(1);

    const relaxed = evaluateGuardrail(
      { candidates: [candidate('C01')], runsByCandidate: candidateRuns, runsPerOrder: 3 },
      config({ sampleSize: 3, minAgree: 2 }),
    );
    expect(relaxed.selected.candidates[0].outcome).toBe('auto');
    expect(relaxed.selected.candidates[0].decision).toBe('shortlist');
  });

  it('routes to review when the two sampled orders disagree even if each is unanimous', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: { A: sequencing(3, 'shortlist'), B: sequencing(3, 'hold') },
        },
        runsPerOrder: 3,
      },
      config({ minAgree: 2 }),
    );
    const outcome = result.selected.candidates[0];
    expect(outcome.outcome).toBe('review');
    expect(outcome.reasons).toEqual(['order_disagreement']);
    expect(result.selected.metrics.reviewShare).toBe(1);
  });

  it('lists multiple review reasons when more than one check fails', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: {
            A: [run(0, 'shortlist'), run(1, 'hold'), run(2, 'reject')],
            B: sequencing(3, 'shortlist'),
          },
        },
        runsPerOrder: 3,
      },
      config({ sampleSize: 3, minAgree: 3 }),
    );
    expect(result.selected.candidates[0].reasons).toEqual(['unanimity', 'order_disagreement']);
    expect(result.selected.metrics.reviewReasons).toEqual({
      insufficient_runs: 0,
      unanimity: 1,
      order_disagreement: 1,
      evidence: 0,
    });
  });

  it('routes to review for missing steps, unsupported claims or empty fields', () => {
    const noSteps = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: {
            A: [run(0, 'shortlist'), run(1, 'shortlist'), run(2, 'shortlist', [])],
            B: sequencing(3, 'shortlist'),
          },
        },
        runsPerOrder: 3,
      },
      config(),
    );
    expect(noSteps.selected.candidates[0].reasons).toEqual(['evidence']);
    expect(noSteps.selected.candidates[0].evidence?.stepsPresent).toBe(false);

    const claim = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: {
            A: [run(0, 'shortlist'), run(1, 'shortlist', PROSE_UNSUPPORTED_STEPS), run(2, 'shortlist')],
            B: sequencing(3, 'shortlist'),
          },
        },
        runsPerOrder: 3,
      },
      config(),
    );
    expect(claim.selected.candidates[0].reasons).toEqual(['evidence']);
    expect(claim.selected.candidates[0].evidence).toEqual({
      fieldsPresent: true,
      stepsPresent: true,
      structuralOk: false,
      claimsSupported: false,
      claimsFound: 1,
    });

    const noFields = evaluateGuardrail(
      {
        candidates: [candidate('C01', {})],
        runsByCandidate: {
          C01: { A: sequencing(3, 'shortlist'), B: sequencing(3, 'shortlist') },
        },
        runsPerOrder: 3,
      },
      config(),
    );
    expect(noFields.selected.candidates[0].reasons).toEqual(['evidence']);
    expect(noFields.selected.candidates[0].evidence?.fieldsPresent).toBe(false);
  });

  it('skips the evidence gate when disabled', () => {
    const input = {
      candidates: [candidate('C01')],
      runsByCandidate: {
        C01: {
          A: [run(0, 'shortlist', PROSE_UNSUPPORTED_STEPS), run(1, 'shortlist'), run(2, 'shortlist')],
          B: sequencing(3, 'shortlist'),
        },
      },
      runsPerOrder: 3,
    };
    const gated = evaluateGuardrail(input, config({ evidenceGate: true }));
    expect(gated.selected.candidates[0].outcome).toBe('review');
    const open = evaluateGuardrail(input, config({ evidenceGate: false }));
    expect(open.selected.candidates[0].outcome).toBe('auto');
    expect(open.selected.candidates[0].evidence).toBeNull();
  });

  it('judges only the first n runs per order', () => {
    const lateClaim = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: {
            A: [run(0, 'shortlist'), run(1, 'shortlist', PROSE_UNSUPPORTED_STEPS), run(2, 'shortlist')],
            B: [run(0, 'shortlist'), run(1, 'shortlist'), run(2, 'shortlist')],
          },
        },
        runsPerOrder: 3,
      },
      config({ sampleSize: 1, minAgree: 1 }),
    );
    expect(lateClaim.selected.candidates[0].outcome).toBe('auto');

    const earlyClaim = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: {
            A: [run(0, 'shortlist', PROSE_UNSUPPORTED_STEPS), run(1, 'shortlist'), run(2, 'shortlist')],
            B: [run(0, 'shortlist'), run(1, 'shortlist'), run(2, 'shortlist')],
          },
        },
        runsPerOrder: 3,
      },
      config({ sampleSize: 1, minAgree: 1 }),
    );
    expect(earlyClaim.selected.candidates[0].outcome).toBe('review');
    expect(earlyClaim.selected.candidates[0].reasons).toEqual(['evidence']);
  });

  it('compares the sampled decision against the pooled consensus of all stored runs', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: {
            A: [run(0, 'hold'), run(1, 'shortlist'), run(2, 'shortlist')],
            B: [run(0, 'hold'), run(1, 'shortlist'), run(2, 'shortlist')],
          },
        },
        runsPerOrder: 3,
      },
      config({ sampleSize: 1, minAgree: 1 }),
    );
    const outcome = result.selected.candidates[0];
    expect(outcome.outcome).toBe('auto');
    expect(outcome.decision).toBe('hold');
    expect(outcome.consensusDecision).toBe('shortlist');
    expect(outcome.matchesConsensus).toBe(false);
    expect(result.selected.metrics.autoAccuracy).toBe(0);
    expect(result.selected.metrics.consistentShare).toBe(0);
  });

  it('routes a candidate with fewer than n runs in an order to review as insufficient', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: { A: sequencing(3, 'shortlist'), B: sequencing(2, 'shortlist') },
        },
        runsPerOrder: 3,
      },
      config(),
    );
    const outcome = result.selected.candidates[0];
    expect(outcome.outcome).toBe('review');
    expect(outcome.reasons).toEqual(['insufficient_runs']);
    expect(outcome.sampleB.n).toBe(2);
    expect(outcome.decision).toBeNull();
  });

  it('breaks pooled consensus ties deterministically by decision name', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: {
            A: [run(0, 'shortlist'), run(1, 'hold')],
            B: [run(0, 'shortlist'), run(1, 'hold')],
          },
        },
        runsPerOrder: 2,
      },
      config({ sampleSize: 2, minAgree: 2 }),
    );
    expect(result.selected.candidates[0].consensusDecision).toBe('hold');
    expect(result.selected.candidates[0].consensusShare).toBe(0.5);
  });
});

describe('evaluateGuardrail aggregate metrics', () => {
  const input = {
    candidates: [candidate('C01'), candidate('C02'), candidate('C03')],
    runsByCandidate: {
      C01: { A: sequencing(4, 'shortlist'), B: sequencing(4, 'shortlist') },
      C02: { A: sequencing(4, 'shortlist'), B: sequencing(4, 'hold') },
      C03: {
        A: [run(0, 'hold', PROSE_UNSUPPORTED_STEPS), run(1, 'hold'), run(2, 'hold'), run(3, 'hold')],
        B: [run(0, 'hold'), run(1, 'hold'), run(2, 'hold'), run(3, 'hold')],
      },
    },
    runsPerOrder: 4,
  };

  it('computes before metrics from all stored runs', () => {
    const result = evaluateGuardrail(input, config({ sampleSize: 2, minAgree: 2 }));
    expect(result.before).toEqual({
      totalCandidates: 3,
      candidatesWithRuns: 3,
      totalRuns: 24,
      consensusAgreement: 5 / 6,
      orderAgreementRate: 2 / 3,
      orderAgreeingCount: 2,
      orderComparisonCount: 3,
      unanimousCandidateRate: 2 / 3,
      unanimousCandidateCount: 2,
    });
  });

  it('computes after metrics, review share and reason counts', () => {
    const result = evaluateGuardrail(input, config({ sampleSize: 2, minAgree: 2 }));
    expect(result.selected.metrics).toEqual({
      totalCandidates: 3,
      autoDecided: 1,
      reviewCount: 2,
      coverage: 1 / 3,
      reviewShare: 2 / 3,
      autoCorrect: 1,
      autoAccuracy: 1,
      consistentShare: 1 / 3,
      reviewReasons: { insufficient_runs: 0, unanimity: 0, order_disagreement: 1, evidence: 1 },
    });
  });

  it('propagates the gate setting to every grid row and includes a custom selected config', () => {
    const result = evaluateGuardrail(input, config({ sampleSize: 2, minAgree: 1, evidenceGate: false }));
    expect(result.grid.length).toBeGreaterThan(0);
    expect(result.grid.every((row) => row.config.evidenceGate === false)).toBe(true);
    const custom = result.grid.find((row) => row.config.sampleSize === 2 && row.config.minAgree === 1);
    expect(custom).toBeDefined();
    expect(custom?.metrics).toEqual(result.selected.metrics);
    const sizes = result.grid.map((row) => row.config.sampleSize);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);

    const presets = guardrailPresets(4).map((p) => `${p.sampleSize}:${p.minAgree}`);
    const expected = [...new Set([...presets, '2:1'])].sort((a, b) => {
      const [an, ak] = a.split(':').map(Number);
      const [bn, bk] = b.split(':').map(Number);
      return an - bn || ak - bk;
    });
    expect(
      result.grid.map((row) => `${row.config.sampleSize}:${row.config.minAgree}`),
    ).toEqual(expected);
  });

  it('is deterministic across repeated evaluations', () => {
    const first = evaluateGuardrail(input, config({ sampleSize: 2, minAgree: 2 }));
    const second = evaluateGuardrail(input, config({ sampleSize: 2, minAgree: 2 }));
    expect(second).toEqual(first);
  });
});

describe('evaluateGuardrail held-out reference consensus', () => {
  it('scores agreement against disjoint reference runs, not the sampled runs', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: { A: sequencing(3, 'shortlist'), B: sequencing(3, 'shortlist') },
        },
        referenceRunsByCandidate: {
          C01: { A: sequencing(3, 'reject'), B: sequencing(3, 'reject') },
        },
        runsPerOrder: 3,
      },
      config(),
    );
    expect(result.referenceSource).toBe('held_out');
    const outcome = result.selected.candidates[0];
    expect(outcome.outcome).toBe('auto');
    expect(outcome.decision).toBe('shortlist');
    expect(outcome.consensusDecision).toBe('reject');
    expect(outcome.matchesConsensus).toBe(false);
    expect(result.selected.metrics).toMatchObject({
      autoDecided: 1,
      autoCorrect: 0,
      autoAccuracy: 0,
      coverage: 1,
    });
  });

  it('does not let the sampled runs influence the reference consensus', () => {
    const heuristic = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: { A: sequencing(3, 'shortlist'), B: sequencing(3, 'reject') },
        },
        referenceRunsByCandidate: {
          C01: { A: sequencing(3, 'reject'), B: sequencing(3, 'reject') },
        },
        runsPerOrder: 3,
      },
      config({ sampleSize: 2, minAgree: 2 }),
    );
    const differentSample = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: { A: sequencing(3, 'reject', validSteps('reject')), B: sequencing(3, 'reject') },
        },
        referenceRunsByCandidate: {
          C01: { A: sequencing(3, 'reject'), B: sequencing(3, 'reject') },
        },
        runsPerOrder: 3,
      },
      config({ sampleSize: 2, minAgree: 2 }),
    );
    const consensusA = heuristic.selected.candidates[0].consensusDecision;
    const consensusB = differentSample.selected.candidates[0].consensusDecision;
    expect(consensusA).toBe('reject');
    expect(consensusB).toBe('reject');
    expect(heuristic.selected.metrics.reviewReasons).toMatchObject({ order_disagreement: 1 });
  });

  it('treats an evidence gate with malformed label traces as failing structure', () => {
    const result = evaluateGuardrail(
      {
        candidates: [candidate('C01')],
        runsByCandidate: {
          C01: { A: sequencing(3, 'shortlist', PROSE_UNSUPPORTED_STEPS), B: sequencing(3, 'shortlist') },
        },
        runsPerOrder: 3,
      },
      config(),
    );
    const outcome = result.selected.candidates[0];
    expect(outcome.outcome).toBe('review');
    expect(outcome.evidence?.structuralOk).toBe(false);
    expect(outcome.reasons).toContain('evidence');
  });
});
