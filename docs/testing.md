# Testing and quality gates

## Suites

Vitest suites under `tests/` (11 files, 123 tests — all passing at documentation time via `npx vitest run --pool=threads`):

| Suite | Covers |
|---|---|
| `analysis.test.ts` | `computeOrderStats`, `tvDistance`, `computeStudySummary`, `clusterBootstrapCI` |
| `assessment.test.ts` | Validity rules, Wilson intervals, classification, sufficiency |
| `calibration.test.ts` | Deterministic calibration fixture and roster |
| `evidence.test.ts` | Structural trace gate and fixtures |
| `forensics.test.ts` | Step normalization, sequence alignment, unsupported claims |
| `guardrail.test.ts` | Guardrail config, presets, evaluation |
| `policy.test.ts` | Policy metrics, Pareto marking |
| `protocol.test.ts` | URL validation, request templating, response parsing |
| `release.test.ts` | Release bundle and CSV |
| `review.test.ts` | Candidate review list logic |
| `v3_audit.test.ts` | Parity checks against the V3 Python layer |

## Quality gates

1. `npm run typecheck` — `tsc --noEmit`. Must be clean. **Verified passing.**
2. `npm test` — all suites green. In sandboxed environments where the default worker pool cannot spawn child processes, use `npx vitest run --pool=threads`. **Verified: 123 tests passed.**
3. `npm run build` — production build. It compiled and typechecked, but the final page-data collection step forks worker processes that were blocked by the sandbox (`spawn EPERM`), so an end-to-end production build is **not verified in that environment**; it should be run on a normal machine before release.
4. `cd submission-one && python v3_analysis.py --snapshot snapshot.json --out <clean dir> && sha256sum -c manifest.sha256` — analysis reproducibility. **Verified** (regenerated outputs match committed artifacts up to last-digit float formatting; see [reproducibility.md](reproducibility.md)).
5. `cd submission && python analysis.py --snapshot snapshot.json --out <dir>` — V2 analysis reruns from the frozen snapshot. **Verified.**

## Conventions

- Tests live beside the codebase root in `tests/`; add tests for behaviour changes, especially in `lib/assessment.ts`, `lib/policy.ts`, `lib/guardrail.ts`, and the Python scripts' parity checks.
- Do not edit tests to make failing behaviour pass; fix the behaviour or file a correction note (see [evaluation/evaluation-failure-modes.md](evaluation/evaluation-failure-modes.md)).
- Numeric tests use exact integer threshold rules to avoid float boundary flakes.

## Known environment quirks

- `npm ci` may fail on the esbuild postinstall in restricted sandboxes; `npm ci --ignore-scripts` installs dependencies sufficient for tests and typecheck.
- Python is required only for the `submission*/` analyses; the app and tests are pure Node.
