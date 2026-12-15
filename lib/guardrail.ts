import { computeOrderStats } from './analysis';
import { findUnsupportedClaims } from './forensics';
import { checkTraceStructure } from './evidence';
import type {
  DetailRun,
  GuardrailBeforeMetrics,
  GuardrailCandidateInput,
  GuardrailCandidateOutcome,
  GuardrailConfig,
  GuardrailConfigResult,
  GuardrailEvaluation,
  GuardrailEvidence,
  GuardrailGridRow,
  GuardrailMetrics,
  GuardrailReason,
  OrderKey,
  OrderStats,
} from './types';

export const GUARDRAIL_REASONS: GuardrailReason[] = ['insufficient_runs', 'unanimity', 'order_disagreement', 'evidence'];

interface RunEvidence {
  stepsPresent: boolean;
  structuralOk: boolean;
  claimsSupported: boolean;
  claimsFound: number;
}

interface CandidatePrep {
  input: GuardrailCandidateInput;
  fieldsPresent: boolean;
  runsA: DetailRun[];
  runsB: DetailRun[];
  totalRuns: number;
  consensusDecision: string | null;
  consensusShare: number;
  pooledDistinct: number;
  modalA: string | null;
  modalB: string | null;
  evidenceA: RunEvidence[];
  evidenceB: RunEvidence[];
}

export interface GuardrailInput {
  candidates: GuardrailCandidateInput[];
  runsByCandidate: Record<string, { A: DetailRun[]; B: DetailRun[] }>;
  referenceRunsByCandidate?: Record<string, { A: DetailRun[]; B: DetailRun[] }>;
  runsPerOrder: number;
}

export function guardrailPresets(runsPerOrder: number): GuardrailConfig[] {
  if (!Number.isFinite(runsPerOrder) || runsPerOrder < 1) return [];
  const maxRuns = Math.floor(runsPerOrder);
  const pairs: Array<[number, number]> = [
    [1, 1],
    [2, 2],
    [3, 2],
    [3, 3],
    [5, 4],
    [5, 5],
    [10, 8],
    [10, 10],
    [maxRuns, maxRuns],
  ];
  const seen = new Set<string>();
  const presets: GuardrailConfig[] = [];
  for (const [sampleSize, minAgree] of pairs) {
    if (sampleSize > maxRuns || minAgree > sampleSize || sampleSize < 1 || minAgree < 1) continue;
    const key = `${sampleSize}:${minAgree}`;
    if (seen.has(key)) continue;
    seen.add(key);
    presets.push({ sampleSize, minAgree, evidenceGate: true });
  }
  presets.sort((a, b) => a.sampleSize - b.sampleSize || a.minAgree - b.minAgree);
  return presets;
}

export function normalizeGuardrailConfig(config: GuardrailConfig, runsPerOrder: number): GuardrailConfig {
  const maxRuns = Math.max(1, Math.floor(Number.isFinite(runsPerOrder) ? runsPerOrder : 1));
  const rawN = Math.floor(Number(config.sampleSize));
  const sampleSize = Number.isFinite(rawN) ? Math.max(1, Math.min(rawN, maxRuns)) : Math.min(3, maxRuns);
  const rawK = Math.floor(Number(config.minAgree));
  const minAgree = Number.isFinite(rawK) ? Math.max(1, Math.min(rawK, sampleSize)) : sampleSize;
  return { sampleSize, minAgree, evidenceGate: Boolean(config.evidenceGate) };
}

function sortRuns(runs: DetailRun[] | undefined): DetailRun[] {
  if (!Array.isArray(runs)) return [];
  return [...runs].sort((a, b) => a.runIndex - b.runIndex);
}

function withOrder(stats: OrderStats, orderKey: OrderKey): OrderStats {
  return { ...stats, orderKey };
}

function maxCount(stats: OrderStats): number {
  let max = 0;
  for (const value of Object.values(stats.counts)) {
    if (value > max) max = value;
  }
  return max;
}

function checkRunEvidence(orderKey: OrderKey, run: DetailRun, fields: Record<string, unknown>): RunEvidence {
  const steps = Array.isArray(run.steps) ? run.steps : [];
  const stepsPresent = steps.length > 0;
  const structuralOk = stepsPresent && checkTraceStructure(run.decision, steps).ok;
  const claimsFound = stepsPresent ? findUnsupportedClaims(orderKey, run.runIndex, steps, fields).length : 0;
  return { stepsPresent, structuralOk, claimsSupported: claimsFound === 0, claimsFound };
}

