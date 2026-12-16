# Reproducibility

## Environment

- Node.js v26.15.0, npm 11.21.3 (any Node 20+ should work).
- Python 3.12 (CPython, Windows) — the analysis scripts use **only the standard library**, so any Python ≥ 3.10 works.
- OS used for verification: Windows (Git Bash). All commands below are POSIX-shell friendly.

## Setup

```bash
npm ci                    # or: npm ci --ignore-scripts  (if esbuild postinstall is blocked)
```

No API keys, network access, or model credentials are needed for any analysis; everything reads a frozen snapshot.

## Application and data collection (optional)

```bash
npm run seed                                              # seed SQLite with the calibration roster and target
npm run dev                                               # http://localhost:3000
npx tsx scripts/collect-replication.ts <studyId> [wave=2] [batchSize=50] [requestIndex=1]
npx tsx scripts/export-snapshot.ts <studyId> [--force]    # freeze submission/snapshot.json
```

Wave ≥ 2 is enforced for replication collection; the export script refuses to overwrite an existing frozen snapshot without `--force`.

The study runner is resumable; `POST /api/studies/[id]/resume` retries failed batches. Batch failures and invalid decisions are counted, never silently dropped.

## Reproducing the research numbers

### V2 (confirmatory discovery + replication layer)

```bash
cd submission
python analysis.py --snapshot snapshot.json --out /tmp/v2-out
```

Regenerates the CSVs, SVG figures, and summary tables in `submission/` from the frozen snapshot. **Verified**: rerun completed successfully with matching headline output (discovery mean Order-A instability 0.2145, wave-2 0.2120).

### V3 (exploratory offline layer)

```bash
cd submission-one
python v3_analysis.py --snapshot snapshot.json --out /tmp/v3-out
sha256sum -c manifest.sha256
```

**Verified**: `v3_analysis.py` runs on a clean output directory and `sha256sum -c manifest.sha256` passes for all five pinned files (`snapshot.json`, `statistical_assumptions.md`, `submission_answers.json`, `v3_analysis.py`, `v3_results.json`).

### Jupyter notebook

`submission-one/` includes a reproducible notebook mirroring the V3 pipeline for interactive review; it reads the same snapshot.

## Verified numerical outcomes

- Discovery mean Order-A instability **0.2145** (21/40 flagged by exact `5m ≥ n`), wave 2 **0.2120** (22/40), pooled **0.2147** (21/40; C02 replaces C25).
- Mean signed order effect B − A: **+0.0195 / +0.0040 / +0.0118**; mean absolute 0.0585 / 0.0500 / 0.0428.
- Outcome consistency: 0.42146 plug-in / 0.40965 corrected (discovery); cross-wave 0.42140.
- Cross-wave effects: `θ_cross = 0.001320`, `θ_pooled = 0.005095`, `mean_between_wave = 0.003775`, identity residual 8.67e-19, C31 leave-one-out 0.000451.
- Exact k-of-4 theory: contradiction 0.00054 (wrong cohort product 0.1407); beta-binomial ρ = 0.05/0.15 → 0.00111 / 0.00301.
- Zero-event bound: 0.1616 on 17 independent pairs (independence caveat).
- Trace: 4,609/7,920 identical adjacent pairs; Levenshtein 0.085 vs 0.085; JSD ≈ 0.045 bits.

## Known numerical caveats

- Regenerated CSV/JSON can differ from committed files in the **last decimal digits** of some means (floating-point summation order) and in SVG coordinate text; this is cosmetic and does not affect classifications, which use exact integer rules.
- The 0.20 threshold is evaluated as `5 × minority ≥ n`, so flagging is robust to float noise.
- `θ_cross` is not unbiased under arbitrary cross-wave dependence; the leave-one-out value (C31) is reported as a sensitivity check.
- The zero-event upper bound assumes independence the offline half-split design does not establish.
- Sample-budget MAE against the overlapping pooled reference is optimistic relative to the disjoint replication reference; both are reported.

## Determinism

- Python analyses seed their RNG (`seed 20260207`) where resampling is used; all other computation is deterministic.
- Snapshot files are pinned by `manifest.sha256`; a changed hash invalidates the pack.
- The TypeScript and Python layers mirror the same definitions and are cross-checked by `tests/v3_audit.test.ts`.

## What is not reproducible from the repository alone

- The original live agent calls (the agent endpoint, its model version, and provider state at collection time are not recorded in the snapshot).
- Therefore wave 2 can be re-analyzed but not re-collected identically; request-level dependence cannot be re-estimated beyond the stored data.
