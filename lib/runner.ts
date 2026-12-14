import { getDb, getStudyConfig, getStudyCandidates, getStudyRecord, parseJson } from './db';
import { renderRequest, parseAgentResponse, ProtocolError } from './agent-protocol';
import { calibrationRaw } from './calibration';
import type { OrderKey, ParsedBatch, StudyConfigSnapshot } from './types';

const BATCH_CONCURRENCY = 3;
const FETCH_TIMEOUT_MS = 180_000;

const jobStore = globalThis as unknown as { __reliabilityJobs?: Map<string, Promise<void>> };
function jobs(): Map<string, Promise<void>> {
  jobStore.__reliabilityJobs ??= new Map();
  return jobStore.__reliabilityJobs;
}

export function isStudyJobActive(studyId: string): boolean {
  return jobs().has(studyId);
}

export function kickStudy(studyId: string, options: { retryFailed?: boolean } = {}): void {
  if (jobs().has(studyId)) return;
  const promise = runStudy(studyId, options)
    .catch((err) => {
      console.error(`[runner] study ${studyId} crashed:`, err instanceof Error ? err.message : err);
    })
    .finally(() => {
      jobs().delete(studyId);
    });
  jobs().set(studyId, promise);
}

export async function waitForStudyJob(studyId: string): Promise<void> {
  const job = jobs().get(studyId);
  if (job) await job;
}

interface BatchWorkRow {
  id: number;
  candidate_id: string;
  order_key: string;
  runs_requested: number;
}

