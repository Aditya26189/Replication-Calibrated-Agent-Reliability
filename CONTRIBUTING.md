# Contributing

## Ground rules

- Scientific integrity comes first: never alter data, thresholds, or test expectations to obtain a preferred result. If a finding changes, update every affected artifact and state the correction.
- Keep discovery and replication separate. Do not merge or relabel waves.
- V2 and V3 outputs are distinct layers; do not treat them as interchangeable.
- Do not commit credentials, `.env` files, agent API keys, or raw target responses.

## Development setup

```bash
npm ci
npm run dev
npm test
npm run typecheck
```

Python analyses require only the standard library (Python 3.10+). See [docs/reproducibility.md](docs/reproducibility.md).

## Making changes

1. Open an issue or describe the intent before a large change.
2. Keep commits focused and use conventional prefixes (`feat:`, `fix:`, `docs:`, `test:`, `chore:`, `refactor:`). Explain *why* in the commit body when the change affects results or statistics.
3. If you touch analysis code (`lib/assessment.ts`, `lib/policy.ts`, `lib/evidence.ts`, `lib/guardrail.ts`, `submission-one/v3_analysis.py`, `submission/analysis.py`), cross-check the TypeScript and Python results and state which artifacts you regenerated.
4. If an output artifact under `submission/` or `submission-one/` changes, regenerate it from the frozen snapshot and refresh the corresponding `manifest.sha256`. Never hand-edit derived CSVs or JSON.
5. Add or update tests under `tests/` for behaviour changes. Existing tests must pass.
6. Update documentation when behaviour, commands, schema, or results change.

## Checks

- `npm run typecheck` — must pass with no errors.
- `npm test` — all tests must pass. If the default worker pool cannot spawn in your environment, use `npx vitest run --pool=threads`.
- `npm run build` — should complete before merging; note any environment-specific failure in the PR.
- `cd submission-one && python v3_analysis.py --snapshot snapshot.json --out /tmp/v3 && sha256sum -c manifest.sha256` — for analysis changes.
- `cd submission && python analysis.py --snapshot snapshot.json --out /tmp/v2` — for V2 analysis changes.

## Reporting results

Use hedged, exact language: report denominators, uncertainty, estimation sample, and whether a claim is confirmatory or exploratory. Never describe stability as accuracy. Cite the artifact path for every number.

## Responsible use

This tool supports research on agent reliability. It must not be used to make automated hiring decisions about real people. See [docs/governance.md](docs/governance.md).
