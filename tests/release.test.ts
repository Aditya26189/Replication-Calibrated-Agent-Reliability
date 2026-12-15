import { describe, expect, it } from 'vitest';
import { buildFindingsMemo } from '@/lib/memo';
import { buildReleaseBundle, runsToCsv, sha256, type BuildBundleInput, type ReleaseObservation } from '@/lib/release';
import type {
  CandidateResult,
  GuardrailBeforeMetrics,
  GuardrailConfigResult,
  GuardrailMetrics,
  OrderStats,
  StudySummary,
} from '@/lib/types';

const ORDER_STATS: OrderStats = {
  orderKey: 'A',
  n: 10,
  distinct: 1,
  counts: { shortlist: 10 },
  modalDecision: 'shortlist',
  modalShare: 1,
  entropyBits: 0,
  unanimous: true,
};

function candidateResult(candidateId: string, orderSensitive: boolean): CandidateResult {
  return {
    candidateId,
    label: `${candidateId} · Ada Lovelace`,
    name: 'Ada Lovelace',
    orderA: ORDER_STATS,
    orderB: { ...ORDER_STATS, orderKey: 'B' },
    combined: ORDER_STATS,
    orderModalStable: !orderSensitive,
    tvDistance: 0,
    orderSensitive,
  };
}

function summary(overrides: Partial<StudySummary> = {}): StudySummary {
  return {
    id: '519668a1',
    targetName: 'Calibration fixture',
    targetKind: 'calibration',
    status: 'complete',
    runsPerOrder: 50,
    createdAt: '2026-12-16T10:00:00.000Z',
    finishedAt: '2026-12-16T10:05:00.000Z',
    totalBatches: 80,
    finishedBatches: 80,
    failedBatches: 0,
    error: null,
    candidatesCount: 2,
    meanModalShare: 0.9,
    ciLow: 0.82,
    ciHigh: 0.97,
    meanInstability: 0.1,
    zeroInstabilityCells: 3,
    meanOrderEffect: -0.02,
    unanimousCellRate: 0.75,
    unanimousCells: 3,
    totalCells: 4,
    candidateUnanimousCount: 1,
    candidateUnanimousRate: 0.5,
    orderSensitiveCount: 1,
    orderSensitiveRate: 0.5,
    orderDistributionDiffCount: 1,
    meanTvDistance: 0.12,
    decisionMix: { shortlist: 90, hold: 10 },
    totalRuns: 200,
    candidates: [candidateResult('C01', false), candidateResult('C02', true)],
    leastConsistent: [],
    orderFlips: [candidateResult('C02', true)],
    decisions: ['shortlist', 'hold'],
    ...overrides,
  };
}

const BEFORE: GuardrailBeforeMetrics = {
  totalCandidates: 2,
  candidatesWithRuns: 2,
  totalRuns: 200,
  consensusAgreement: 0.9,
  orderAgreementRate: 0.5,
  orderAgreeingCount: 1,
  orderComparisonCount: 2,
  unanimousCandidateRate: 0.5,
  unanimousCandidateCount: 1,
};

const METRICS: GuardrailMetrics = {
  totalCandidates: 2,
  autoDecided: 1,
  reviewCount: 1,
  coverage: 0.5,
  reviewShare: 0.5,
  autoCorrect: 1,
  autoAccuracy: 1,
  consistentShare: 0.5,
  reviewReasons: { insufficient_runs: 0, unanimity: 0, order_disagreement: 1, evidence: 0 },
};

const SELECTED: GuardrailConfigResult = {
  config: { sampleSize: 3, minAgree: 3, evidenceGate: true },
  metrics: METRICS,
  candidates: [],
};

function observations(): ReleaseObservation[] {
  return [
    {
      candidateId: 'C01',
      orderKey: 'A',
      runIndex: 0,
      decision: 'shortlist',
      decisionRaw: 'shortlist',
      steps: [{ action: 'decide', detail: 'Advance' }],
    },
    {
      candidateId: 'C01',
      orderKey: 'B',
      runIndex: 0,
      decision: 'hold',
      decisionRaw: 'hold',
      steps: [],
    },
  ];
}

function bundleInput(overrides: Partial<BuildBundleInput> = {}): BuildBundleInput {
  return {
    generatedAt: '2026-12-16T12:00:00.000Z',
    summary: summary(),
    candidates: [
      { candidateId: 'C01', label: 'C01 · Ada', fields: { name: 'Ada' }, source: 'calibration' },
      { candidateId: 'C02', label: 'C02 · Ada', fields: { name: 'Ada' }, source: 'calibration' },
    ],
    observations: observations(),
    guardrailBefore: BEFORE,
    guardrailSelected: SELECTED,
    ...overrides,
  };
}

