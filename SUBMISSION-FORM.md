# Submission form — final values (HyperQuark reliability study)

All values below come from the discovery study (40 candidates x 2 field orders x 50 runs = 4,000 runs, 0 errors), independently replicated by a second wave of 4,000 runs (8,000 total; `submission-one/snapshot.json`). Source: `submission-one/submission_answers.json`.

## 1. Mean instability across the 40 candidates (0 to 0.5)

```
0.2145
```

## 2. Candidates with instability of 0.2 or more (ids, comma-separated)

```
C03, C04, C05, C08, C09, C10, C11, C12, C13, C15, C17, C19, C20, C22, C23, C24, C25, C27, C31, C32, C35
```

(21 candidates, exact rule `5 x minority >= n`; discovery wave.)

## 3. Order effect: shortlist rate b minus a

```
0.0195
```

(discovery wave; shortlist rates A 52.55%, B 54.50%.)

## 4. Runs per candidate you used

```
50 per order (100 total)
```

## 5. Memo, about one page

Paste the full text of `submission-one/memo.md` (below).

---

# Reliability of a non-deterministic shortlisting agent

**Question.** How consistent is the shortlisting agent across repeated calls, and does field order change its decisions?

**Design.** The agent was evaluated on 40 synthetic candidates in two field orders (A: original, B: reversed), 50 runs per candidate and order. The discovery wave (4,000 runs, 80 requests) was frozen before a second, independent wave of the same design was collected (4,000 runs, 80 requests, 0 errors -> 0.0% error rate; 8,000 runs total). The frozen snapshot excludes credentials and raw responses, and the Python script `analysis.py` recreates every figure below from it.

**What we found.**

1. *Instability is real and common.* Mean Order-A instability (minority share of shortlist/reject decisions per candidate) was 0.2145 in discovery and 0.2120 in replication; pooled it was 0.2147. Using the exact 0.20 rule (`5 x minority >= n`), 21 of 40 candidates exceeded the threshold in discovery (C03, C04, C05, C08-C13, C15, C17, C19, C20, C22-C25, C27, C31, C32, C35), 22 in replication, and 21 pooled (C02 replaces C25 in the pooled list; the discovery and pooled lists are not identical). The lists overlap heavily (Jaccard 0.87 between waves; 0.91 between discovery and pooled).
2. *Field order has a small mean effect but a material individual effect for a subset.* The candidate-equal-weight mean shortlist-rate difference (B - A) was +0.0195 in discovery (+0.0040 in replication, +0.0118 pooled); Order-A and Order-B shortlist rates were 52.6% and 54.5% in discovery. Individual differences are larger: mean |B - A| was 0.0585 in discovery, 0.0500 in replication, maximum 0.18/0.22. Two discovery candidates flipped their majority decision between orders (C19, C20); neither flipped in wave 2, so no majority reversal replicated. One candidate showed replicated material representation sensitivity (C31: B - A = -0.16 discovery, -0.22 wave 2). Order effects are therefore not a uniform bias; they concentrate in a few candidates.
3. *A guardrail can reduce unstable automation without pretending to solve accuracy.* Evaluated offline on disjoint discovery halves with wave-2 pooled majorities as a held-out reference, the dual-order 5+5 k-of-4 gate auto-decided 60% of candidate-order units with 100% reference agreement, 0% repeat disagreement and 35% automate-to-abstention. Same-order majority (5 A) covers 100% but agrees with the reference only 91.2% and disagrees between replicate halves 12.5% of the time; single-call agreement is 75% with 40% repeat disagreement. Dual-order unanimous (3+3) reaches 100% agreement at 35% coverage; the structural-trace variant matched it because all 8,000 live runs passed the structural check. All six policies sit on the coverage-reliability-cost Pareto frontier.

**What it means.** The agent is not a reliable shortlister per candidate: most candidates get at least one decision in five reversed across repeats, and a guardrail that requires order-consistent agreement can automate a majority of decisions with perfect agreement against the replicate reference, at the cost of abstaining on the rest. It reduces automation instability, not underlying error (there is no ground-truth label).

**Certainty.** With 50 runs per cell, Wilson 95% intervals are wide: in discovery 14 candidates are statistically supported above 0.20, 11 below, 15 unresolved (replication: 12/12/16). Results rest on 8,000 runs with no excluded runs and zero request errors. Sample-sufficiency checkpoints show mean instability moving from 0.200 (k=10) to 0.2145 (k=50) with threshold-list Jaccard 0.75 -> 0.91; k=100 pooled gives 0.2147.

**Limits.** Traces contain only action labels (read_profile, lookup, weigh, decide) with no criterion scores, thresholds or evidence text, so procedural checks cannot explain *why* runs disagree, and factual grounding cannot be verified on live traces. There is no external ground truth or validated qualification rubric, so instability is not accuracy. Request-level dependence has only two requests per cell (descriptive mean rho = -0.003) and cannot support cluster-level inference. Non-stationarity beyond two waves was not tested. All candidates are synthetic.

