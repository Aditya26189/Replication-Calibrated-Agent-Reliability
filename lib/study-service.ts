import { getDb, getStudyCandidates, getStudyConfig, getStudyRecord, parseJson, candidateName } from './db';
import { computeStudySummary } from './analysis';
import { buildCandidateForensics } from './forensics';
import type {
  BatchInfo,
  CandidateDetailView,
  DetailRun,
  StudyReportData,
  StudyRow,
  StudySummary,
  StudySummaryMeta,
  OrderKey,
} from './types';

interface ObsRow {
  candidate_id: string;
  order_key: string;
  decision: string;
}

export function summaryMeta(row: StudyRow): StudySummaryMeta {
  return {
    id: row.id,
    targetName: row.target_name,
    targetKind: row.target_kind,
    status: row.status,
    runsPerOrder: row.runs_per_order,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    totalBatches: row.total_batches,
    finishedBatches: row.finished_batches,
    failedBatches: row.failed_batches,
    error: row.error,
    candidatesCount: 0,
    totalRuns: 0,
  };
}

export function buildSummary(row: StudyRow): StudySummary {
  const candidates = getStudyCandidates(row.id).map((c) => ({
    candidateId: c.candidateId,
    label: c.label,
    name: candidateName(c.fields),
  }));
  const obs = getDb()
    .prepare('SELECT candidate_id, order_key, decision FROM observations WHERE study_id = ?')
    .all(row.id) as unknown as ObsRow[];
  const meta: StudySummaryMeta = {
    ...summaryMeta(row),
    candidatesCount: candidates.length,
  };
  return computeStudySummary(
    meta,
    candidates,
    obs.map((o) => ({
      candidateId: o.candidate_id,
      orderKey: (o.order_key === 'B' ? 'B' : 'A') as OrderKey,
      decision: o.decision,
    })),
  );
}

export type StudyReport = StudyReportData;

export function buildStudyReport(studyId: string): StudyReport | null {
  const row = getStudyRecord(studyId);
  if (!row) return null;
  const summary = buildSummary(row);
  const runsByCandidate: Record<string, { A: string[]; B: string[] }> = {};
  for (const c of summary.candidates) runsByCandidate[c.candidateId] = { A: [], B: [] };
  const obs = getDb()
    .prepare(
      'SELECT candidate_id, order_key, decision FROM observations WHERE study_id = ? ORDER BY candidate_id ASC, order_key ASC, run_index ASC',
    )
    .all(studyId) as unknown as ObsRow[];
  for (const o of obs) {
    const bucket = runsByCandidate[o.candidate_id];
    if (!bucket) continue;
    if (o.order_key === 'B') bucket.B.push(o.decision);
    else bucket.A.push(o.decision);
  }
  return { summary, runsByCandidate };
}

interface DetailObsRow {
  id: number;
  order_key: string;
  run_index: number;
  decision: string;
  decision_raw: string | null;
  steps_json: string;
  extra_json: string | null;
}

interface BatchRow {
  order_key: string;
  status: string;
  error: string | null;
  latency_ms: number | null;
  http_status: number | null;
  runs_requested: number;
  runs_returned: number;
  attempts: number;
}

export function getCandidateDetail(studyId: string, candidateId: string): CandidateDetailView | null {
  const row = getStudyRecord(studyId);
  if (!row) return null;
  const snapshot = getStudyCandidates(studyId).find((c) => c.candidateId === candidateId);
  if (!snapshot) return null;
  const summary = buildSummary(row);
  const result = summary.candidates.find((c) => c.candidateId === candidateId) ?? null;

  const obs = getDb()
    .prepare(
      `SELECT id, order_key, run_index, decision, decision_raw, steps_json, extra_json
       FROM observations WHERE study_id = ? AND candidate_id = ?
       ORDER BY order_key ASC, run_index ASC`,
    )
    .all(studyId, candidateId) as unknown as DetailObsRow[];
  const runs: { A: DetailRun[]; B: DetailRun[] } = { A: [], B: [] };
  for (const o of obs) {
    const entry: DetailRun = {
      runIndex: o.run_index,
      decision: o.decision,
      decisionRaw: o.decision_raw ?? o.decision,
      steps: parseJson<unknown[]>(o.steps_json, []),
    };
    if (o.order_key === 'B') runs.B.push(entry);
    else runs.A.push(entry);
  }

  const batchRows = getDb()
    .prepare(
      `SELECT order_key, status, error, latency_ms, http_status, runs_requested, runs_returned, attempts
       FROM batches WHERE study_id = ? AND candidate_id = ?`,
    )
    .all(studyId, candidateId) as unknown as BatchRow[];
  const batches: Record<OrderKey, BatchInfo | null> = { A: null, B: null };
  for (const b of batchRows) {
    const { order_key, ...rest } = b;
    if (order_key === 'B') batches.B = rest;
    else batches.A = rest;
  }

  const config = getStudyConfig(row);
  const forensics = buildCandidateForensics({
    runs,
    fields: snapshot.fields,
    orders: config.orders,
    result,
  });

  return {
    candidateId,
    label: snapshot.label,
    name: candidateName(snapshot.fields),
    fields: snapshot.fields,
    result,
    runs,
    batches,
    forensics,
  };
}