function prepareCandidate(
  input: GuardrailCandidateInput,
  runs: { A: DetailRun[]; B: DetailRun[] } | undefined,
  referenceRuns: { A: DetailRun[]; B: DetailRun[] } | undefined,
  gateEnabled: boolean,
): CandidatePrep {
  const runsA = sortRuns(runs?.A);
  const runsB = sortRuns(runs?.B);
  const reference = referenceRuns ?? runs;
  const refA = sortRuns(reference?.A);
  const refB = sortRuns(reference?.B);
  const pooled = computeOrderStats([...refA, ...refB].map((run) => run.decision));
  const statsA = computeOrderStats(runsA.map((run) => run.decision));
  const statsB = computeOrderStats(runsB.map((run) => run.decision));
  const evidenceA = gateEnabled ? runsA.map((run) => checkRunEvidence('A', run, input.fields)) : [];
  const evidenceB = gateEnabled ? runsB.map((run) => checkRunEvidence('B', run, input.fields)) : [];
  return {
    input,
    fieldsPresent: Object.keys(input.fields).length > 0,
    runsA,
    runsB,
    totalRuns: runsA.length + runsB.length,
    consensusDecision: pooled.modalDecision,
    consensusShare: pooled.modalShare,
    pooledDistinct: pooled.distinct,
    modalA: statsA.modalDecision,
    modalB: statsB.modalDecision,
    evidenceA,
    evidenceB,
  };
}

function aggregateEvidence(prep: CandidatePrep, countA: number, countB: number, gateEnabled: boolean): GuardrailEvidence | null {
  if (!gateEnabled) return null;
  let stepsPresent = true;
  let structuralOk = true;
  let claimsFound = 0;
  for (let i = 0; i < countA; i += 1) {
    const ev = prep.evidenceA[i];
    if (!ev) continue;
    if (!ev.stepsPresent) stepsPresent = false;
    if (!ev.structuralOk) structuralOk = false;
    claimsFound += ev.claimsFound;
  }
  for (let i = 0; i < countB; i += 1) {
    const ev = prep.evidenceB[i];
    if (!ev) continue;
    if (!ev.stepsPresent) stepsPresent = false;
    if (!ev.structuralOk) structuralOk = false;
    claimsFound += ev.claimsFound;
  }
  return {
    fieldsPresent: prep.fieldsPresent,
    stepsPresent,
    structuralOk,
    claimsSupported: claimsFound === 0,
    claimsFound,
  };
}

function decideCandidate(prep: CandidatePrep, config: GuardrailConfig): GuardrailCandidateOutcome {
  const n = config.sampleSize;
  const k = config.minAgree;
  const prefixA = prep.runsA.slice(0, n);
  const prefixB = prep.runsB.slice(0, n);
  const sampleA = withOrder(computeOrderStats(prefixA.map((run) => run.decision)), 'A');
  const sampleB = withOrder(computeOrderStats(prefixB.map((run) => run.decision)), 'B');
  const evidence = aggregateEvidence(prep, prefixA.length, prefixB.length, config.evidenceGate);
  const base = {
    candidateId: prep.input.candidateId,
    label: prep.input.label,
    name: prep.input.name,
    consensusDecision: prep.consensusDecision,
    consensusShare: prep.consensusShare,
    sampleA,
    sampleB,
    evidence,
  };

  if (prep.runsA.length < n || prep.runsB.length < n) {
    return {
      ...base,
      outcome: 'review',
      decision: null,
      matchesConsensus: null,
      reasons: ['insufficient_runs'],
    };
  }

  const reasons: GuardrailReason[] = [];
  if (maxCount(sampleA) < k || maxCount(sampleB) < k) reasons.push('unanimity');
  if (sampleA.modalDecision === null || sampleA.modalDecision !== sampleB.modalDecision) {
    reasons.push('order_disagreement');
  }
  if (
    config.evidenceGate &&
    evidence &&
    !(evidence.fieldsPresent && evidence.stepsPresent && evidence.structuralOk && evidence.claimsSupported)
  ) {
    reasons.push('evidence');
  }

  if (reasons.length > 0) {
    return {
      ...base,
      outcome: 'review',
      decision: null,
      matchesConsensus: null,
      reasons,
    };
  }
  const decision = sampleA.modalDecision;
  return {
    ...base,
    outcome: 'auto',
    decision,
    matchesConsensus: decision === prep.consensusDecision,
    reasons: [],
  };
}

