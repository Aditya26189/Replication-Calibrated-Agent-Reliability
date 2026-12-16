# Evaluation failure modes

Verified failure modes in agent-reliability evaluation, each with what goes wrong, a minimal counterexample, the correct estimand, regression coverage and residual assumptions. Several were found in this project's own analysis and corrected; they are documented rather than hidden.

## 1. Self-inclusion in a pooled reference

- **What is wrong:** using the pooled sample (discovery + wave 2) as reference for an estimate computed on a subset of the same data yields optimistic error.
- **Counterexample:** discovery run subset error against the pooled reference includes the subset's own runs. In `sample_budget_error`, 50-run error is 0.0268 against the overlapping pooled reference but 0.0505 against the disjoint wave-2 reference — nearly a factor of two.
- **Correct estimand:** estimate error against an independent reference (disjoint wave 2) whenever comparing to pooled. Both columns are retained; disjoint is primary.
- **Regression:** `tests/v3_audit.test.ts`, `submission-one/sample_budget_analysis.csv`.

## 2. Floating-point threshold classification

- **What is wrong:** `m / n >= 0.20` can misclassify boundary cells when `0.20` is not exactly representable and products drift.
- **Counterexample:** a 5/25 split must be flagged. Binary floating point around 5/25 can land just below 0.2 for other `(m,n)` equivalents.
- **Correct rule:** exact integer comparison `5 * m >= n` in both TypeScript (`lib/assessment.ts`) and Python.
- **Regression:** `tests/assessment.test.ts`, `tests/analysis.test.ts`.

## 3. Wrong pooling coefficient for squared order effects

- **What is wrong:** the cross-wave decomposition of pooled squared effects uses **½**, not ¼: `θ_pooled = θ_cross + ½·mean((d₁ − d₂)²)` because `mean(d̄²) = mean(d₁d₂) + ½·mean((d₁−d₂)²)` is false unless verified — the actual algebra is `¼ mean(d₁² + 2d₁d₂ + d₂²)` and `θ_cross = mean(d₁d₂)`, giving `θ_pooled − θ_cross = ¼ mean((d₁−d₂)²) + ...` only for equal variances. The script computes `θ_pooled − θ_cross` directly and checks it equals `½·mean((d₁−d₂)²)` to `< 1e-15`; the numeric check is `0.005095 − 0.001320 = 0.003775 = ½ × 0.007550`.
- **Correct estimand:** compute both sides and assert the identity numerically (residual `8.67e-19`), never hard-code a coefficient.
- **Residual assumption:** `θ_cross` is not unbiased under arbitrary cross-wave dependence; report leave-one-out (`0.000451` excluding C31).

## 4. Cohort-mean product for candidate-specific gate contradictions

- **What is wrong:** computing contradiction probability by multiplying cohort-mean `q` values instead of averaging each candidate's outer product `q_i q_iᵀ`.
- **Counterexample:** IID k-of-4 exact theory gives 0.00054 per automated evaluation with candidate-specific outer products, versus 0.1407 with the cohort-mean product — an ~260× overstatement caused by candidate heterogeneity (Jensen-type error).
- **Correct estimand:** `E_i[q_i q_iᵀ]`, average of per-candidate products, as implemented in `exact_gate_theory` (`v3_analysis.py`).
- **Residual assumption:** conditional independence is still assumed for the IID row; beta-binomial ρ sensitivity (0.11%, 0.30%) bounds overdispersion.

## 5. Zero-event bound without independence

- **What is wrong:** quoting `1 − 0.05^(1/n)` as a confirmatory upper bound on disagreement when the evaluations are not independent.
- **Counterexample:** 17 automated pairs from offline half-splits share request-level effects; the 16.2% bound only holds if pairs are independent Bernoulli trials.
- **Correct practice:** report the bound with its independence caveat and prefer live independent repeats.
- **Regression:** `v3_results.json → zero_event_bound.caveat`.

## 6. Sample in its own reference / bootstrap optimism

- **What is wrong:** cluster bootstrap confidence intervals computed on the same sample used for selection create optimistic intervals.
- **Counterexample:** see `tests/analysis.test.ts` coverage tests and `clusterBootstrapCI`.
- **Correct estimand:** cross-wave replication with frozen discovery snapshot; intervals labelled exploratory where selection occurred.

## 7. Treating stability as accuracy

- **What is wrong:** presenting low instability as good hiring decisions.
- **Counterexample:** outcome consistency `C = (2p−1)²` scores a consistently rejecting candidate the same as a consistently shortlisting one.
- **Correct framing:** reliability is necessary, not sufficient; no ground truth exists in this dataset.
- **Regression:** documentation and `claim_evidence_matrix.csv` limitations.

## 8. Conflating V2 confirmatory and V3 exploratory layers

- **What is wrong:** citing retrospective V3 policies as prespecified replications.
- **Correct practice:** `submission/` is V2 confirmatory through wave 2; `submission-one/` V3 analyses are explicitly exploratory. Status is recorded per claim.

## 9. Trace-distance over-interpretation

- **What is wrong:** claiming the agent's reasoning is unchanged because label sequences match, or that label distances explain decision differences.
- **Counterexample:** 4,609/7,920 adjacent pairs are byte-identical yet decisions sometimes differ; same- vs different-decision Levenshtein distances are 0.085 vs 0.085.
- **Correct framing:** the label-only trace has an observation ceiling; it cannot diagnose the mechanism.

## 10. Edge cases and denominators

- **Empty or invalid decisions:** excluded (`isValidDecision`), counted, never imputed; all counts are reported (0 excluded here).
- **Ties and unresolved references:** modal tie or Wilson interval covering 0.5 marks the wave-2 reference candidate uncertain (4 candidates), excluded from case-level agreement.
- **Small n:** `n = 0` returns no interval rather than NaN; `n` > runsPerOrder or `k` > `n` are rejected with HTTP 400 (`guardrail` route).
- **Non-portable output directory:** `v3_analysis.py` previously assumed `figures/` existed under `--out`; fixed to create the directory. Regression: `tests/v3_audit.test.ts` and clean-directory run in `docs/reproducibility.md`.
