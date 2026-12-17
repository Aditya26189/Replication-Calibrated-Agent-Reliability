# Canonical claim-to-evidence matrix

The machine-readable matrix is [`submission-one/claim_evidence_matrix.csv`](../../submission-one/claim_evidence_matrix.csv). It records, for every numerical or scientific claim: claim text, definition, dataset, evaluation sample, producing artifact, uncertainty, assumptions, exploratory/confirmatory status, whether it was independently replicated, and limitations.

This page summarizes the matrix entries and their current status.

| Claim | Key value | Artifact | Status |
|---|---|---|---|
| Mean Order-A instability, discovery | 0.2145 | `submission-one/replication_summary.csv` | Confirmatory (wave 1) |
| Mean Order-A instability, wave 2 | 0.2120 | same | Confirmatory replication |
| Mean Order-A instability, pooled | 0.2147 | same | Descriptive pooling |
| Candidates flagged ≥ 0.20 (exact `5m ≥ n`) | 21 / 22 / 21 | same | Confirmatory |
| Flagged-list overlap | Jaccard 0.87 (waves), 0.91 (discovery–pooled) | `submission-one/memo.md` | Descriptive |
| Mean signed order effect B − A | +0.0195 / +0.0040 / +0.0118 | `replication_summary.csv` | Confirmatory |
| Mean absolute order effect | 0.0585 / 0.0500 / 0.0428 | same | Exploratory summary |
| Majority reversals | 2 / 0 / 1 | same | Confirmatory; none replicated |
| Replicated representation sensitivity | C31: −0.16 / −0.22 | same | Replicated single-case |
| Wilson classification (above / unresolved / below) | simultaneous: discovery 14/15/11, wave 2 12/16/12, pooled 13/16/11; pooled pointwise: 16/9/15 | `replication_analysis.csv` (pooled) | Pooled classification is supplementary |
| Guardrail coverage/reliability | 6 policies, see `guardrail_validation.csv` | `submission-one/guardrail_validation.csv` | Retrospective (offline) |
| k-of-4 gate contradictions | 0 / 17 automated pairs; 48/48 agreement | same | Retrospective |
| Zero-event upper bound | 0.162 | `v3_results.json → zero_event_bound` | Modeled; independence caveat |
| Outcome consistency `C` | 0.4215 / 0.4097 (discovery), cross-wave 0.4214 | `v3_results.json → outcome_consistency` | Exploratory |
| Cross-wave squared effect | `θ_cross` 0.00132 vs `θ_pooled` 0.00510 | `v3_results.json → cross_wave_effects` | Exploratory |
| IID contradiction probability | 0.00054 (wrong product 0.1407) | `v3_results.json → exact_theory` | Modeled |
| Beta-binomial sensitivity | 0.00111 (ρ=.05), 0.00301 (ρ=.15) | same | Modeled |
| Trace consistency | 4,609/7,920 identical; Levenshtein 0.085 vs 0.085 | `v3_results.json → trajectory_consistency` | Exploratory, null |
| Sample-budget error | pooled vs disjoint MAE table | `v3_results.json → sample_budget_error` | Exploratory; disjoint is primary |
| Request-level dependence | mean ρ̂ −0.0028 | `v3_results.json → request_dependence` (where present) | Descriptive only |
| External benchmark comparison | not independently verified | `submission-one/benchmark_comparison.md` | Unverified |

## Rules for adding a claim

1. Every number must cite a committed artifact path and field/row.
2. Modeled probabilities and observed frequencies must be labelled separately.
3. `independently_replicated` means an independent request wave, not a re-run of the same analysis.
4. Anything chosen after wave 2 was inspected is exploratory.
5. Downgrade or correct a claim here and in the CSV in the same commit as the evidence change.
