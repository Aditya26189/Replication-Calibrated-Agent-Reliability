import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA_SQL } from './schema';
import type {
  CandidateRecord,
  FieldOrders,
  ResponseConfig,
  StudyConfigSnapshot,
  StudyRow,
  TargetConfig,
  TargetKind,
  TargetRecord,
} from './types';

const globalStore = globalThis as unknown as { __reliabilityDbs?: Map<string, DatabaseSync> };

export function databaseFile(): string {
  return process.env.DATABASE_PATH || path.join(process.cwd(), 'data', 'reliability.db');
}

export function getDb(): DatabaseSync {
  const file = databaseFile();
  globalStore.__reliabilityDbs ??= new Map();
  const cached = globalStore.__reliabilityDbs.get(file);
  if (cached) return cached;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);
  globalStore.__reliabilityDbs.set(file, db);
  return db;
}

export function closeDb(): void {
  const dbs = globalStore.__reliabilityDbs;
  if (!dbs) return;
  for (const db of dbs.values()) db.close();
  dbs.clear();
}

function asRecord<T>(row: unknown): T {
  return row as T;
}

export function parseJson<T>(text: string | null | undefined, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export function normalizeOrders(orders: unknown, fallbackFields?: Record<string, unknown>): FieldOrders {
  const raw = (orders && typeof orders === 'object' ? orders : {}) as Partial<FieldOrders>;
  const keys = fallbackFields ? Object.keys(fallbackFields) : [];
  const a = Array.isArray(raw.A) ? raw.A.map(String) : keys;
  const b = Array.isArray(raw.B) ? raw.B.map(String) : [...a].reverse();
  return { A: a, B: b };
}

interface TargetRow {
  id: number;
  kind: TargetKind;
  name: string;
  url: string;
  method: string;
  request_template: string;
  response_config: string;
  orders_json: string;
  created_at: string;
  updated_at: string;
}

function rowToTarget(row: TargetRow): TargetRecord {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    url: row.url,
    method: row.method === 'GET' ? 'GET' : 'POST',
    requestTemplate: row.request_template,
    responseConfig: parseJson<ResponseConfig>(row.response_config, {}),
    orders: normalizeOrders(parseJson<FieldOrders>(row.orders_json, { A: [], B: [] })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listTargets(): TargetRecord[] {
  const rows = getDb().prepare('SELECT * FROM targets ORDER BY kind = \'live\' DESC, id ASC').all();
  return (rows as unknown as TargetRow[]).map(rowToTarget);
}

export function getTarget(kind: TargetKind): TargetRecord | null {
  const row = getDb().prepare('SELECT * FROM targets WHERE kind = ?').get(kind);
  return row ? rowToTarget(row as unknown as TargetRow) : null;
}

export function upsertTarget(kind: TargetKind, config: TargetConfig): TargetRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = getTarget(kind);
  const responseConfig = JSON.stringify(config.responseConfig ?? {});
  const ordersJson = JSON.stringify(config.orders ?? { A: [], B: [] });
  if (existing) {
    db.prepare(
      `UPDATE targets SET name = ?, url = ?, method = ?, request_template = ?, response_config = ?, orders_json = ?, updated_at = ? WHERE kind = ?`,
    ).run(config.name, config.url, config.method, config.requestTemplate, responseConfig, ordersJson, now, kind);
  } else {
    db.prepare(
      `INSERT INTO targets (kind, name, url, method, request_template, response_config, orders_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(kind, config.name, config.url, config.method, config.requestTemplate, responseConfig, ordersJson, now, now);
  }
  return getTarget(kind)!;
}

interface CandidateRow {
  id: string;
  fields_json: string;
  source: string;
  sort_order: number;
}

export function listCandidates(): CandidateRecord[] {
  const rows = getDb().prepare('SELECT * FROM candidates ORDER BY sort_order ASC, id ASC').all();
  return (rows as unknown as CandidateRow[]).map((row) => ({
    id: row.id,
    fields: parseJson<Record<string, unknown>>(row.fields_json, {}),
    source: row.source === 'calibration' ? 'calibration' : row.source === 'manual' ? 'manual' : 'imported',
    sortOrder: row.sort_order,
  }));
}

export function replaceRoster(
  candidates: Array<{ id: string; fields: Record<string, unknown> }>,
  source: CandidateRecord['source'],
): number {
  const db = getDb();
  const now = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DELETE FROM candidates');
    const stmt = db.prepare(
      'INSERT INTO candidates (id, fields_json, source, sort_order, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    candidates.forEach((c, index) => {
      stmt.run(c.id, JSON.stringify(c.fields), source, index, now);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return candidates.length;
}

export interface StudyCandidateRow {
  study_id: string;
  candidate_id: string;
  label: string;
  fields_json: string;
  sort_order: number;
}

export function createStudyRecord(input: {
  id: string;
  target: TargetRecord;
  candidates: CandidateRecord[];
  runsPerOrder: number;
}): StudyRow {
  const db = getDb();
  const now = new Date().toISOString();
  const snapshot: StudyConfigSnapshot = {
    url: input.target.url,
    method: input.target.method,
    requestTemplate: input.target.requestTemplate,
    responseConfig: input.target.responseConfig,
    orders: input.target.orders,
  };
  const totalBatches = input.candidates.length * 2;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO studies (id, target_id, target_name, target_kind, runs_per_order, status, total_batches, finished_batches, failed_batches, error, config_json, created_at, finished_at)
       VALUES (?, ?, ?, ?, ?, 'running', ?, 0, 0, NULL, ?, ?, NULL)`,
    ).run(
      input.id,
      input.target.id,
      input.target.name,
      input.target.kind,
      input.runsPerOrder,
      totalBatches,
      JSON.stringify(snapshot),
      now,
    );
    const candStmt = db.prepare(
      'INSERT INTO study_candidates (study_id, candidate_id, label, fields_json, sort_order) VALUES (?, ?, ?, ?, ?)',
    );
    const batchStmt = db.prepare(
      'INSERT INTO batches (study_id, candidate_id, order_key, runs_requested, status) VALUES (?, ?, ?, ?, \'pending\')',
    );
    input.candidates.forEach((c, index) => {
      const label = candidateLabel(c);
      candStmt.run(input.id, c.id, label, JSON.stringify(c.fields), index);
      batchStmt.run(input.id, c.id, 'A', input.runsPerOrder);
      batchStmt.run(input.id, c.id, 'B', input.runsPerOrder);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return getStudyRecord(input.id)!;
}

export function candidateLabel(c: { id: string; fields: Record<string, unknown> }): string {
  const fields = c.fields ?? {};
  const name =
    (typeof fields.name === 'string' && fields.name.trim()) ||
    (typeof fields.candidate_name === 'string' && fields.candidate_name.trim()) ||
    (typeof fields.full_name === 'string' && fields.full_name.trim()) ||
    '';
  return name ? `${c.id} · ${name}` : c.id;
}

export function candidateName(fields: Record<string, unknown>): string | null {
  const name = fields.name ?? fields.candidate_name ?? fields.full_name;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

export function getStudyRecord(id: string): StudyRow | null {
  const row = getDb().prepare('SELECT * FROM studies WHERE id = ?').get(id);
  return row ? asRecord<StudyRow>(row) : null;
}

export function listStudyRecords(limit = 50): StudyRow[] {
  const rows = getDb().prepare('SELECT * FROM studies ORDER BY created_at DESC LIMIT ?').all(limit);
  return rows as unknown as StudyRow[];
}

export function getStudyConfig(study: StudyRow): StudyConfigSnapshot {
  return parseJson<StudyConfigSnapshot>(study.config_json, {
    url: '',
    method: 'POST',
    requestTemplate: '',
    responseConfig: {},
    orders: { A: [], B: [] },
  });
}

export function getStudyCandidates(studyId: string): Array<{ candidateId: string; label: string; fields: Record<string, unknown>; sortOrder: number }> {
  const rows = getDb()
    .prepare('SELECT candidate_id, label, fields_json, sort_order FROM study_candidates WHERE study_id = ? ORDER BY sort_order ASC')
    .all(studyId) as unknown as StudyCandidateRow[];
  return rows.map((r) => ({
    candidateId: r.candidate_id,
    label: r.label,
    fields: parseJson<Record<string, unknown>>(r.fields_json, {}),
    sortOrder: r.sort_order,
  }));
}
