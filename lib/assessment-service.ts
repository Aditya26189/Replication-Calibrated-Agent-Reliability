import {
  buildAssessment,
  type AssessmentBundle,
  type RequestRecord,
  type SampleRow,
} from './assessment';
import { getDb, getStudyRecord, parseJson } from './db';
import {
  checkEvidenceGate,
  checkTraceStructure,
  EVIDENCE_FIXTURES,
  EVIDENCE_GATE_SCOPE,
} from './evidence';
import { evaluatePolicies, type PolicyComparison } from './policy';
import { buildReviewRecommendations, type ReviewRecommendations } from './review';
import type { DetailRun, OrderKey } from './types';

interface ObsRow {
  candidate_id: string;
  order_key: string;
  run_index: number;
  decision: string;
  steps_json: string;
}

interface RepRow extends ObsRow {
  wave: number;
  request_index: number;
  request_id: string;
}

interface RepReqRow {
  id: string;
  candidate_id: string;
  order_key: string;
  wave: number;
  request_index: number;
  batch_size: number;
  runs_returned: number;
  latency_ms: number | null;
  status: string;
}

interface BatchRow {
  candidate_id: string;
  order_key: string;
  runs_requested: number;
  runs_returned: number;
  latency_ms: number | null;
  status: string;
}

export interface ReplicationSummary {
  available: boolean;
  requests: number;
  okRequests: number;
  failedRequests: number;
  runs: number;
  errorRate: number;
  avgLatencyMs: number | null;
  maxLatencyMs: number | null;
  wave: number;
  cellsWithTwoRequests: number;
  note: string;
}

export interface StructuralAudit {
  checked: number;
  passed: number;
  failed: number;
  decideMismatch: number;
  issueCounts: Record<string, number>;
  scopeNote: string;
}

export interface EvidenceFixtureResult {
  name: string;
  description: string;
  expectedOk: boolean;
  actualOk: boolean;
  structuralOk: boolean;
  claimsFound: number;
  matched: boolean;
}

export interface AssessmentResponse extends AssessmentBundle {
  studyId: string;
  runsPerOrder: number;
  replication: ReplicationSummary;
  policies: PolicyComparison | null;
  structuralAudit: StructuralAudit;
  evidenceFixtures: EvidenceFixtureResult[];
  evidenceGateScope: string;
  review: ReviewRecommendations;
}

export function runEvidenceFixtures(): EvidenceFixtureResult[] {
  return EVIDENCE_FIXTURES.map((fixture) => {
    const result = checkEvidenceGate('A', 1, fixture.decision, fixture.steps, fixture.fields);
    return {
      name: fixture.name,
      description: fixture.description,
      expectedOk: fixture.expectedOk,
      actualOk: result.ok,
      structuralOk: result.structural.ok,
      claimsFound: result.claims.length,
      matched: result.ok === fixture.expectedOk,
    };
  });
}

function parseSteps(json: string): string[] {
  const raw = parseJson<unknown[]>(json, []);
  return raw.map((item) => (typeof item === 'string' ? item : JSON.stringify(item)));
}

function normalizeOrder(orderKey: string): OrderKey {
  return orderKey === 'B' ? 'B' : 'A';
}

function groupByCandidate(rows: SampleRow[]): Record<string, { A: SampleRow[]; B: SampleRow[] }> {
  const grouped: Record<string, { A: SampleRow[]; B: SampleRow[] }> = {};
  for (const row of rows) {
    const entry = (grouped[row.candidateId] ??= { A: [], B: [] });
    entry[row.orderKey].push(row);
  }
  for (const entry of Object.values(grouped)) {
    entry.A.sort((a, b) => a.wave - b.wave || a.runIndex - b.runIndex);
    entry.B.sort((a, b) => a.wave - b.wave || a.runIndex - b.runIndex);
  }
  return grouped;
}

