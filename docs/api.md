# API reference, configuration and defaults

All routes are Node.js runtime (`runtime = 'nodejs'`), accept and return JSON unless noted, and have **no authentication** — do not expose the app to untrusted networks.

## HTTP routes

| Route | Method | Purpose | Success | Errors |
|---|---|---|---|---|
| `/api/targets` | GET | List configured targets | `{ targets: [...] }` | 500 on storage error |
| `/api/targets` | PUT | Save the live target: `name`, `url`, `method`, optional `requestTemplate`, `responseConfig` (`runsPath`, `decisionPath`, `stepsPath`), `orders` | saved target | 400 invalid body or non-HTTP(S) URL |
| `/api/targets/test` | POST | Send one test request to the target (45 s timeout) or the calibration fixture | parsed runs preview | 400/502 protocol errors |
| `/api/candidates` | GET | List roster: `count`, `source`, `fieldNames`, `candidates` | — | — |
| `/api/candidates/import` | POST | Replace roster; body `{ candidates: [...] }` or `{ restoreCalibration: true }` | `{ count, source, fieldNames }` | 400 validation / `RosterError`, 500 import failure |
| `/api/candidates/import` | GET | Roster count and source | — | — |
| `/api/calibration/run` | POST | Deterministic synthetic fixture; body `{"candidate": {...}, "runs": 1-50}`; returns `{"runs":[{"decision","steps"}]}` | 200 | 400 invalid input |
| `/api/calibration/run` | GET | Fixture description (explicitly *not* the live agent) | — | — |
| `/api/studies` | GET | Recent studies (30) with summary meta | — | — |
| `/api/studies` | POST | Create and start a study; validated by `studyCreateSchema` | 201 `{ id, status: 'running' }` | 400 validation / `StudyStartError`, 500 |
| `/api/studies/[id]` | GET | Study record + report (null while running); auto-kicks a stalled runner | — | 404 |
| `/api/studies/[id]/assessment` | GET | Full reliability assessment (`Cache-Control: no-store`) | — | 404 |
| `/api/studies/[id]/candidates/[cid]` | GET | Per-candidate detail (runs, steps, forensics) | — | 404 |
| `/api/studies/[id]/guardrail` | GET | Guardrail evaluation; query `n` (≤ runsPerOrder, default 3), `k` (≤ n, default n) | evaluation | 400 `n cannot exceed runsPerOrder` / `k cannot exceed n`, 404 |
| `/api/studies/[id]/export` | GET | `?format=json` (default) or `?format=csv` report download | file | 404 |
| `/api/studies/[id]/release` | GET | Release bundle (CSV/JSON) once runs exist | bundle | 404, 409 if no stored runs |
| `/api/studies/[id]/resume` | POST | Resume/retry a stalled or failed study (`retryFailed` for non-running) | 202 `{ id, status }` | 404 |

## Environment variables and configuration

| Variable | Default | Effect |
|---|---|---|
| `DATABASE_PATH` | `<cwd>/data/reliability.db` | SQLite file location (only application env var; parent directory must exist) |

Standard framework variables (`PORT`, `NODE_ENV`) behave as in any Next.js app. `.env*` files are gitignored; no secrets are required for the analyses (Python scripts are offline).

## Input formats

- **Candidate:** `{ id, label?, fields }` where `fields` is a flat object; roster import normalizes and replaces the whole roster.
- **Study create:** `studyCreateSchema` fields, including `runsPerOrder`; batches are pre-created per candidate × order.
- **Target request template:** string template rendered per candidate; response mapping uses JSON paths for `runs`, `decision`, and `steps`.
- **Guardrail query:** `n` and `k` integers; `n ≤ runsPerOrder`, `k ≤ n`.

## Output formats

- **Assessment report:** candidate-order summaries, Wilson intervals, order atlas, sample sufficiency, request dependence, trace summary, mandatory answers — as consumed by the UI and mirrored in the Python pack.
- **Export:** JSON report or CSV with quoted cells; release bundle includes runs CSV and release metadata.

## Error handling conventions

- Malformed JSON body → 400 `Request body must be JSON`.
- Zod validation failure → 400 with the first issue message (`firstIssue`).
- Domain errors are typed (`ProtocolError`, `RosterError`, `StudyStartError`) and mapped to 400/500 with their message.
- Missing resources → 404; precondition failures (e.g. release with no runs) → 409.

## Expected failure conditions

- Target URL unreachable, non-HTTP scheme, or timeout (test route: 45 s) → batch `error`, retryable via resume.
- Study runner killed by server restart → study stays `running` with unfinished batches; `POST /resume` restarts it.
- Missing/misconfigured database → storage errors surface as 500 with message.

## Reproducibility implications

The application's stored observations are the sole source of the frozen snapshots; changing request templates or response paths changes what is parsed and therefore the research data. Always re-freeze (`scripts/export-snapshot.ts`) after changing parsing, and record the snapshot hash in the pack's `manifest.sha256`.
