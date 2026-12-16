# Research audit — Reliability Lab v2

Scope: discovery wave (4,000 runs) frozen before wave-2 independent replication (4,000 runs). Live study `fe5eec7e-ed27-49d0-8f47-a585a2ad9a90`. Frozen snapshot: `submission/snapshot.json` (sha256 `ac82f3999530a4d59bffae086d7b941b9719f72d7a5118a914e99d26eba103b8`), excludes agent URL, key and raw responses.

## Measurement integrity
- Discovery: 40 candidates × 2 orders × 50 runs = 4,000 runs in 80 successful batches, 0 failed.
- Replication wave 2: 80 requests, 80 ok, 0 failed, 4,000 runs returned of 4,000 requested (error rate 0.0%).
- All 8,000 stored runs have valid decisions (0 invalid/empty decisions) and pass the structural trace check (8,000 passed, 0 failed; decide token always matches the returned decision).
- Request-level dependence: 80 candidate-order cells have two requests (discovery batch and wave-2 request); 76 give a defined ρ̂, mean ρ̂ = −0.0028, median −0.0109, mean within-request disagreement 0.2900 vs between-request 0.2893. These estimates are descriptive only (one request pair per cell).
- Traces are label-only: actions read_profile, lookup, weigh, decide with no numerical scores, thresholds, criterion pass/fail values or evidence text. They cannot explain why runs disagree.

## Statistical corrections (v1 → v2)
- Instability computed from shortlist/reject minority share per candidate-order; exact threshold 0.20 via `5 × minority ≥ n`.
- Equal-weight candidate-level order effect reported alongside pooled rate difference (discovery signed +0.0195, pooled shortlist rate difference +0.0195).
- 95% Wilson score intervals for instability with Bonferroni simultaneous intervals across 40 candidates; discovery: 14 supported high, 11 supported low, 15 unresolved; replication: 12 high, 12 low, 16 unresolved.
- Separation of discovery and replication: discovery mean Order-A instability 0.2145 (21 flagged), wave 2 0.2120 (22 flagged), pooled 0.2147 (21 flagged); wave-2-only additions C02 and C36, discovery-only C25; 20 shared.

## Findings summary
- Order effect: mean signed B−A +0.0195 discovery, +0.0040 wave 2, +0.0118 pooled; mean |B−A| 0.0585 / 0.0500; max 0.18 / 0.22. Discovery strict majority reversals C19, C20; none in wave 2; replicated reversals: 0. C11 and C31 had exact Order-B ties (25–25) in discovery and are treated as no unique majority; both are flagged on the review list. Replicated material representation sensitivity: C31 (B−A = −0.16 discovery, −0.22 wave 2).
- Sample sufficiency: k=10 → mean 0.2000, 21 flagged, Jaccard 0.75; k=20 → 0.2075, 24, 0.80; k=30 → 0.2117, 23, 0.83; k=50 → 0.2145, 21, 0.91; k=100 pooled → 0.2147, 21, 1.00.
- Guardrail validation (held-out reference = pooled wave 2 modal decisions; offline, disjoint discovery halves):
  - single_call_order_a: coverage 1.00, reference agreement 75.0%, repeat disagreement 40.0%, exec/candidate 1.
  - same_order_majority_5_a: coverage 1.00, agreement 91.2%, repeat disagreement 12.5%, exec 5.
  - dual_order_majority_3x2: coverage 0.80, agreement 92.2%, repeat disagreement 7.4%, exec 6.
  - dual_order_unanimous_3x2: coverage 0.35, agreement 100%, repeat disagreement 0%, exec 6.
  - dual_order_gate_5x2_k4: coverage 0.60, agreement 100%, repeat disagreement 0%, exec 10 (total 800 executions consumed).
  - dual_order_unanimous_3x2_structural: identical to unanimous on this data because no live trace failed structure; exec 6.
  - All six are Pareto efficient on coverage/agreement/repeat disagreement/executions (the structural variant ties the unanimous policy).
- Evidence-gate fixtures: 10/10 matched expected outcome. Scope limit: fixtures prove structural and prose-claim rules fire as designed, not that live label-only traces are factually grounded.

## Review recommendations
Broader reliability-review list: 30 of 40 candidates, action independent review (never automatic rejection). Reason counts: high Order A instability 23, high Order B instability 22, unresolved classification 15, majority reversal 2 (C19, C20), replicated representation sensitivity 1 (C31). No procedural inconsistency or insufficient-evidence flags live (all runs valid and structurally passing). 21 of the 30 are on the mandatory empirical instability list.

## Known limitations / not justified
- No external qualification rubric or hiring outcomes, so stability is not accuracy.
- Synthetic candidates only; two waves cannot test longer-run non-stationarity.
- Request-level clustering cannot be estimated reliably from two requests per cell.
- The guardrail gate was validated offline on stored runs, not deployed live.

## Artifacts
`submission/snapshot.json`, `submission/analysis.py` (standard library only), `submission/submission_answers.json`, `submission/candidate_summary.csv`, `submission/sample_sufficiency.csv`, `submission/replication_summary.csv`, `submission/guardrail_validation.csv`, `submission/evidence_gate_tests.json`, `submission/candidate_review_list.csv`, `submission/figures/*.svg`, `submission/memo.md`, `submission/ai_use.md`, `submission/manifest.sha256`, `submission/script.py`.
