# Threats to validity

## Internal validity

- **Request-level dependence.** Runs within one request share provider state. With two requests per cell, dependence (mean ρ̂ = −0.0028) is only descriptively estimated; Wilson intervals assume independent runs and are therefore likely too narrow if dependence is positive. The disjoint wave-2 replication is the main protection.
- **Batch failures and invalid decisions.** Zero failures and zero invalid decisions in this dataset, but dropouts are not assumed away: the pipeline counts and excludes them explicitly.
- **Threshold arithmetic.** The 0.20 threshold is computed as `5m ≥ n` to avoid floating-point boundary errors.
- **Trace validity.** Decision validity requires a `decide` token matching the stored decision; label-only traces cannot reveal criterion-level reasoning.
- **Generation cohort.** Discovery and replication use the same candidate roster; only requests differ. A static per-request confound cannot be fully separated from agent stochasticity.

## External validity

- 40 synthetic candidates, one agent, one domain (shortlisting), one model/provider snapshot over a short window. Results do not generalize to real applicants, other tasks, other models, or long-run drift.
- Two waves cannot test longer-horizon non-stationarity.
- Field reversal (order B) is one perturbation of one input dimension; other field permutations, formatting, or content changes are untested.

## Construct validity

- **Instability ≠ inaccuracy.** Minority-decision share measures consistency; a consistently wrong decision scores 0 instability.
- **Order effect** as B − A on shortlist rate is a marginal measure and can hide heterogeneous or sign-changing candidate effects; the absolute difference and candidate-level reversals are reported alongside.
- **Outcome consistency `C = (2p − 1)²`** is a symmetric transformation that collapses direction (stable-shortlist and stable-reject both score 1).
- **Cross-wave squared effect `θ_cross`** is not unbiased under arbitrary cross-wave dependence and is sensitive to a single candidate (C31); report leave-one-out as a sensitivity check.
- **Trace distance** on action labels has a ceiling: identical label sequences can hide different decisions, and different labels do not prove different reasoning.
- **Guardrail reference** is the wave-2 pooled modal decision — an empirical consensus, not ground truth. Agreement with consensus is not agreement with correctness.

## Statistical conclusion validity

- **Multiple candidates and policies.** Bonferroni adjustment across 40 candidates is applied to the primary Wilson classification. V3 policy comparisons were selected after wave 2 was inspected and are retrospective, not confirmatory; no multiplicity-adjusted confirmatory claim is made.
- **Small cell sizes.** 50 runs per cell give wide intervals; many candidates are unresolved. Pooling to 100 runs per order narrows intervals but pools across waves.
- **Self-inclusion.** The pooled reference includes the discovery runs that produce the estimate, so sample-budget error against the pooled reference is optimistic compared with the disjoint replication reference.
- **Zero-event bounds.** The 16.2% upper bound assumes 17 independent Bernoulli evaluations; offline half-splits share request-level effects, so it is illustrative.
- **Exact theory assumptions.** The IID plug-in assumes conditional independence of runs within a candidate and independence across orders; beta-binomial sensitivity rows quantify overdispersion but the model is still a model.
- **Rounding and display.** Displayed values are rounded; exact values are in the JSON/CSV artifacts.

## Mitigations in the design

Prespecified wave-2 replication, frozen discovery snapshot, disjoint replication requests, exact integer threshold rule, explicit invalid-decision handling, separation of V2 confirmatory and V3 exploratory layers, and declaration that stability is not accuracy.
