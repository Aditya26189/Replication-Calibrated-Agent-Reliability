export type TargetKind = 'live' | 'calibration';

export type OrderKey = 'A' | 'B';

export interface FieldOrders {
  A: string[];
  B: string[];
}

export interface ResponseConfig {
  runsPath?: string;
  decisionPath?: string;
  stepsPath?: string;
}

export interface TargetConfig {
  kind: TargetKind;
  name: string;
  url: string;
  method: 'GET' | 'POST';
  requestTemplate: string;
  responseConfig: ResponseConfig;
  orders: FieldOrders;
}

export interface TargetRecord extends TargetConfig {
  id: number;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateRecord {
  id: string;
  fields: Record<string, unknown>;
  source: 'calibration' | 'imported' | 'manual';
  sortOrder: number;
}

export interface ParsedRun {
  decision: string;
  decisionRaw: string;
  steps: unknown[];
  extra: Record<string, unknown>;
}

export interface ParsedBatch {
  runs: ParsedRun[];
}

export type StudyStatus = 'running' | 'complete' | 'partial' | 'failed';

export interface StudyRow {
  id: string;
  target_id: number | null;
  target_name: string;
  target_kind: TargetKind;
  runs_per_order: number;
  status: StudyStatus;
  total_batches: number;
  finished_batches: number;
  failed_batches: number;
  error: string | null;
  config_json: string;
  created_at: string;
  finished_at: string | null;
}

export interface StudyConfigSnapshot {
  url: string;
  method: 'GET' | 'POST';
  requestTemplate: string;
  responseConfig: ResponseConfig;
  orders: FieldOrders;
}

export interface StudySummaryMeta {
  id: string;
  targetName: string;
  targetKind: TargetKind;
  status: StudyStatus;
  runsPerOrder: number;
  createdAt: string;
  finishedAt: string | null;
  totalBatches: number;
  finishedBatches: number;
  failedBatches: number;
  error: string | null;
  candidatesCount: number;
  totalRuns: number;
}

export interface OrderStats {
  orderKey: OrderKey;
  n: number;
  counts: Record<string, number>;
  modalDecision: string | null;
  modalShare: number;
  entropyBits: number;
  distinct: number;
  unanimous: boolean;
}

export interface CandidateResult {
  candidateId: string;
  label: string;
  name: string | null;
  orderA: OrderStats;
  orderB: OrderStats;
  combined: OrderStats;
  orderModalStable: boolean;
  tvDistance: number | null;
  orderSensitive: boolean;
}

export interface StudySummary extends StudySummaryMeta {
  meanModalShare: number;
  ciLow: number;
  ciHigh: number;
  meanInstability: number;
  zeroInstabilityCells: number;
  meanOrderEffect: number | null;
  unanimousCellRate: number;
  unanimousCells: number;
  totalCells: number;
  candidateUnanimousCount: number;
  candidateUnanimousRate: number;
  orderSensitiveCount: number;
  orderSensitiveRate: number;
  orderDistributionDiffCount: number;
  meanTvDistance: number | null;
  decisionMix: Record<string, number>;
  totalRuns: number;
  candidates: CandidateResult[];
  leastConsistent: CandidateResult[];
  orderFlips: CandidateResult[];
  decisions: string[];
}

export interface StudyReportData {
  summary: StudySummary;
  runsByCandidate: Record<string, { A: string[]; B: string[] }>;
}

export interface DetailRun {
  runIndex: number;
  decision: string;
  decisionRaw: string;
  steps: unknown[];
}

export interface BatchInfo {
  status: string;
  error: string | null;
  latency_ms: number | null;
  http_status: number | null;
  runs_requested: number;
  runs_returned: number;
  attempts: number;
}

export type StepDiffKind = 'same' | 'changed' | 'missing' | 'extra';

export interface StepDiffOp {
  kind: StepDiffKind;
  leftIndex: number | null;
  rightIndex: number | null;
  leftAction: string | null;
  rightAction: string | null;
  leftDetail: string | null;
  rightDetail: string | null;
}

export interface StepSequenceDiff {
  ops: StepDiffOp[];
  leftPath: string[];
  rightPath: string[];
  identicalPath: boolean;
  identicalDetails: boolean;
  firstDivergenceIndex: number | null;
  firstPathDivergenceIndex: number | null;
}

export interface PathSignature {
  path: string[];
  count: number;
  decisions: Record<string, number>;
}

export interface UnstableRunDiff {
  runIndex: number;
  decision: string;
  decisionDivergent: boolean;
  pathDivergent: boolean;
  diff: StepSequenceDiff;
}

export interface OrderForensics {
  orderKey: OrderKey;
  runCount: number;
  modalDecision: string | null;
  distinctDecisions: number;
  baselineRunIndex: number | null;
  baselineDecision: string | null;
  unstableRunCount: number;
  decisionDivergentCount: number;
  pathDivergentCount: number;
  unstableRuns: UnstableRunDiff[];
  omittedUnstableCount: number;
  signatures: PathSignature[];
}

export interface UnsupportedClaim {
  orderKey: OrderKey;
  runIndex: number;
  stepIndex: number;
  action: string;
  claim: string;
  field: string;
  expected: string;
  reason: string;
}

export interface ReproducerCall {
  orderKey: OrderKey;
  runs: number;
  body: Record<string, unknown>;
}

export interface ReproducerContrast {
  orderKey: OrderKey;
  runIndex: number;
  decision: string;
  path: string[];
}

export interface MinimalReproducer {
  kind: 'within_order' | 'order_flip' | 'both';
  orders: OrderKey[];
  runsPerCall: number;
  calls: ReproducerCall[];
  contrast: ReproducerContrast[];
  notes: string[];
}

export interface OrderDiffPair {
  A: { runIndex: number; decision: string };
  B: { runIndex: number; decision: string };
}

export interface CandidateForensics {
  orderA: OrderForensics;
  orderB: OrderForensics;
  orderDiff: StepSequenceDiff | null;
  orderDiffPair: OrderDiffPair | null;
  orderPathDivergent: boolean;
  claims: UnsupportedClaim[];
  claimsTotal: number;
  claimsCheckedRuns: number;
  claimsCheckedSteps: number;
  reproducer: MinimalReproducer | null;
}

export interface CandidateDetailView {
  candidateId: string;
  label: string;
  name: string | null;
  fields: Record<string, unknown>;
  result: CandidateResult | null;
  runs: { A: DetailRun[]; B: DetailRun[] };
  batches: Record<OrderKey, BatchInfo | null>;
  forensics: CandidateForensics;
}

export type GuardrailReason = 'insufficient_runs' | 'unanimity' | 'order_disagreement' | 'evidence';

export interface GuardrailConfig {
  sampleSize: number;
  minAgree: number;
  evidenceGate: boolean;
}

export interface GuardrailCandidateInput {
  candidateId: string;
  label: string;
  name: string | null;
  fields: Record<string, unknown>;
}

export interface GuardrailEvidence {
  fieldsPresent: boolean;
  stepsPresent: boolean;
  structuralOk: boolean;
  claimsSupported: boolean;
  claimsFound: number;
}

export interface GuardrailCandidateOutcome {
  candidateId: string;
  label: string;
  name: string | null;
  consensusDecision: string | null;
  consensusShare: number;
  sampleA: OrderStats;
  sampleB: OrderStats;
  outcome: 'auto' | 'review';
  decision: string | null;
  matchesConsensus: boolean | null;
  reasons: GuardrailReason[];
  evidence: GuardrailEvidence | null;
}

export interface GuardrailBeforeMetrics {
  totalCandidates: number;
  candidatesWithRuns: number;
  totalRuns: number;
  consensusAgreement: number;
  orderAgreementRate: number;
  orderAgreeingCount: number;
  orderComparisonCount: number;
  unanimousCandidateRate: number;
  unanimousCandidateCount: number;
}

export interface GuardrailMetrics {
  totalCandidates: number;
  autoDecided: number;
  reviewCount: number;
  coverage: number;
  reviewShare: number;
  autoCorrect: number;
  autoAccuracy: number | null;
  consistentShare: number;
  reviewReasons: Record<GuardrailReason, number>;
}

export interface GuardrailConfigResult {
  config: GuardrailConfig;
  metrics: GuardrailMetrics;
  candidates: GuardrailCandidateOutcome[];
}

export interface GuardrailGridRow {
  config: GuardrailConfig;
  metrics: GuardrailMetrics;
}

export interface GuardrailEvaluation {
  referenceSource: 'held_out' | 'same_sample';
  before: GuardrailBeforeMetrics;
  selected: GuardrailConfigResult;
  grid: GuardrailGridRow[];
}

export interface GuardrailApiResponse extends GuardrailEvaluation {
  studyId: string;
  runsPerOrder: number;
}