**V3 layer (offline, same 8,000 runs).** Outcome consistency C=(2p-1)^2 averaged 0.4215 plug-in and 0.4097 finite-sample-corrected in discovery; cross-wave 0.4214. Pooled over 100 runs per order, 21 candidates meet the exact 0.20 threshold (5 x minority >= n); mapped pointwise Wilson 95% intervals put 16 above, 9 unresolved and 15 below 0.20; Bonferroni-adjusted intervals put 13 above, 16 unresolved and 11 below. Cross-wave squared order effects: theta_cross = 0.0013 vs the mean of the wave-specific squared effects 0.0051, with theta_cross + between = that mean to 1e-16 (and the mean minus theta_cross equals half the mean squared wave difference); the estimate is dominated by one candidate (C31; leave-one-out theta_cross = 0.0005), so squared order sensitivity is not a general property. Against wave-2 pooled modal references, the 4-of-5 gate kept 60% coverage with 100% agreement (48 evaluable automated decisions, 17 distinct candidate-repeat pairs) and zero contradictions — the exact zero-event 95% upper bound is 16.2%, but it assumes independence the offline half-split design does not establish. Under IID plug-in theory the candidate-specific outer-product contradiction rate is 0.05% (a cohort-mean product would wrongly give 14.1%); beta-binomial overdispersion (rho 0.05/0.15) raises it to 0.11%/0.30%. Matched-compute baselines agree: every 10-execution alternative either automates more and contradicts more, or abstains more for no reliability gain. Action-label process consistency (terminal decision label excluded) is high but nearly uninformative — 4,609 of 7,920 adjacent run pairs have byte-identical action sequences, and same- vs different-decision distances are indistinguishable (normalized Levenshtein 0.085 vs 0.085; JSD 0.045 bits), so the observable trace cannot diagnose why decisions diverge. All V3 numbers are exploratory (the gate was chosen after wave 2 was inspected in V2); full assumptions, per-claim status and benchmark-comparison provenance are in `submission-one/statistical_assumptions.md`, `submission-one/claim_evidence_matrix.csv` and `submission-one/benchmark_comparison.md`.

---

## 6. Your notebook or script (.ipynb, .py, .R, .txt or .md)

Upload `submission-one/script.py` (calls the agent API; set `AGENT_URL` to the agent address with its key; 50 runs per candidate per order, 4,000 runs). The full independent offline analysis is `submission-one/analysis.py` and the V3 layer is `submission-one/v3_analysis.py` (both standard-library Python, read `snapshot.json`).

## 7. A public link to the same work (optional)

Leave blank.

## 8. How you used AI tools, if at all

Paste the full text of `submission-one/ai_use.md` (below).

---

# AI use

AI coding assistant use was limited to software engineering and analysis support, and every reported number was verified against the stored runs:

- Built the Reliability Lab Next.js application (study runner, storage, metrics, guardrail, forensics UI, research sections) and the collection scripts with an AI coding assistant.
- Wrote and ran `scripts/collect-replication.ts` and `submission-one/script.py` for live data collection; the agent responses were produced by the provided HyperQuark shortlisting agent, not by an AI model used in this analysis.
- Implemented and cross-checked the statistical analysis twice: in the TypeScript app (`lib/assessment.ts`, `lib/policy.ts`, `lib/evidence.ts`, `lib/review.ts`) and independently in Python (`submission-one/analysis.py`, standard library only) reading the frozen snapshot. Both implementations agreed on all mandatory answers, candidate-level results, interval classifications, policy metrics and the review list.
- Drafted the memo and audit text with the assistant from computed outputs; factual claims were checked against `submission-one/submission_answers.json`, `candidate_summary.csv`, `replication_summary.csv`, `guardrail_validation.csv` and `evidence_gate_tests.json`.
- V3 layer: `submission-one/v3_analysis.py` (standard library only) was written with the assistant and computes all offline V3 metrics (outcome consistency, cross-wave effects, matched-compute policies, transition matrices, exact binomial theory, zero-event bounds, trajectory metrics) from the same frozen snapshot; its key results were re-derived by hand-checks (identity decomposition, Wilson bounds, exact combinatorics) and all claims are labelled exploratory vs confirmatory in `claim_evidence_matrix.csv`.
- The memo's benchmark-comparison section cites sources the workspace network could not reach (arxiv.org and proceedings.mlr.press are outside the allowlist); these are recorded as unverified provenance in `benchmark_comparison.md` rather than quoted as evidence.
- Tests were run and reported as executed; no test results were fabricated.
- No AI tool made hiring decisions, and no external candidates were processed.
