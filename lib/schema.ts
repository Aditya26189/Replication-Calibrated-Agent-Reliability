export const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL UNIQUE CHECK (kind IN ('live', 'calibration')),
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'POST',
  request_template TEXT NOT NULL,
  response_config TEXT NOT NULL DEFAULT '{}',
  orders_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS candidates (
  id TEXT PRIMARY KEY,
  fields_json TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'imported',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS studies (
  id TEXT PRIMARY KEY,
  target_id INTEGER,
  target_name TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  runs_per_order INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  total_batches INTEGER NOT NULL DEFAULT 0,
  finished_batches INTEGER NOT NULL DEFAULT 0,
  failed_batches INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS study_candidates (
  study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL,
  label TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (study_id, candidate_id)
);

CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL,
  order_key TEXT NOT NULL,
  runs_requested INTEGER NOT NULL,
  runs_returned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ok', 'error')),
  http_status INTEGER,
  latency_ms INTEGER,
  error TEXT,
  raw_response TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT,
  UNIQUE (study_id, candidate_id, order_key)
);

CREATE TABLE IF NOT EXISTS observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL,
  order_key TEXT NOT NULL,
  run_index INTEGER NOT NULL,
  decision TEXT NOT NULL,
  decision_raw TEXT,
  steps_json TEXT NOT NULL DEFAULT '[]',
  extra_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_obs_study_cand_order
  ON observations (study_id, candidate_id, order_key);
CREATE INDEX IF NOT EXISTS idx_batches_study_status
  ON batches (study_id, status);

CREATE TABLE IF NOT EXISTS replication_requests (
  id TEXT PRIMARY KEY,
  study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  wave INTEGER NOT NULL,
  candidate_id TEXT NOT NULL,
  order_key TEXT NOT NULL CHECK (order_key IN ('A', 'B')),
  request_index INTEGER NOT NULL,
  batch_size INTEGER NOT NULL,
  runs_returned INTEGER NOT NULL,
  latency_ms INTEGER,
  http_status INTEGER,
  status TEXT NOT NULL DEFAULT 'ok',
  error TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (wave, candidate_id, order_key, request_index)
);

CREATE TABLE IF NOT EXISTS replication_observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL REFERENCES replication_requests(id) ON DELETE CASCADE,
  study_id TEXT NOT NULL REFERENCES studies(id) ON DELETE CASCADE,
  wave INTEGER NOT NULL,
  candidate_id TEXT NOT NULL,
  order_key TEXT NOT NULL CHECK (order_key IN ('A', 'B')),
  request_index INTEGER NOT NULL,
  run_index INTEGER NOT NULL,
  decision TEXT NOT NULL,
  decision_raw TEXT,
  steps_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_replication_obs_study ON replication_observations (study_id, candidate_id, order_key, wave, run_index);
`;
