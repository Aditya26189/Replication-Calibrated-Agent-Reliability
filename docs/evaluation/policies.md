# Evaluated aggregation and abstention policies

Policies aggregate repeated calls per candidate and either emit an automated decision or abstain. They are implemented in `lib/policy.ts` (`POLICIES`, `evaluatePolicies`, `markParetoFrontier`) and validated offline in `submission-one/policy_comparison.csv` and `submission-one/guardrail_validation.csv`.

## Definitions

For a policy, over candidate-order units (40 candidates in the offline pack; automated units are those not abstaining):

- **Coverage** — fraction of units on which the policy emits shortlist or reject. Abstentions are excluded from agreement.
- **Reference agreement** — automated units matching the wave-2 pooled modal majority reference.
- **Repeat disagreement** — fraction of independently automated repeat pairs where the two automated decisions differ.
- **Contradictions** — automated decisions that conflict with the reference or with each other; reported as raw count and conditional rate.
- **Executions per candidate** — number of live agent calls per candidate, including both orders.
- **Automation instability** — minority share among automated outputs; **full disagreement** — fraction of repeat pairs disagreeing on any output (including abstention).
- **Pareto frontier** — non-dominated on coverage (higher better), contradiction/reliability (lower better), and execution cost (lower better), computed by `markParetoFrontier`.

## Policy families

- **Single call (Order A)** — one call, decision taken directly. Cheapest baseline; exposes run-to-run noise.
- **Same-order majority** — 5 calls on Order A (or B), mode wins. Simple variance reduction; cannot detect order dependence.
- **Dual-order majority** — 3 calls on A and 3 on B, combined majority across orders; abstains if the orders disagree.
- **Dual-order unanimous** — 3 calls on each order; automates only when all agree. High reliability at low coverage.
- **Dual-order selection gate** — 5 calls per order with a k-of-n threshold (k = 4 of 5), plus a tuned-threshold variant. Abstains when neither side reaches threshold or both do.
- **Selected/unanimity variants** (`same_selective`, `balanced_selective`, `consensus`, `gate`, and their tuned versions) — evaluated at matched-compute budgets from 2 to 10 executions per candidate in `policy_comparison.csv`.

## Offline validation design (`guardrail_validation.csv`)

- Split each discovery candidate-order cell into two disjoint half-samples (25 runs each).
- Apply the policy to each half independently; compare automated outputs to the **wave-2 pooled modal decision**.
- 6 policies evaluated; 40 candidate-order units (plus repeat pairs on independent automated units).

Key results: single-call Order-A agreement 75.0% with 40.0% repeat disagreement; same-order majority 91.2% agreement, 12.5% repeat disagreement at full coverage; dual-order majority 92.2% at 80% coverage; dual-order unanimous 100% at 35% coverage; k-of-4 gate 100% agreement on 48 automated decisions with 60% coverage and 0 contradictions (17 independent automated pairs, zero-event 95% upper bound 16.2% under an independence assumption the half-split design does not establish).

## What the policy layer does not claim

- The 20% instability threshold and the 4-of-5 gate were chosen after inspecting wave 2; policy comparisons are retrospective.
- Agreement is with empirical wave-2 consensus, not with ground truth.
- Offline half-split evaluation is not a deployed guardrail and does not account for live request-level dependence.
