# Methodology

## 1. Objective

Measure the decision reliability of a non-deterministic shortlisting agent: how consistently it shortlists or rejects the same candidate across repeated identical calls, and how much reversing the order of presented fields changes its decisions.

Reliability here means **consistency**, not accuracy. No external ground-truth label exists for the synthetic candidates.

## 2. Data and design

- **Candidates.** 40 synthetic candidates (`C01`–`C40`) with structured fields. They are fixed across waves and are not sampled from a real applicant population.
- **Field orders.** Two orders per candidate: **A** (original field order) and **B** (reversed field order). Order is the only systematically varied input factor.
- **Runs per cell.** 50 repeated calls per candidate × order in each wave.
- **Discovery wave (wave 1).** 40 candidates × 2 orders × 50 runs = 4,000 runs, issued as 80 requests (one per candidate-order cell), collected in resumable batches. Snapshot frozen after collection (`submission/snapshot.json`, sha256 `ac82f3999530a4d5bffae086d7b941b9719f72d7a5118a914e99d26eba103b8`).
- **Replication wave (wave 2).** 80 independent requests for the same 40 candidates × 2 orders × 50 runs = 4,000 runs, issued against a disjoint request set. 80/80 requests succeeded; 4,000/4,000 runs returned.
- **Total.** 8,000 live runs, 0 invalid decisions, 0 structural trace failures (trace `decide` token matched the stored decision in all 8,000).

The wave-2 collection was the prespecified replication of wave-1 findings. V3 analyses run after wave 2 are retrospective/exploratory (see `submission-one/statistical_assumptions.md`).

## 3. Measures

### Instability (per candidate-order cell)

`instability = min(shortlist_count, reject_count) / n`, where `n` is the number of valid decisions in the cell. It is the minority-decision share: 0 means every run agreed, 0.5 means an even split. A candidate is **flagged** when `instability ≥ 0.20`. This threshold is evaluated with exact integer arithmetic: `5 × min(shortlist, reject) ≥ n`, so a 5/25 split (0.20) is flagged and floating-point noise cannot change the result.

### Candidate-level and study-level summaries

- **Order-A instability** is the headline per-order instability (the prespecified primary order).
- **Pooled instability** combines both orders for a candidate (`n = 100` per order in pooled waves).
- **Order effect** for a candidate is `d = p_B − p_A`, where `p_A`, `p_B` are shortlist rates. The study mean is the candidate-equal-weight mean of `d` (not run-weighted); the absolute effect uses `|d|`.

### Outcome consistency (V3)

For a candidate with two orders and shortlist probabilities `p_A, p_B`, `C = (2p − 1)²` summarizes how close decisions are to deterministic. Reported as a plug-in mean and as a finite-sample-corrected mean.

### Uncertainty

95% Wilson score intervals are computed for each cell's majority share and mapped to the instability scale; simultaneous intervals apply a Bonferroni adjustment across 40 candidates. Each candidate is classified `above`, `unresolved`, or `below` 0.20 relative to the interval.

## 4. Samples and validity

- A stored run is valid if its decision is a non-empty string other than `error`, `missing`, `null`, `none`, `undefined`, and its trace contains a `decide` token matching the stored decision.
- Errors, invalid decisions, and batch failures are counted and reported, not silently dropped. In this dataset all counts are zero.
- Raw target responses are excluded from the frozen snapshot; only parsed decisions, steps, and identifiers are retained.

## 5. Guardrail evaluation

Policies were evaluated **offline** from stored runs, using two disjoint halves of discovery runs per order (replicates 1 and 2). The held-out reference for a candidate-order cell is the **wave-2 pooled modal decision**. Coverage is the fraction of candidate-order units on which a policy emits an automated decision; abstentions are excluded from agreement. Because the 4-of-5 gate was selected after wave 2 was inspected, all policy comparisons are retrospective.

## 6. Reproducibility contract

- Both Python analysis scripts are standard-library only, read a frozen snapshot, and take a fixed seed (20260207 for V3 policy/sampling).
- Snapshot files are content-addressed by `manifest.sha256` in each pack.
- V2 outputs (`submission/`) and V3 outputs (`submission-one/`) are distinct layers and must not be conflated.

## 7. Ethical and confidentiality posture

All candidates are synthetic. No live agent endpoints, credentials, raw responses, or personal data are in the repository. Results are exploratory and must not be used for real hiring decisions.
