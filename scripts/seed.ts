import crypto from 'node:crypto';
import {
  createStudyRecord,
  databaseFile,
  getDb,
  getTarget,
  listCandidates,
  replaceRoster,
  upsertTarget,
} from '../lib/db';
import { buildCalibrationRoster } from '../lib/calibration-roster';
import { DEFAULT_REQUEST_TEMPLATE, DEFAULT_RESPONSE_CONFIG } from '../lib/agent-protocol';
import { runStudyToCompletion } from '../lib/runner';

async function main() {
  const force = process.argv.includes('--force');
  const noStudy = process.argv.includes('--no-study');
  const roster = buildCalibrationRoster();
  const keys = Object.keys(roster[0].fields);

  upsertTarget('calibration', {
    kind: 'calibration',
    name: 'Calibration fixture (synthetic test signal)',
    url: 'internal://calibration',
    method: 'POST',
    requestTemplate: DEFAULT_REQUEST_TEMPLATE,
    responseConfig: DEFAULT_RESPONSE_CONFIG,
    orders: { A: keys, B: [...keys].reverse() },
  });

  const existing = listCandidates();
  if (existing.length === 0 || force) {
    const count = replaceRoster(roster, 'calibration');
    console.log(`Seeded ${count} calibration candidates (synthetic fixtures).`);
  } else {
    console.log(`Kept existing roster (${existing.length} candidates, source: ${existing[0].source}).`);
  }

  const db = getDb();
  const studyCount = db.prepare('SELECT COUNT(*) AS c FROM studies').get() as { c: number };
  if (!noStudy && (force || Number(studyCount.c) === 0)) {
    const target = getTarget('calibration');
    if (!target) throw new Error('Calibration target missing');
    const candidates = listCandidates();
    const id = crypto.randomUUID();
    createStudyRecord({ id, target, candidates, runsPerOrder: 50 });
    await runStudyToCompletion(id);
    const done = db.prepare('SELECT status, finished_batches, failed_batches FROM studies WHERE id = ?').get(id) as {
      status: string;
      finished_batches: number;
      failed_batches: number;
    };
    console.log(
      `Seeded calibration study ${id} (${done.status}, ${done.finished_batches} ok calls, ${done.failed_batches} failed).`,
    );
  }

  console.log(`Database: ${databaseFile()}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
