# Benchmark comparison

Status: no primary source could be opened from this workspace (network allowlist).
Every entry below records its verification status; no published number is quoted.

## Towards a Science of AI Agent Reliability (Rabanser et al., ICML 2026)
- URL: https://arxiv.org/html/2602.16666
- Metric: Outcome consistency C=(2p-1)^2 per task; trajectory and resource consistency
- Verification: NOT independently verified: arxiv.org and proceedings.mlr.press are outside this workspace's network allowlist; definition adapted from the task brief, numbers not compared.
- Comparison: adapted (binary shortlist decision as outcome; agent tasks differ)

## Consistency as a Testable Property (Raj et al.)
- URL: https://arxiv.org/abs/2605.10516
- Metric: Output-level U-statistics; kernel/MMD trajectory consistency
- Verification: NOT independently verified (network allowlist); U-statistic analogue of the unbiased consistency estimator implemented; MMD not implemented (action schema too coarse).
- Comparison: adapted

## On Randomness in Agentic Evals (Bjarnason et al.)
- URL: https://arxiv.org/abs/2602.07150
- Metric: Repeated-run evaluation variance; power-analysis guidance
- Verification: NOT independently verified (network allowlist); our sample-budget error and sufficiency rows address the same question.
- Comparison: contextual

## Selective Classification for Deep Neural Networks (Geifman & El-Yaniv)
- URL: https://arxiv.org/abs/1705.08500
- Metric: Risk-coverage trade-off; selective prediction
- Verification: NOT independently verified (network allowlist); our coverage/agreement frontier follows the same selective-classification shape but measures consistency agreement, not accuracy risk (no ground truth).
- Comparison: contextual

## Resume-screening decision-basis audit (lead)
- URL: https://arxiv.org/abs/2612.17139
- Metric: unknown
- Verification: NOT verified; treated as an unverified lead per the brief; not reproduced.
- Comparison: not compared

## Our corresponding metrics (computed, frozen snapshot)
- Plug-in outcome consistency (discovery): 0.4215
- Unbiased outcome consistency (discovery): 0.4097
- Cross-wave consistency: 0.4214
- Within-order trajectory JSD (bits, decision label excluded): 0.0449
- Within-order normalized Levenshtein (decision label excluded): 0.0832

Comparability limits: different tasks (toy shortlisting vs benchmark agents), 40 fixed synthetic candidates, no ground truth, action-label-only traces.