describe('buildFindingsMemo', () => {
  it('states headline numbers, methods and every pre-registered threshold', () => {
    const memo = buildFindingsMemo({
      summary: summary(),
      guardrailBefore: BEFORE,
      guardrailSelected: SELECTED,
      generatedAt: '2026-12-16T12:00:00.000Z',
    });
    expect(memo).toContain('# Findings memo');
    expect(memo).toContain('90.0%');
    expect(memo).toContain('82.0%–97.0%');
    expect(memo).toContain('1 of 2 candidates change');
    expect(memo).toContain('cluster-bootstrap');
    expect(memo).toContain('seed 20261216');
    expect(memo).toContain('order-sensitive when its most common decision under Order A differs');
    expect(memo).toContain('3 of 3');
    expect(memo).toContain('pooled modal decision across all stored runs');
  });

  it('labels calibration fixtures as instrument checks, not agent measurements', () => {
    const memo = buildFindingsMemo({
      summary: summary(),
      guardrailBefore: null,
      guardrailSelected: null,
      generatedAt: '2026-12-16T12:00:00.000Z',
    });
    expect(memo).toContain('not measurements of the HyperQuark toy agent');
  });

  it('is deterministic for the same inputs', () => {
    const input = { summary: summary(), guardrailBefore: BEFORE, guardrailSelected: SELECTED, generatedAt: 'x' };
    expect(buildFindingsMemo(input)).toEqual(buildFindingsMemo(input));
  });
});

describe('runsToCsv and sha256', () => {
  it('writes one CSV row per observation with quoted steps JSON', () => {
    const csv = runsToCsv('519668a1', observations());
    const lines = csv.trimEnd().split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('study_id,candidate_id,order_key,run_index,decision,decision_raw,steps_json');
    expect(lines[1]).toContain('C01,A,0,shortlist');
    expect(lines[1]).toContain(
      '"[{""action"":""decide"",""detail"":""Advance""}]"',
    );  });

  it('hashes text with SHA-256', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('buildReleaseBundle', () => {
  it('ships manifest hashes that match the bundled artifacts and stored counts', () => {
    const bundle = buildReleaseBundle(bundleInput());
    expect(bundle.manifest.counts).toEqual({
      observations: 2,
      candidates: 2,
      runsPerOrder: 50,
      totalRuns: 200,
    });
    expect(bundle.manifest.memoSha256).toBe(sha256(bundle.memo));
    expect(bundle.manifest.runsCsvSha256).toBe(sha256(bundle.runsCsv));
    expect(bundle.manifest.snapshotSha256).toBe(sha256(JSON.stringify(bundle.snapshot, null, 2)));
    expect(bundle.manifest.artifacts.map((a) => a.name)).toEqual([
      'findings-memo.md',
      'study-snapshot.json',
      'runs.csv',
    ]);
    for (const artifact of bundle.manifest.artifacts) {
      expect(artifact.bytes).toBeGreaterThan(0);
    }
  });

  it('freezes the study snapshot with every observation row', () => {
    const bundle = buildReleaseBundle(bundleInput());
    expect(bundle.snapshot.study.id).toBe('519668a1');
    expect(bundle.snapshot.candidates).toHaveLength(2);
    expect(bundle.snapshot.observations).toEqual(observations());
  });

  it('includes a rerun recipe that names the study id and protocol', () => {
    const bundle = buildReleaseBundle(bundleInput());
    const joined = bundle.rerun.steps.map((step) => step.command).join('\n');
    expect(joined).toContain('npm run seed');
    expect(joined).toContain('"targetKind":"calibration","runsPerOrder":50');
    expect(joined).toContain('/api/studies/519668a1/resume');
    expect(joined).toContain('/api/studies/519668a1/release');
    expect(bundle.rerun.commands).toHaveLength(4);
  });

  it('is deterministic apart from the passed timestamp', () => {
    const first = buildReleaseBundle(bundleInput());
    const second = buildReleaseBundle(bundleInput());
    expect(second).toEqual(first);
    const other = buildReleaseBundle(bundleInput({ generatedAt: '2026-12-16T13:00:00.000Z' }));
    expect(other.manifest.createdAt).toBe('2026-12-16T13:00:00.000Z');
    expect(other.manifest.memoSha256).not.toBe(first.manifest.memoSha256);
  });
});