function refreshStudyCounts(studyId: string): { finished: number; failed: number; total: number } {
  const db = getDb();
  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok,
         SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS failed,
         COUNT(*) AS total
       FROM batches WHERE study_id = ?`,
    )
    .get(studyId) as { ok: number | null; failed: number | null; total: number };
  const finished = Number(counts.ok ?? 0);
  const failed = Number(counts.failed ?? 0);
  const total = Number(counts.total ?? 0);
  db.prepare('UPDATE studies SET finished_batches = ?, failed_batches = ? WHERE id = ?').run(finished, failed, studyId);
  return { finished, failed, total };
}

async function executeBatch(
  studyId: string,
  studyKind: string,
  cfg: StudyConfigSnapshot,
  batch: BatchWorkRow,
  fields: Record<string, unknown>,
): Promise<void> {
  const db = getDb();
  const orderKey: OrderKey = batch.order_key === 'B' ? 'B' : 'A';
  const started = Date.now();
  let httpStatus: number | null = null;
  try {
    const request = renderRequest(
      {
        url: studyKind === 'calibration' ? 'https://calibration.invalid/run' : cfg.url,
        method: cfg.method,
        requestTemplate: cfg.requestTemplate,
      },
      {
        candidateId: batch.candidate_id,
        fields,
        orderKey,
        orderKeys: cfg.orders[orderKey] ?? [],
        runs: batch.runs_requested,
      },
    );

    let raw: string;
    if (studyKind === 'calibration') {
      raw = calibrationRaw(request.body ?? JSON.stringify({ runs: batch.runs_requested }));
      httpStatus = 200;
    } else {
      let response: Response;
      try {
        response = await fetch(request.url, {
          method: request.method,
          headers: {
            accept: 'application/json',
            ...(request.body !== null ? { 'content-type': 'application/json' } : {}),
          },
          body: request.body ?? undefined,
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
          cache: 'no-store',
        });
      } catch (err) {
        const e = err as Error & { cause?: { code?: string; message?: string } };
        const cause = e.cause?.code || e.cause?.message;
        throw new ProtocolError(
          e.name === 'TimeoutError'
            ? `Target did not respond within ${Math.round(FETCH_TIMEOUT_MS / 1000)}s`
            : `Could not reach target${cause ? ` (${cause})` : ''}: ${e.message}`,
        );
      }
      httpStatus = response.status;
      const text = await response.text();
      if (!response.ok) {
        throw new ProtocolError(`Target returned HTTP ${response.status}: ${text.slice(0, 300).replace(/\s+/g, ' ')}`);
      }
      raw = text;
    }

    let parsed: ParsedBatch;
    try {
      parsed = parseAgentResponse(raw, cfg.responseConfig);
    } catch (err) {
      if (err instanceof ProtocolError) throw err;
      throw new ProtocolError((err as Error).message);
    }
    if (parsed.runs.length !== batch.runs_requested) {
      throw new ProtocolError(
        `Requested ${batch.runs_requested} runs but the target returned ${parsed.runs.length}. The study needs exactly runs=${batch.runs_requested} per call.`,
      );
    }
    const latency = Date.now() - started;

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM observations WHERE batch_id = ?').run(batch.id);
      const insert = db.prepare(
        `INSERT INTO observations (study_id, batch_id, candidate_id, order_key, run_index, decision, decision_raw, steps_json, extra_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      parsed.runs.forEach((run, index) => {
        insert.run(
          studyId,
          batch.id,
          batch.candidate_id,
          orderKey,
          index,
          run.decision,
          run.decisionRaw,
          JSON.stringify(run.steps ?? []),
          JSON.stringify(run.extra ?? {}),
        );
      });
      db.prepare(
        `UPDATE batches SET status = 'ok', runs_returned = ?, http_status = ?, latency_ms = ?, error = NULL,
           raw_response = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?`,
      ).run(parsed.runs.length, httpStatus, latency, raw, new Date().toISOString(), batch.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const latency = Date.now() - started;
    db.prepare(
      `UPDATE batches SET status = 'error', runs_returned = 0, http_status = ?, latency_ms = ?, error = ?,
         attempts = attempts + 1, updated_at = ? WHERE id = ?`,
    ).run(httpStatus, latency, message.slice(0, 1000), new Date().toISOString(), batch.id);
  }
}

export async function runStudy(studyId: string, options: { retryFailed?: boolean } = {}): Promise<void> {
  const db = getDb();
  const study = getStudyRecord(studyId);
  if (!study) throw new Error(`Study ${studyId} not found`);
  if (study.status === 'complete' && !options.retryFailed) return;

  if (options.retryFailed) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `DELETE FROM observations WHERE batch_id IN (SELECT id FROM batches WHERE study_id = ? AND status = 'error')`,
      ).run(studyId);
      db.prepare(
        `UPDATE batches SET status = 'pending', error = NULL, runs_returned = 0, updated_at = ? WHERE study_id = ? AND status = 'error'`,
      ).run(new Date().toISOString(), studyId);
      db.prepare(`UPDATE studies SET status = 'running', error = NULL, finished_at = NULL WHERE id = ?`).run(studyId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } else if (study.status !== 'running') {
    db.prepare(`UPDATE studies SET status = 'running', error = NULL, finished_at = NULL WHERE id = ?`).run(studyId);
  }

  try {
    const cfg = getStudyConfig(study);
    const fieldsByCandidate = new Map<string, Record<string, unknown>>();
    for (const c of getStudyCandidates(studyId)) fieldsByCandidate.set(c.candidateId, c.fields);

    const pending = db
      .prepare(`SELECT id, candidate_id, order_key, runs_requested FROM batches WHERE study_id = ? AND status = 'pending' ORDER BY id ASC`)
      .all(studyId) as unknown as BatchWorkRow[];

    let cursor = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        const index = cursor++;
        if (index >= pending.length) return;
        const batch = pending[index];
        const fields = fieldsByCandidate.get(batch.candidate_id);
        if (!fields) {
          db.prepare(
            `UPDATE batches SET status = 'error', error = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?`,
          ).run('Candidate snapshot missing for this batch', new Date().toISOString(), batch.id);
        } else {
          await executeBatch(studyId, study.target_kind, cfg, batch, fields);
        }
        refreshStudyCounts(studyId);
      }
    };
    const workers = Math.max(1, Math.min(BATCH_CONCURRENCY, pending.length));
    await Promise.all(Array.from({ length: workers }, () => worker()));

    const counts = refreshStudyCounts(studyId);
    const status = counts.failed === 0 ? 'complete' : counts.finished > 0 ? 'partial' : 'failed';
    const error =
      counts.failed > 0
        ? `${counts.failed} of ${counts.total} calls failed. Open a candidate to see the error, fix the target or template, then retry failed calls.`
        : null;
    db.prepare('UPDATE studies SET status = ?, error = ?, finished_at = ? WHERE id = ?').run(
      status,
      error,
      new Date().toISOString(),
      studyId,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    db.prepare(`UPDATE studies SET status = 'failed', error = ?, finished_at = ? WHERE id = ?`).run(
      message.slice(0, 1000),
      new Date().toISOString(),
      studyId,
    );
    throw err;
  }
}

export async function runStudyToCompletion(studyId: string): Promise<void> {
  await runStudy(studyId);
}

export function countStudyBatches(studyId: string): { pending: number; ok: number; error: number; total: number } {
  const row = getDb()
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok,
         SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS error,
         COUNT(*) AS total
       FROM batches WHERE study_id = ?`,
    )
    .get(studyId) as { pending: number | null; ok: number | null; error: number | null; total: number };
  return {
    pending: Number(row.pending ?? 0),
    ok: Number(row.ok ?? 0),
    error: Number(row.error ?? 0),
    total: Number(row.total ?? 0),
  };
}

export function parseExtra(text: string | null): Record<string, unknown> {
  return parseJson<Record<string, unknown>>(text, {});
}
