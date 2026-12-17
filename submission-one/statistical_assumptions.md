# Statistical assumptions

1. Waves: discovery = wave 1; replication = wave 2 (disjoint requests).
2. Instability = minority-decision share; threshold 0.20 evaluated exactly as 5*minority >= n.
3. The pooled table reports descriptive pointwise Wilson 95% intervals (z=1.96) and, separately, Bonferroni-adjusted Wilson intervals at family alpha 0.05 across eligible candidates. Both map the entire shortlist-probability interval through min(p, 1-p); its upper endpoint is 0.5 when the interval contains 0.5. Coverage is nominal and relies on binomial assumptions.
4. Cross-wave squared-effect estimator assumes independent waves and a stable candidate-level expected order effect; within-wave dependence is allowed.
5. Policy comparisons are retrospective: the 4-of-5 gate was chosen after wave 2 was inspected in V2. The discovery-half replicate structure does not create a confirmatory holdout.
6. Reference = wave-2 pooled modal decision; ties excluded; 'uncertain' = tie or majority-share Wilson interval covering 0.5.
7. Exact binomial theory assumes IID runs, independence across orders and plug-in p from discovery; beta-binomial (rho in {0.05, 0.15}) quantifies overdispersion sensitivity.
8. Zero-event bound U=1-0.05^(1/N) requires N independent Bernoulli deployments; offline half-splits do not satisfy this, so the bound is illustrative.
9. Trajectory metrics use action labels only, with the terminal decide() label excluded so distances are outcome-blind; identical or similar rounded means are not evidence of statistical equivalence and do not establish identical reasoning.
11. Exact theoretical repeat contradiction/disagreement uses the mean over candidates of candidate-specific q_i q_i^T (conditional independence within candidate), not the cohort-mean outer product.
12. Cross-wave identity: pooled - cross = 0.5 * mean((d1-d2)^2) under pooled = 0.5*(mean d1^2 + mean d2^2); this is half, not a quarter, of the mean squared wave difference.
13. Sample-budget errors are reported against both the overlapping pooled reference (includes the discovery runs forming the estimate) and the disjoint wave-2 reference.
10. Fixed seeds: 20260207 (random abstention), 20260209 (trajectory pair sampling).
