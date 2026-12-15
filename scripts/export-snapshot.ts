import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { getDb, getStudyRecord, parseJson } from '../lib/db';
import { EVIDENCE_FIXTURES } from '../lib/evidence';

const studyId = process.argv[2] ?? 'fe5eec7e-ed27-49d0-8f47-a585a2ad9a90';
const force = process.argv.includes('--force');
const outPath = resolve(process.cwd(), 'submission', 'snapshot.json');

if (existsSync(outPath) && !force) {
  const existing = createHash('sha256').update(readFileSync(outPath)).digest('hex');
  console.error(`Frozen snapshot already exists at submission/snapshot.json (sha256 ${existing}). Re-run with --force to replace it.`);
  process.exit(1);
}

const study = getStudyRecord(studyId);
if (!study) {
  console.error(`Study ${studyId} not found.`);
  process.exit(1);
}
const db = getDb();

interface ObsRow {
  candidate_id: string;
  order_key: string;
  run_index: number;
  decision: string;
  steps_json: string;
}

interface RepObsRow extends ObsRow {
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
  http_status: number | null;
  status: string;
  error: string | null;
  created_at: string;
}

interface BatchRow {
  candidate_id: string;
  order_key: string;
  runs_requested: number;
  runs_returned: number;
  latency_ms: number | null;
  status: string;
  error: string | null;
}

const discovery = (
  db
    .prepare(
      `SELECT candidate_id, order_key, run_index, decision, steps_json
       FROM observations WHERE study_id = ?
       ORDER BY candidate_id ASC, order_key ASC, run_index ASC`,
    )
    .all(studyId) as unknown as ObsRow[]
).map((o) => ({
  candidate_id: o.candidate_id,
  order_key: o.order_key,
  run_index: o.run_index,
  decision: o.decision,
  steps: parseJson<unknown[]>(o.steps_json, []),
}));

const repObs = (
  db
    .prepare(
      `SELECT candidate_id, order_key, run_index, decision, steps_json, wave, request_index, request_id
       FROM replication_observations WHERE study_id = ?
       ORDER BY candidate_id ASC, order_key ASC, wave ASC, run_index ASC`,
    )
    .all(studyId) as unknown as RepObsRow[]
).map((o) => ({
  request_id: o.request_id,
  candidate_id: o.candidate_id,
  order_key: o.order_key,
  wave: o.wave,
  request_index: o.request_index,
  run_index: o.run_index,
  decision: o.decision,
  steps: parseJson<unknown[]>(o.steps_json, []),
}));

const repRequests = (
  db
    .prepare(
      `SELECT id, candidate_id, order_key, wave, request_index, batch_size, runs_returned, latency_ms, http_status, status, error, created_at
       FROM replication_requests WHERE study_id = ?
       ORDER BY candidate_id ASC, order_key ASC, wave ASC, request_index ASC`,
    )
    .all(studyId) as unknown as RepReqRow[]
).map((r) => ({
  id: r.id,
  candidate_id: r.candidate_id,
  order_key: r.order_key,
  wave: r.wave,
  request_index: r.request_index,
  batch_size: r.batch_size,
  runs_returned: r.runs_returned,
  latency_ms: r.latency_ms,
  http_status: r.http_status,
  status: r.status,
  error: r.error,
  created_at: r.created_at,
}));

const batches = (
  db
    .prepare(
      `SELECT candidate_id, order_key, runs_requested, runs_returned, latency_ms, status, error
       FROM batches WHERE study_id = ? ORDER BY candidate_id ASC, order_key ASC`,
    )
    .all(studyId) as unknown as BatchRow[]
).map((b) => ({
  candidate_id: b.candidate_id,
  order_key: b.order_key,
  runs_requested: b.runs_requested,
  runs_returned: b.runs_returned,
  latency_ms: b.latency_ms,
  status: b.status,
  error: b.error,
}));

const candidates = (
  db
    .prepare(`SELECT candidate_id FROM study_candidates WHERE study_id = ? ORDER BY candidate_id ASC`)
    .all(studyId) as unknown as Array<{ candidate_id: string }>
).map((c) => c.candidate_id);

const snapshot = {
  schema: 'reliability-lab-snapshot/1',
  frozen_at: new Date().toISOString(),
  study: {
    id: study.id,
    runs_per_order: study.runs_per_order,
    status: study.status,
    created_at: study.created_at,
    finished_at: study.finished_at,
  },
  candidates,
  discovery: { wave: 1, batches, observations: discovery },
  replication: { wave: repRequests.length ? Math.max(...repRequests.map((r) => r.wave)) : 0, requests: repRequests, observations: repObs },
  evidence_fixtures: EVIDENCE_FIXTURES,
  exclusions:
    'Agent URL, key, raw response bodies and free-text candidate fields are excluded from this snapshot. Only decisions, step labels, request metadata and synthetic candidate ids are stored.',
};

mkdirSync(dirname(outPath), { recursive: true });
const body = JSON.stringify(snapshot, null, 1);
writeFileSync(outPath, body);
const sha = createHash('sha256').update(body).digest('hex');
console.log(
  `Wrote submission/snapshot.json (${body.length} bytes, sha256 ${sha}): discovery ${discovery.length} runs, replication ${repObs.length} runs across ${repRequests.length} requests, ${EVIDENCE_FIXTURES.length} evidence fixtures.`,
);
