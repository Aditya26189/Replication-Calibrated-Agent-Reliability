# Data schema and provenance

## SQLite schema (`lib/schema.ts`)

Journal mode is WAL with foreign keys enabled. Tables:

| Table | Key columns | Purpose |
|---|---|---|
| `targets` | `id`, `kind` (`live`/`calibration`, unique), `name`, `url`, `method`, `request_template`, `response_config`, `orders_json`, timestamps | Target endpoint and request/response mapping |
| `candidates` | `id` (PK), `fields_json`, `source`, `sort_order`, `created_at` | Roster of synthetic candidates |
| `studies` | `id` (PK), `target_id`, `target_name`, `target_kind`, `runs_per_order`, `status`, `total_batches`, `finished_batches`, `failed_batches`, `error`, `config_json`, timestamps | One measurement study |
| `study_candidates` | `(study_id, candidate_id)` PK, `label`, `fields_json`, `sort_order` | Roster snapshot frozen into a study |
| `batches` | `id`, `study_id`, `candidate_id`, `order_key`, `runs_requested`, `runs_returned`, `status` (`pending`/`ok`/`error`), `http_status`, `latency_ms`, `error`, `raw_response`, `attempts`, `updated_at`; unique `(study_id, candidate_id, order_key)` | One request per candidate-order cell, resumable |
| `observations` | `id`, `study_id`, `batch_id`, `candidate_id`, `order_key`, `run_index`, `decision`, `decision_raw`, `steps_json`, `extra_json` | Parsed per-run decisions and label-only steps |
| `replication_requests` | `id`, `study_id`, `wave`, `candidate_id`, `order_key`, `request_index`, `batch_size`, `runs_returned`, `latency_ms`, `http_status`, `status`, `error`, `created_at`; unique `(wave, candidate_id, order_key, request_index)` | Independent replication request audit |
| `replication_observations` | `id`, `request_id`, `study_id`, `wave`, `candidate_id`, `order_key`, `request_index`, `run_index`, `decision`, `decision_raw`, `steps_json`, `created_at` | Per-run replication observations |

Indexes: `idx_obs_study_cand_order`, `idx_batches_study_status`, `idx_replication_obs_study`.

Note: `batches.raw_response` can contain raw provider output; it stays in the local SQLite file and is **not** included in frozen snapshots.

## Snapshot schema (`snapshot.json`)

Both `submission/snapshot.json` and `submission-one/snapshot.json` have the same sha256 prefix `ac82f3999530a4d5…` and contain: `study` metadata (`id`, `runs_per_order`, `status`, timestamps), candidates, decisions per run, and parsed steps. They exclude target URLs, API keys, headers, and raw responses.

## Observation provenance fields

Each observation carries:

- Task/candidate identity: `candidate_id` and candidate label.
- Experimental wave (`wave`) and request identity (`request_id` / `request_index`).
- Field order (`order_key` ∈ {A, B}).
- Run index within the cell.
- Binary decision (`shortlist` / `reject`; other values normalized and validated) and `decision_raw`.
- Trace fields: `steps_json` (label-level action sequence).
- Timestamps where available (`created_at`, `updated_at`, latency) .
- Validity status: derived by `isValidDecision` and `checkTraceStructure`.

## Validity and exclusion rules

- Invalid decisions (`""`, `error`, `missing`, `null`, `none`, `undefined`, non-strings) are excluded from rates and counted. In this dataset: 0 excluded of 8,000.
- Structural trace check requires a `decide` token whose value matches the stored decision; 8,000/8,000 passed.
- Ties in modal decisions and Wilson intervals of majority share covering 0.5 mark wave-2 reference candidates uncertain (`reference.uncertain_candidates = 4`).

## Data governance

- All roster entries are synthetic; no real applicant data.
- `.gitignore` excludes `*.db`, `.env*` (except `.env.example`), `cache/`, `data/checkpoints/`.
- Published snapshots are frozen, content-hashed via `manifest.sha256`, and regenerable only by re-running the analysis scripts.
