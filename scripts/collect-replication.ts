import { randomUUID } from 'node:crypto';
import { getDb } from '../lib/db';

interface StudyCandidate {
  candidate_id: string;
}

interface TargetRow {
  url: string;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function renderUrl(template: string, candidateId: string, orderKey: 'A' | 'B', runs: number): string {
  return template
    .replace(/\{\{\s*candidate_id\s*\}\}/g, encodeURIComponent(candidateId))
    .replace(/\{\{\s*order\s*\}\}/g, encodeURIComponent(orderKey))
    .replace(/\{\{\s*runs\s*\}\}/g, String(runs));
}

async function fetchCell(
  url: string,
  seed: number,
): Promise<{ ok: boolean; runs: Array<{ decision: unknown; steps?: unknown }>; latencyMs: number; status: number | null; error: string | null }> {
  let lastError = 'unknown';
  let lastStatus: number | null = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const started = Date.now();
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { 'User-Agent': `reliability-lab-replication/${seed}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(45000),
      });
      const latencyMs = Date.now() - started;
      lastStatus = response.status;
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        continue;
      }
      const body = (await response.json()) as { runs?: unknown; result?: { runs?: unknown } };
      const rawRuns = (body.runs ?? body.result?.runs) as unknown;
      if (!Array.isArray(rawRuns)) {
        lastError = 'response has no runs array';
        continue;
      }
      return {
        ok: true,
        runs: rawRuns.map((r) => ({
          decision: (r as { decision?: unknown }).decision,
          steps: (r as { steps?: unknown }).steps,
        })),
        latencyMs,
        status: response.status,
        error: null,
      };
    } catch (err) {
      lastStatus = lastStatus ?? null;
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  return { ok: false, runs: [], latencyMs: 0, status: lastStatus, error: lastError };
}

async function main() {
  const args = process.argv.slice(2);
  const studyId = args[0] ?? 'fe5eec7e-ed27-49d0-8f47-a585a2ad9a90';
  const wave = Number(args[1] ?? 2);
  const batchSize = Number(args[2] ?? 50);
  const requestIndex = Number(args[3] ?? 1);
  if (!studyId || !Number.isInteger(wave) || wave < 2) {
    throw new Error('Usage: tsx scripts/collect-replication.ts <studyId> [wave=2] [batchSize=50] [requestIndex=1]');
  }
  const db = getDb();
  const target = db.prepare("SELECT url FROM targets WHERE kind = 'live' ORDER BY id DESC LIMIT 1").get() as unknown as TargetRow | undefined;
  if (!target?.url) throw new Error('No live target configured');
  const candidates = db
    .prepare('SELECT candidate_id FROM study_candidates WHERE study_id = ? ORDER BY sort_order ASC, candidate_id ASC')
    .all(studyId) as unknown as StudyCandidate[];
  if (candidates.length === 0) throw new Error(`Study ${studyId} has no candidates`);

  const cells: Array<{ candidateId: string; orderKey: 'A' | 'B' }> = [];
  for (const c of candidates) {
    cells.push({ candidateId: c.candidate_id, orderKey: 'A' });
    cells.push({ candidateId: c.candidate_id, orderKey: 'B' });
  }
  const rand = mulberry32(20261216 + wave * 101 + requestIndex);
  const ordered = shuffle(cells, rand);

  const insertReq = db.prepare(
    `INSERT INTO replication_requests
       (id, study_id, wave, candidate_id, order_key, request_index, batch_size, runs_returned, latency_ms, http_status, status, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertObs = db.prepare(
    `INSERT INTO replication_observations
       (request_id, study_id, wave, candidate_id, order_key, request_index, run_index, decision, decision_raw, steps_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const existing = db.prepare(
    `SELECT id FROM replication_requests WHERE study_id = ? AND wave = ? AND candidate_id = ? AND order_key = ? AND request_index = ?`,
  );

  let done = 0;
  let skipped = 0;
  let failed = 0;
  for (const cell of ordered) {
    const already = existing.get(studyId, wave, cell.candidateId, cell.orderKey, requestIndex);
    if (already) {
      skipped += 1;
      continue;
    }
    const url = renderUrl(target.url, cell.candidateId, cell.orderKey, batchSize);
    const result = await fetchCell(url, wave);
    const createdAt = new Date().toISOString();
    const requestId = randomUUID();
    const id = existing.get(studyId, wave, cell.candidateId, cell.orderKey, requestIndex);
    if (id) {
      skipped += 1;
      continue;
    }
    db.exec('BEGIN');
    try {
      insertReq.run(
        requestId,
        studyId,
        wave,
        cell.candidateId,
        cell.orderKey,
        requestIndex,
        batchSize,
        result.runs.length,
        result.latencyMs,
        result.status,
        result.ok ? 'ok' : 'error',
        result.error,
        createdAt,
      );
      if (result.ok) {
        result.runs.forEach((r, idx) => {
          const decision = typeof r.decision === 'string' ? r.decision : String(r.decision ?? '');
          const steps = Array.isArray(r.steps) ? r.steps : [];
          insertObs.run(
            requestId,
            studyId,
            wave,
            cell.candidateId,
            cell.orderKey,
            requestIndex,
            idx,
            decision,
            decision,
            JSON.stringify(steps),
            createdAt,
          );
        });
        done += 1;
      } else {
        failed += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    console.log(`progress: ${done + failed}/${ordered.length} cells ok=${done} failed=${failed}`);
  }
  const summary = db
    .prepare(
      `SELECT COUNT(*) AS requests, SUM(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) AS ok, SUM(runs_returned) AS runs,
              AVG(latency_ms) AS avg_latency, MAX(latency_ms) AS max_latency
       FROM replication_requests WHERE study_id = ? AND wave = ?`,
    )
    .get(studyId, wave);
  console.log(JSON.stringify({ studyId, wave, batchSize, requestIndex, newCells: done, skipped, failed, summary }, null, 1));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