export function loadHeldOutReference(
  studyId: string,
): Record<string, { A: DetailRun[]; B: DetailRun[] }> | undefined {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT candidate_id, order_key, run_index, decision, decision_raw, steps_json
       FROM replication_observations WHERE study_id = ?
       ORDER BY candidate_id ASC, order_key ASC, run_index ASC`,
    )
    .all(studyId) as unknown as Array<ObsRow & { decision_raw: string | null }>;
  if (rows.length === 0) return undefined;
  const grouped: Record<string, { A: DetailRun[]; B: DetailRun[] }> = {};
  for (const row of rows) {
    const entry = (grouped[row.candidate_id] ??= { A: [], B: [] });
    const run: DetailRun = {
      runIndex: row.run_index,
      decision: row.decision,
      decisionRaw: row.decision_raw ?? row.decision,
      steps: parseJson<unknown[]>(row.steps_json, []),
    };
    entry[normalizeOrder(row.order_key)].push(run);
  }
  return grouped;
}

export function loadAssessment(studyId: string): AssessmentResponse | null {
  const study = getStudyRecord(studyId);
  if (!study) return null;
  const db = getDb();

  const discoveryRows: SampleRow[] = (
    db
      .prepare(
        `SELECT candidate_id, order_key, run_index, decision, steps_json
         FROM observations WHERE study_id = ?
         ORDER BY candidate_id ASC, order_key ASC, run_index ASC`,
      )
      .all(studyId) as unknown as ObsRow[]
  ).map((o) => ({
    candidateId: o.candidate_id,
    orderKey: normalizeOrder(o.order_key),
    runIndex: o.run_index,
    wave: 1,
    requestIndex: 1,
    decision: o.decision,
    steps: parseSteps(o.steps_json),
  }));

  const repRows = db
    .prepare(
      `SELECT candidate_id, order_key, run_index, decision, steps_json, wave, request_index, request_id
       FROM replication_observations WHERE study_id = ?
       ORDER BY candidate_id ASC, order_key ASC, wave ASC, run_index ASC`,
    )
    .all(studyId) as unknown as RepRow[];
  const replicationRows: SampleRow[] = repRows.map((o) => ({
    candidateId: o.candidate_id,
    orderKey: normalizeOrder(o.order_key),
    runIndex: o.run_index,
    wave: o.wave,
    requestIndex: o.request_index,
    decision: o.decision,
    steps: parseSteps(o.steps_json),
  }));

  const batches = db
    .prepare(
      `SELECT candidate_id, order_key, runs_requested, runs_returned, latency_ms, status
       FROM batches WHERE study_id = ? ORDER BY candidate_id ASC, order_key ASC`,
    )
    .all(studyId) as unknown as BatchRow[];
  const requests: RequestRecord[] = [];
  const seenWave1 = new Map<string, number>();
  const discoveryByCell = new Map<string, string[]>();
  for (const row of discoveryRows) {
    const key = `${row.candidateId}|${row.orderKey}`;
    const list = discoveryByCell.get(key) ?? [];
    list.push(row.decision);
    discoveryByCell.set(key, list);
  }
  for (const batch of batches) {
    if (batch.status !== 'ok') continue;
    const orderKey = normalizeOrder(batch.order_key);
    const key = `${batch.candidate_id}|${orderKey}`;
    const index = (seenWave1.get(key) ?? 0) + 1;
    seenWave1.set(key, index);
    requests.push({
      candidateId: batch.candidate_id,
      orderKey,
      wave: 1,
      requestIndex: index,
      batchSize: batch.runs_requested,
      decisions: discoveryByCell.get(key) ?? [],
    });
  }

  const repRequests = db
    .prepare(
      `SELECT id, candidate_id, order_key, wave, request_index, batch_size, runs_returned, latency_ms, status
       FROM replication_requests WHERE study_id = ? ORDER BY candidate_id ASC, order_key ASC, wave ASC, request_index ASC`,
    )
    .all(studyId) as unknown as RepReqRow[];
  const repDecisionsByRequest = new Map<string, string[]>();
  for (const row of repRows) {
    const list = repDecisionsByRequest.get(row.request_id) ?? [];
    list.push(row.decision);
    repDecisionsByRequest.set(row.request_id, list);
  }
  for (const req of repRequests) {
    if (req.status !== 'ok') continue;
    requests.push({
      candidateId: req.candidate_id,
      orderKey: normalizeOrder(req.order_key),
      wave: req.wave,
      requestIndex: req.request_index,
      batchSize: req.batch_size,
      decisions: repDecisionsByRequest.get(req.id) ?? [],
    });
  }

  const bundle = buildAssessment(studyId, discoveryRows, replicationRows, requests);

  const latencies = [
    ...batches.filter((b) => b.status === 'ok' && b.latency_ms !== null).map((b) => b.latency_ms as number),
    ...repRequests.filter((r) => r.status === 'ok' && r.latency_ms !== null).map((r) => r.latency_ms as number),
  ];
  const okRequests = batches.filter((b) => b.status === 'ok').length + repRequests.filter((r) => r.status === 'ok').length;
  const totalRequests = batches.length + repRequests.length;
  const cells = new Set(requests.map((r) => `${r.candidateId}|${r.orderKey}`));
  const cellsWithTwo = [...cells].filter((key) => requests.filter((r) => `${r.candidateId}|${r.orderKey}` === key).length >= 2).length;
  const replication: ReplicationSummary = {
    available: replicationRows.length > 0,
    requests: totalRequests,
    okRequests,
    failedRequests: totalRequests - okRequests,
    runs: discoveryRows.length + replicationRows.length,
    errorRate: totalRequests ? (totalRequests - okRequests) / totalRequests : 0,
    avgLatencyMs: latencies.length ? latencies.reduce((s, v) => s + v, 0) / latencies.length : null,
    maxLatencyMs: latencies.length ? Math.max(...latencies) : null,
    wave: repRequests.length ? Math.max(...repRequests.map((r) => r.wave)) : 0,
    cellsWithTwoRequests: cellsWithTwo,
    note:
      'Discovery wave (wave 1) holds one request of 50 runs per candidate-order; replication wave (wave 2) holds one independent request of 50 runs per candidate-order collected in randomized cell and order sequence.',
  };

  const allRows = [...discoveryRows, ...replicationRows];
  const issueCounts: Record<string, number> = {};
  let passed = 0;
  for (const row of allRows) {
    const check = checkTraceStructure(row.decision, row.steps);
    if (check.ok) passed += 1;
    for (const issue of check.issues) issueCounts[issue.code] = (issueCounts[issue.code] ?? 0) + 1;
  }
  const structuralAudit: StructuralAudit = {
    checked: allRows.length,
    passed,
    failed: allRows.length - passed,
    decideMismatch: issueCounts.decide_mismatch ?? 0,
    issueCounts,
    scopeNote:
      'Structural trace check only: verifies step labels parse, required steps exist and decide(arg) matches the returned decision. Live traces carry no evidence text, so factual grounding is not checked.',
  };

  const policies =
    replicationRows.length > 0
      ? evaluatePolicies(groupByCandidate(discoveryRows), groupByCandidate(replicationRows))
      : null;

  return {
    studyId,
    runsPerOrder: study.runs_per_order,
    ...bundle,
    replication,
    policies,
    structuralAudit,
    evidenceFixtures: runEvidenceFixtures(),
    evidenceGateScope: EVIDENCE_GATE_SCOPE,
    review: buildReviewRecommendations(discoveryRows, replicationRows, bundle.intervals),
  };
}