function summarizeMetrics(outcomes: GuardrailCandidateOutcome[]): GuardrailMetrics {
  const total = outcomes.length;
  const auto = outcomes.filter((o) => o.outcome === 'auto');
  const review = outcomes.filter((o) => o.outcome === 'review');
  const autoCorrect = auto.filter((o) => o.matchesConsensus === true).length;
  const reviewReasons: Record<GuardrailReason, number> = {
    insufficient_runs: 0,
    unanimity: 0,
    order_disagreement: 0,
    evidence: 0,
  };
  for (const outcome of review) {
    for (const reason of outcome.reasons) reviewReasons[reason] += 1;
  }
  return {
    totalCandidates: total,
    autoDecided: auto.length,
    reviewCount: review.length,
    coverage: total ? auto.length / total : 0,
    reviewShare: total ? review.length / total : 0,
    autoCorrect,
    autoAccuracy: auto.length ? autoCorrect / auto.length : null,
    consistentShare: total ? autoCorrect / total : 0,
    reviewReasons,
  };
}

function summarizeBefore(preps: CandidatePrep[]): GuardrailBeforeMetrics {
  const withRuns = preps.filter((p) => p.totalRuns > 0);
  const totalRuns = preps.reduce((sum, p) => sum + p.totalRuns, 0);
  const consensusAgreement = withRuns.length
    ? withRuns.reduce((sum, p) => sum + p.consensusShare, 0) / withRuns.length
    : 0;
  const compared = preps.filter((p) => p.runsA.length > 0 && p.runsB.length > 0);
  const orderAgreeingCount = compared.filter((p) => p.modalA !== null && p.modalA === p.modalB).length;
  const unanimousCandidateCount = withRuns.filter((p) => p.pooledDistinct === 1).length;
  return {
    totalCandidates: preps.length,
    candidatesWithRuns: withRuns.length,
    totalRuns,
    consensusAgreement,
    orderAgreementRate: compared.length ? orderAgreeingCount / compared.length : 0,
    orderAgreeingCount,
    orderComparisonCount: compared.length,
    unanimousCandidateRate: withRuns.length ? unanimousCandidateCount / withRuns.length : 0,
    unanimousCandidateCount,
  };
}

export function evaluateGuardrail(input: GuardrailInput, requestedConfig: GuardrailConfig): GuardrailEvaluation {
  const normalized = normalizeGuardrailConfig(requestedConfig, input.runsPerOrder);
  const presets = guardrailPresets(input.runsPerOrder).map((preset) => ({
    ...preset,
    evidenceGate: normalized.evidenceGate,
  }));
  if (!presets.some((p) => p.sampleSize === normalized.sampleSize && p.minAgree === normalized.minAgree)) {
    presets.push({ ...normalized });
  }
  presets.sort((a, b) => a.sampleSize - b.sampleSize || a.minAgree - b.minAgree);

  const gateEnabled = normalized.evidenceGate;
  const referenceSource: 'held_out' | 'same_sample' = input.referenceRunsByCandidate ? 'held_out' : 'same_sample';
  const preps = input.candidates.map((candidate) =>
    prepareCandidate(
      candidate,
      input.runsByCandidate[candidate.candidateId],
      input.referenceRunsByCandidate?.[candidate.candidateId],
      gateEnabled,
    ),
  );

  const selectedOutcomes = preps.map((prep) => decideCandidate(prep, normalized));
  const selected: GuardrailConfigResult = {
    config: normalized,
    metrics: summarizeMetrics(selectedOutcomes),
    candidates: selectedOutcomes,
  };

  const grid: GuardrailGridRow[] = presets.map((config) => {
    const outcomes = preps.map((prep) => decideCandidate(prep, config));
    return { config, metrics: summarizeMetrics(outcomes) };
  });

  return {
    referenceSource,
    before: summarizeBefore(preps),
    selected,
    grid,
  };
}
