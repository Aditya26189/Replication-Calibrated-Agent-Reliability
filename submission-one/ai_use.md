# AI use

AI coding assistant use was limited to software engineering and analysis support, and every reported number was verified against the stored runs:

- Built the Reliability Lab Next.js application (study runner, storage, metrics, guardrail, forensics UI, research sections) and the collection scripts with an AI coding assistant.
- Wrote and ran `scripts/collect-replication.ts` and `submission/script.py` for live data collection; the agent responses were produced by the provided HyperQuark shortlisting agent, not by an AI model used in this analysis.
- Implemented and cross-checked the statistical analysis twice: in the TypeScript app (`lib/assessment.ts`, `lib/policy.ts`, `lib/evidence.ts`, `lib/review.ts`) and independently in Python (`submission/analysis.py`, standard library only) reading the frozen snapshot. Both implementations agreed on all mandatory answers, candidate-level results, interval classifications, policy metrics and the review list.
- Drafted the memo and audit text with the assistant from computed outputs; factual claims were checked against `submission/submission_answers.json`, `candidate_summary.csv`, `replication_summary.csv`, `guardrail_validation.csv` and `evidence_gate_tests.json`.
- V3 layer: `submission-one/v3_analysis.py` (standard library only) was written with the assistant and computes all offline V3 metrics (outcome consistency, cross-wave effects, matched-compute policies, transition matrices, exact binomial theory, zero-event bounds, trajectory metrics) from the same frozen snapshot; its key results were re-derived by hand-checks (identity decomposition, Wilson bounds, exact combinatorics) and all claims are labelled exploratory vs confirmatory in `claim_evidence_matrix.csv`.
- The memo's benchmark-comparison section cites sources the workspace network could not reach (arxiv.org and proceedings.mlr.press are outside the allowlist); these are recorded as unverified provenance in `benchmark_comparison.md` rather than quoted as evidence.
- Tests were run and reported as executed; no test results were fabricated.
- No AI tool made hiring decisions, and no external candidates were processed.
