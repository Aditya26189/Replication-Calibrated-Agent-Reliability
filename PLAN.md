# Reliability Lab — PLAN

## Goal and users
A reproducible research instrument for the HyperQuark HQ-W27 "Reliable Recruiting Agents" application task: measure how consistent a non-deterministic shortlisting agent is across repeated runs and across the two field orders it accepts.

Users: the applicant (running the study on the private toy agent and writing the paper) and a reviewer (checking the method, raw runs and every number). "Working" means: the 40-candidate roster and target are stored in SQLite, a full study (40 candidates x 2 field orders x N runs) is executed in batched calls, every observation is persisted, and the UI shows computed consistency, order sensitivity and raw evidence.

## Design brief
- Who: a HyperQuark research applicant and the reviewer reading the artifact.
- Job: connect a target, run the full repeated-run experiment, and make disagreement impossible to miss.
- Mood: clinical, editorial, evidence-first.
- Direction: "lab notebook meets broadsheet" — warm paper, ink typography, hairline rules, vermilion accent, dense tabular data in generous margins.
- Memorable: the specimen sheet — 40 candidate rows, each a strip of 100 run cells (50 per field order), where a flickering decision looks like static on the page.

## Scope
In scope (Phase 1): target connection config with request templating, response parsing and connection test; 40-candidate roster with JSON import; resumable study runner calling the agent with `runs=N`; SQLite persistence of every decision and step; consistency metrics with cluster-bootstrap CI; order-sensitivity metrics; specimen-sheet console with per-candidate detail; CSV/JSON export; a clearly labelled local calibration fixture to verify the pipeline without the private address.

Out of scope for now: step-sequence forensics beyond raw storage and sampling (Phase 2); the deterministic guardrail evaluation (Phase 3); the generated paper/report pack (Phase 4).

## Architecture
- Stack: Next.js 16 (App Router, TypeScript) — server routes + one deployable app; Tailwind CSS v4 + CSS variables — tokens once; Node built-in `node:sqlite` — zero-dependency durable store; zod — input validation; vitest — metric and parser tests; Newsreader + Inter via @fontsource — self-hosted, one display and one text face.
- Data model: `targets` (live | calibration; URL, method, request template, response paths, field orders), `candidates` (id, ordered fields JSON, source), `studies` (snapshot config, progress, status), `study_candidates` (roster snapshot so past studies survive roster replacement), `batches` (one call per candidate x order; unique; resumable), `observations` (one row per run: decision, steps JSON, raw run JSON).
- Rule ownership: all calls to the target happen server-side; request rendering, response parsing, batch execution and metrics live in `lib/`; routes validate with zod and return JSON; client components only render state and call `/api/*`.
- Auth boundary: single-user local research tool, no accounts; the private target URL stays in SQLite and is only sent server-side to that target. No secrets are placed in client code or logs.
- API: `GET /api/targets`, `PUT /api/targets`, `POST /api/targets/test`, `GET /api/candidates`, `POST /api/candidates/import`, `GET|POST /api/studies`, `GET /api/studies/:id`, `POST /api/studies/:id/resume`, `GET /api/studies/:id/candidates/:cid`, `GET /api/studies/:id/export?format=csv|json`, `POST /api/calibration/run` (fixture).
- Pages: `/` overview, `/connect` target setup, `/roster` candidates and import, `/run` start/progress, `/studies/:id` report.
- Metrics: per candidate-order cell modal share, entropy (bits), unanimity; per candidate pooled modal share, order modal flip, total-variation distance between order distributions; study mean modal share with candidate-cluster bootstrap 95% CI; unanimous cell rate; order-sensitive count; decision mix.
- Storage/hosting: SQLite file at `data/reliability.db` (override with `DATABASE_PATH`); runner is an in-process resumable job (pending/failed batches are re-queued); hosting is the workspace preview or any single Node host with a persistent disk.
- Secrets: none required in Phase 1. The private agent address is entered in `/connect` at runtime, never committed.

## Risks and assumptions
- The private toy-agent address was not available at build time (user answered "I don't have it now"). The live target path is fully built; live results stay pending until the URL is pasted in `/connect`. All shipped studies are calibration-fixture studies and are labelled as such in the database, API and UI.
- The agent's exact request/response schema is unknown: the request template (placeholders `{{candidate}}`, `{{fields}}`, `{{candidate_id}}`, `{{runs}}`, `{{order}}`) and response paths are user-editable, with a test panel. Default assumes `{"candidate": ..., "runs": N}` and `{runs:[{decision, steps}]}`.
- "Two field orders" is operationalised as the sequence of keys inside the candidate object: Order A = configured sequence, Order B = reversed sequence (both editable). JSON key order is preserved by explicit string serialisation, not object insertion.
- The 40 seeded candidates are calibration fixtures (synthetic), not the task's 40 candidates; the real roster can be pasted as a JSON array in `/roster`.
- Single-process runner fits local/single-instance use; multi-instance hosting would need a shared queue.

## Phase 1: Measurement core
Goal: a working, reproducible vertical slice that connects a target, runs the full study and shows real consistency results.

- [x] Project scaffold, design tokens, fonts, layout and navigation.
- [x] SQLite schema, DB layer, seed script with 40-candidate calibration roster and calibration target.
- [x] Target API, request templating with preserved field order, response parser, connection test.
- [x] Study API and resumable batched runner (40 x 2 calls of `runs=N`), persistence of decisions and steps.
- [x] Metrics engine with cluster-bootstrap CI and unit tests.
- [x] Pages: overview, connect, roster, run/progress, study report with specimen sheet, candidate detail, exports.
- [x] Verified end to end: unit tests, production build, API study run + reload from DB, browser check at 360/768/1280 and dark mode.

Acceptance: opening the app shows a completed calibration study computed from stored observations; starting a new study from `/run` creates 80 real batch calls, fills 4,000 observations, reloads from SQLite, and the report shows modal agreement, CI, order-sensitive candidates and raw runs; connecting and testing a live URL works from `/connect`; importing a roster replaces the 40 candidates.

## Phase 2: Step forensics
Goal: explain where and why runs diverge.
- [x] Align step sequences, flag path divergence and missing/extra steps.
- [x] Surface unsupported claims against candidate fields.
- [x] Minimal reproducer for unstable candidates.
Acceptance: candidate detail shows a step-level diff between order A and B and between unstable runs.

## Phase 3: Deterministic reliability guardrail
Goal: test whether a cheap deterministic check fixes the instability.
- [x] Two-order agreement + k-of-n unanimity + evidence gate as a pure decision rule.
- [x] Evaluate consistency, coverage and accuracy trade-offs on stored runs.
Acceptance: a guardrail panel reports before/after consistency and the share of candidates routed to human review.

## Phase 4: Research release
Goal: paper-ready export.
- [x] Generated findings memo with methods, pre-registered thresholds and CIs.
- [x] Reproducibility bundle (CLI rerun, CSV/JSON, frozen study snapshot).
Acceptance: one click produces the report pack and every number traces to a stored observation.
