# Reliability Lab — Replication-Calibrated Agent Reliability

An empirical reliability study of a non-deterministic shortlisting agent, with the measurement application, frozen data snapshot, and independent Python re-analysis used to compute every number.

**Research question.** How consistent is the shortlisting agent across repeated calls, and does field order change its decisions?

**Short answer.** Across 8,000 live runs (40 synthetic candidates × 2 field orders × 50 runs × 2 independent waves), run-to-run instability is common and replicates: mean Order-A instability is **0.2145** in discovery and **0.2120** in an independent replication (pooled **0.2147**), with **21 of 40** candidates above the 0.20 threshold in discovery, **22** in replication, and **21** pooled. Field order has a small mean effect (**+0.0195** shortlist-rate difference, B − A, in discovery) but a material effect for a small subset. A dual-order k-of-4 guardrail can certify only about **60%** of candidate-order units, with **100%** agreement against a held-out wave-2 reference on the automated units.

This is an **exploratory research artifact**, not a peer-reviewed publication and not a validated production hiring system.

## Table of contents

- [Study at a glance](#study-at-a-glance)
- [What was measured](#what-was-measured)
- [Results](#results)
- [What the results do not show](#what-the-results-do-not-show)
- [Repository map](#repository-map)
- [Quick start](#quick-start)
- [Reproducing the analysis](#reproducing-the-analysis)
- [Architecture](#architecture)
- [Documentation](#documentation)
- [Citation](#citation)
- [Status and limitations](#status-and-limitations)

## Study at a glance

| Item | Discovery (wave 1) | Replication (wave 2) | Pooled |
|---|---:|---:|---:|
| Candidates | 40 | 40 | 40 |
| Orders per candidate | 2 (A original, B reversed) | 2 | 2 |
| Runs per candidate-order | 50 | 50 | 100 |
| Runs | 4,000 | 4,000 | 8,000 |
| Request errors | 0 / 80 batches | 0 / 80 requests | 0 / 160 |
| Valid decisions | 4,000 / 4,000 | 4,000 / 4,000 | 8,000 / 8,000 |
| Mean Order-A instability | 0.2145 | 0.2120 | 0.2147 |
| Candidates ≥ 0.20 (exact rule) | 21 | 22 | 21 |
| Mean order effect (B − A) | +0.0195 | +0.0040 | +0.0118 |

The discovery snapshot was frozen (`sha256 ac82f3999530a4d5…`) before wave 2 was collected from an independent set of requests. See [docs/research/methodology.md](docs/research/methodology.md) and [docs/research/results.md](docs/research/results.md).

## What was measured

- **Instability** — minority share of shortlist/reject decisions per candidate-order cell: `min(shortlist, reject) / n`. The 0.20 threshold is evaluated exactly as `5 × minority ≥ n`, which avoids floating-point boundary error.
- **Order effect** — candidate-equal-weight mean of the shortlist-rate difference `B − A`, reported alongside the absolute individual differences and majority reversals.
- **Uncertainty** — 95% Wilson score intervals with Bonferroni adjustment across 40 candidates; tied to three classifications (`above`, `unresolved`, `below` 0.20). Wilson intervals are computed on the instability scale via its mapping to the shortlist share.
- **Outcome consistency (V3)** — `C = (2p − 1)²`, reported as a plug-in mean and as a finite-sample-corrected mean.
- **Cross-wave squared order effects (V3)** — decomposition `θ_pooled = θ_cross + ½·mean((d₁ − d₂)²)`, computed exactly; `d` is the wave-specific order effect.
- **Guardrails** — offline policies evaluated on disjoint discovery halves against wave-2 pooled modal decisions as a held-out reference.
- **Trace consistency (V3)** — action-label sequence distance (normalized Levenshtein, Jensen–Shannon divergence) between runs.

## Results

### Unstable decisions are real and replicate

Mean Order-A instability was **0.2145** in discovery (21/40 candidates flagged), **0.2120** in replication (22/40), and **0.2147** pooled (21/40). Flagged lists overlap heavily (Jaccard 0.87 discovery↔replication). With 50 runs per cell the simultaneous Wilson intervals classify discovery as 14 above, 11 below and 15 unresolved; replication as 12/12/16. Pooled over 100 runs per order, the Bonferroni-adjusted intervals classify 13 above 0.20, 16 unresolved, and 11 below. The descriptive pointwise counts are 16 above, 9 unresolved, and 15 below.

### Field order has a small mean effect, large for a few candidates

Mean signed order effect (B − A) was **+0.0195** in discovery, **+0.0040** in wave 2, and **+0.0118** pooled. Mean absolute difference was 0.0585 (discovery) and 0.0500 (wave 2), maximum 0.18 / 0.22. Two discovery candidates flipped their majority decision between orders (C19, C20); **neither flip replicated**. One candidate showed replicated material representation sensitivity (C31: −0.16 discovery, −0.22 wave 2).

### Guardrail policies trade coverage for reliability

Validated offline on disjoint discovery halves against wave-2 pooled modal majorities:

| Policy | Coverage | Reference agreement | Repeat disagreement |
|---|---:|---:|---:|
| Single call, Order A | 100% | 75.0% | 40.0% |
| Same-order majority (5 A) | 100% | 91.2% | 12.5% |
| Dual-order majority (3 A + 3 B) | 80% | 92.2% | 7.4% |
| Dual-order unanimous (3 + 3) | 35% | 100% | 0% |
| Dual-order 5+5, k-of-4 gate | 60% | 100% (48 automated decisions) | 0% |

The k-of-4 gate produced zero contradictions on 17 independent automated candidate-repeat evaluations; the exact zero-event 95% upper bound is 16.2%, **but** the offline half-split design does not establish the independence that bound assumes. All six evaluated policies lie on the coverage–reliability–cost Pareto frontier.

### V3 offline layer (exploratory)

Re-analysis of the same 8,000 runs without new agent calls:

- Outcome consistency: 0.4215 plug-in / 0.4097 finite-sample-corrected (discovery); cross-wave 0.4214.
- Squared order sensitivity: `θ_cross = 0.0013` versus `θ_pooled = 0.0051`; the cross-wave estimate is dominated by C31 (leave-one-out `θ_cross = 0.00045`).
- Exact IID plug-in theory for the k-of-4 gate: contradiction probability 0.00054 per automated evaluation, versus 0.1407 under the incorrect cohort-mean product; beta-binomial overdispersion (ρ = 0.05 / 0.15) raises it to 0.11% / 0.30%. These are **modeled** probabilities, not empirical frequencies.
- Trace consistency: 4,609 of 7,920 adjacent run pairs have byte-identical action sequences, and same-decision versus different-decision distances are indistinguishable (normalized Levenshtein 0.085 vs 0.085; JSD 0.045 bits). The observable label-only trace cannot explain *why* decisions diverge.

All V3 policy comparisons are retrospective because the gate was chosen after wave 2 was inspected. Per-claim status is in [submission-one/claim_evidence_matrix.csv](submission-one/claim_evidence_matrix.csv).

## What the results do not show

- **Stability is not accuracy.** There is no external ground truth or validated qualification rubric; an unstable decision can still be correct, and a stable one wrong.
- **Traces are label-only** (`read_profile`, `lookup`, `weigh`, `decide`) with no criterion scores or evidence text, so causal explanations cannot be tested on live traces.
- **Request-level dependence** has only two requests per cell and supports only descriptive estimates (mean ρ̂ = −0.0028).
- **Two waves** cannot test longer-run non-stationarity, and all candidates are synthetic.
- **The guardrail was evaluated offline**, not deployed live.
- Benchmark comparisons cite sources that were not reachable from the authoring environment; their provenance is recorded as unverified in [submission-one/benchmark_comparison.md](submission-one/benchmark_comparison.md).

## Repository map

```
app/                     Next.js App Router UI and API routes
components/              React UI components
lib/                     Analysis, protocol, guardrail, forensics, storage
scripts/                 Seeding, replication collection, snapshot export
tests/                   Vitest suites (11 files)
submission/              V2 discovery submission pack (analysis.py, snapshot, CSV/SVG, memo)
submission-one/          V3 offline analysis layer + replication pack (v3_analysis.py, snapshot, outputs)
docs/                    Research, methodology, engineering, evaluation, reproducibility, governance
```

Full catalog: [docs/README.md](docs/README.md) and [docs/artifacts.md](docs/artifacts.md).

## Quick start

Requirements: Node.js 20+ (verified on v26.15.0), npm, Python 3.10+ (verified on 3.12; analysis scripts use the standard library only).

```bash
npm ci
npm run dev        # http://localhost:3000
npm test           # vitest
npm run typecheck  # tsc --noEmit
npm run build      # production build
```

The app stores state in SQLite at `data/reliability.db` (override with `DATABASE_PATH`). Seed synthetic candidates and a calibration target with `npm run seed`. The calibration endpoint is a deterministic synthetic test signal and is **not** the HyperQuark agent; never report its output as agent behaviour.

## Reproducing the analysis

Both Python analyses read the frozen snapshot and need no network access or API credentials:

```bash
cd submission-one
python v3_analysis.py --snapshot snapshot.json --out /tmp/v3-out
sha256sum -c manifest.sha256
```

V2 analysis and form answers: see [docs/reproducibility.md](docs/reproducibility.md). Verified results and known numerical caveats are recorded there.

## Architecture

```mermaid
flowchart LR
  UI[Next.js UI / components] --> API[app/api route handlers]
  API --> DB[(SQLite lib/db.ts)]
  API --> RUN[lib/runner.ts study runner]
  RUN --> PROTO[lib/agent-protocol.ts]
  PROTO --> TARGET[Live target or calibration fixture]
  RUN --> DB
  DB --> ASSESS[lib/assessment.ts metrics]
  DB --> POL[lib/policy.ts + lib/guardrail.ts]
  DB --> FOR[lib/forensics.ts]
  ASSESS --> UI
  POL --> UI
  FOR --> UI
  DB --> EXP[scripts/export-snapshot.ts]
  EXP --> SNAP[snapshot.json]
  SNAP --> PY[analysis.py / v3_analysis.py, stdlib only]
```

Details: [docs/architecture.md](docs/architecture.md), [docs/api.md](docs/api.md), [docs/data-schema.md](docs/data-schema.md).

## Documentation

| Area | Entry point |
|---|---|
| Research findings | [docs/research/results.md](docs/research/results.md) |
| Methodology | [docs/research/methodology.md](docs/research/methodology.md) |
| Statistical foundations | [docs/research/statistics.md](docs/research/statistics.md) |
| Threats to validity | [docs/research/threats-to-validity.md](docs/research/threats-to-validity.md) |
| Claim–evidence matrix | [docs/research/claim-evidence-matrix.md](docs/research/claim-evidence-matrix.md) |
| Evaluation policies | [docs/evaluation/policies.md](docs/evaluation/policies.md) |
| Evaluation failure modes | [docs/evaluation/evaluation-failure-modes.md](docs/evaluation/evaluation-failure-modes.md) |
| Architecture | [docs/architecture.md](docs/architecture.md) |
| Data model & provenance | [docs/data-schema.md](docs/data-schema.md) |
| API & configuration | [docs/api.md](docs/api.md) |
| Testing & QA | [docs/testing.md](docs/testing.md) |
| Reproduction | [docs/reproducibility.md](docs/reproducibility.md) |
| Artifact catalog | [docs/artifacts.md](docs/artifacts.md) |
| Governance & publication gate | [docs/governance.md](docs/governance.md) |
| Contribution | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Security | [SECURITY.md](SECURITY.md) |
| Changelog & release status | [CHANGELOG.md](CHANGELOG.md) |

## Citation

Author information is taken from the repository history (`Aditya <Aditya26189@users.noreply.github.com>`). No ORCID or institutional affiliation was available and none is fabricated.

```bibtex
@software{aditya_reliability_lab_2026,
  author  = {Aditya},
  title   = {Reliability Lab: Replication-Calibrated Agent Reliability},
  year    = {2026},
  url     = {https://github.com/Aditya26189/Replication-Calibrated-Agent-Reliability},
  note    = {Unpublished exploratory research artifact}
}
```

See [CITATION.cff](CITATION.cff).

## Status and limitations

- **License:** no license file has been declared. Do not redistribute or reuse without permission until one is added.
- **Scientific status:** exploratory; V2 wave-2 results are the prespecified replication, V3 analyses are retrospective/exploratory.
- **Software status:** verified locally with 123 tests and a clean typecheck; the full Next.js production build was not completed end-to-end in the sandboxed environment (page-data worker spawn was blocked), so treat the production build as unverified there.
- **Confidentiality:** the frozen snapshot contains synthetic candidates and stored decisions; it excludes agent URLs, API keys, and raw responses. See [docs/governance.md](docs/governance.md).
